/**
 * Run named CSS animations at a lower frame rate than the screen's.
 *
 * A CSS animation the browser cannot hand to the compositor (anything on an
 * SVG shape, a gradient stop's colour, a dash offset) is re-styled on the main
 * thread on EVERY frame, however slow the animation is. Bookworm Studio's sky
 * has 150-odd of them: a hundred stars fading over 5.5 s, fifty windows over
 * 6 s, a sphere changing colour over 24 s. Measured on the Chat tab doing
 * nothing: 180 style passes and ~580 ms of main-thread time every 3 seconds,
 * for as long as the app was open. `steps()` does not help: the browser still
 * visits every animation every frame.
 *
 * So the named animations are paused and moved along by hand, `fps` times a
 * second. A 5.5 s fade drawn 10 times a second is the same fade; the work
 * drops with the frame rate. Everything else about them stays CSS: the
 * keyframes, the delays that stagger them, `prefers-reduced-motion` (which
 * removes the animations, leaving nothing here to move).
 *
 * Animations not named are left alone, and so is everything while the page is
 * hidden: on return they carry on from where they were.
 */
export function slowAnimations(root: Element, fpsByName: Record<string, number>): () => void {
  if (typeof window === "undefined" || typeof root.getAnimations !== "function") return () => {};
  const rates = [...new Set(Object.values(fpsByName))].sort((a, b) => b - a);
  if (rates.length === 0) return () => {};
  // One timer at the fastest rate; slower groups move on every nth beat.
  const beat = 1000 / rates[0];
  const due = new Map<number, number>(rates.map((fps) => [fps, 0]));
  // The animations in hand, and where each one is. Their time is kept here
  // and only ever written: asking an animation where it is makes the browser
  // re-style on the spot, which is the cost this exists to avoid.
  const held = new Map<Animation, { fps: number; at: number }>();
  let last = performance.now();
  let lookedAt = -Infinity;

  /** Take hold of animations that have appeared (the sky re-renders once a
   *  minute; stars arrive at dusk) and let go of ones that are gone. */
  const look = () => {
    const present = new Set<Animation>();
    const fresh: { anim: Animation; fps: number; at: number; running: boolean }[] = [];
    for (const anim of root.getAnimations({ subtree: true })) {
      const fps = fpsByName[(anim as CSSAnimation).animationName];
      if (fps === undefined) continue;
      present.add(anim);
      if (held.has(anim)) continue;
      const state = anim.playState;
      const at = anim.currentTime;
      if ((state === "running" || state === "paused") && typeof at === "number") {
        fresh.push({ anim, fps, at, running: state === "running" });
      }
    }
    for (const f of fresh) {
      if (f.running) f.anim.pause();
      held.set(f.anim, { fps: f.fps, at: f.at });
    }
    for (const anim of held.keys()) if (!present.has(anim)) held.delete(anim);
  };

  const tick = () => {
    const now = performance.now();
    const dt = now - last;
    last = now;
    if (document.hidden) return;
    if (now - lookedAt >= 1000) {
      lookedAt = now;
      look();
    }
    const moving = new Map<number, number>();
    for (const fps of rates) {
      const owed = (due.get(fps) ?? 0) + dt;
      if (owed + 1 >= 1000 / fps) {
        moving.set(fps, owed);
        due.set(fps, 0);
      } else {
        due.set(fps, owed);
      }
    }
    if (moving.size === 0) return;
    for (const [anim, h] of held) {
      const step = moving.get(h.fps);
      if (step === undefined) continue;
      h.at += step;
      anim.currentTime = h.at;
    }
  };

  const id = window.setInterval(tick, beat);
  return () => {
    window.clearInterval(id);
    // Hand them back to the browser, in case the element outlives this.
    for (const anim of held.keys()) {
      try {
        anim.play();
      } catch {
        /* already gone */
      }
    }
    held.clear();
  };
}
