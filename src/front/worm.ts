// The app's own worm on the front page: the same body and the same springs as
// components/BookWorm.tsx, painted without React. It stops asking for frames
// once it has settled, is off screen, or the tab is hidden.
import { poseWorm, type Shape } from "@/lib/sprite/wormGeometry";
import { WormAnimator, type Mood } from "@/lib/sprite/wormAnimator";
import { noteWordBoundary, syntheticVoice } from "@/lib/sprite/voiceTap";

const INK: Record<string, string> = {
  body: "#4fd69c", bodyAlt: "#2fb37f", pupil: "#1d1a3d", mouth: "#1d1a3d", tongue: "#ff8a73", glass: "#fffaf0", spec: "#fffaf0",
  brow: "#1d1a3d", frame: "#1d1a3d", shadow: "#000", hat: "#5d5f73", hatAlt: "#474859", patch: "#c9a25a", spark: "#ffd166",
};
const NS = "http://www.w3.org/2000/svg";

function attrs(s: Shape): Record<string, string | number | undefined> {
  const o = { opacity: s.op, "stroke-width": s.sw };
  if (s.k === "path") return { ...o, d: s.d };
  if (s.k === "circle") return { ...o, cx: s.cx, cy: s.cy, r: s.r };
  return { ...o, cx: s.cx, cy: s.cy, rx: s.rx, ry: s.ry, transform: s.rot == null ? undefined : `rotate(${s.rot} ${s.cx} ${s.cy})` };
}

export interface FrontWorm { mood(m: Mood): void; word(length: number): void; nod(): void; pet(): void }

/** `spots` are the places it can be; it is drawn in whichever are on screen. */
export function startWorm(spots: HTMLElement[]): FrontWorm {
  const reduce = matchMedia("(prefers-reduced-motion: reduce)");
  const worm = new WormAnimator({ mood: "idle", reduced: reduce.matches });
  let mood: Mood = "idle", raf = 0, last = 0;
  const pose = (ms: number) => { const p = worm.step(ms); p.glasses = 1; return poseWorm(p).shapes; };
  const first = pose(16);
  const views = spots.map((spot) => {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "20 12 80 118");
    svg.setAttribute("aria-hidden", "true");
    const nodes = first.map((s) => {
      const el = document.createElementNS(NS, s.k);
      el.setAttribute("fill", s.fill ? INK[s.fill] : "none");
      if (s.stroke) el.setAttribute("stroke", INK[s.stroke]);
      if (s.cap) { el.setAttribute("stroke-linecap", "round"); el.setAttribute("stroke-linejoin", "round"); }
      svg.append(el);
      return el;
    });
    spot.replaceChildren(svg);
    return { spot, nodes, seen: true };
  });
  const paint = (shapes: Shape[]) => {
    for (const v of views) if (v.seen) shapes.forEach((s, i) => {
      for (const [k, x] of Object.entries(attrs(s))) if (x != null) v.nodes[i].setAttribute(k, String(x));
    });
  };
  const frame = (t: number) => {
    const dt = last ? t - last : 16;
    last = t;
    if (mood === "speak") { const v = syntheticVoice(t / 1000); worm.setVoice(v.level, v.wide); }
    paint(pose(dt));
    raf = worm.isSettled() || document.hidden || !views.some((v) => v.seen) ? 0 : requestAnimationFrame(frame);
  };
  const kick = () => { if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
  const eyes = new IntersectionObserver((list) => {
    for (const e of list) { const v = views.find((x) => x.spot === e.target); if (v) v.seen = e.isIntersecting; }
    kick();
  });
  views.forEach((v) => eyes.observe(v.spot));
  document.addEventListener("visibilitychange", () => { if (!document.hidden) kick(); });
  reduce.addEventListener("change", () => { worm.setReduced(reduce.matches); kick(); });
  paint(first);
  return {
    mood(m) { mood = m; if (m !== "speak") worm.setVoice(0); worm.setMood(m); kick(); },
    word(n) { noteWordBoundary(n); kick(); },
    nod() { worm.nod(); kick(); },
    pet() { worm.pet(); kick(); },
  };
}
