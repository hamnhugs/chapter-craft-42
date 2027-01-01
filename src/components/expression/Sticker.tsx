import React, { useEffect, useRef, useState } from "react";
import type { AnimationItem, AnimationSegment } from "lottie-web";
import { stickerFile } from "@/lib/expression/stickers";

/**
 * The emoji stuck on a bubble. It lands as a plain glyph, and if there is a
 * moving drawing of it, comes alive: two rounds, then it rests in the pose that
 * looks like the glyph. Point at it or tap it and it goes round once more.
 *
 * Anything that goes wrong leaves the glyph, which is always there underneath.
 */
const LANDED_MS = 800; // the slap in expression.css: 240 waiting, 560 landing
const still = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/* One listener for every sticker. A sticker takes no clicks itself, so that it
   never sits between a finger and the bubble; this only watches where they go. */
interface Spot { el: HTMLElement; over: boolean; again: () => void }
const spots = new Set<Spot>();
const watch = (e: PointerEvent) => {
  const tap = e.type === "pointerdown";
  if (!tap && (e.pointerType !== "mouse" || e.buttons)) return;
  for (const s of spots) {
    const r = s.el.getBoundingClientRect();
    const over = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
    if (over && (tap || !s.over)) s.again();
    if (!tap) s.over = over;
  }
};
function addSpot(s: Spot): () => void {
  if (!spots.size) for (const t of ["pointerdown", "pointermove"] as const) document.addEventListener(t, watch, { passive: true });
  spots.add(s);
  return () => {
    spots.delete(s);
    if (!spots.size) for (const t of ["pointerdown", "pointermove"] as const) document.removeEventListener(t, watch);
  };
}

export default function Sticker({ emoji, now, you }: { emoji: string; now: boolean; you?: boolean }) {
  const stage = useRef<HTMLSpanElement>(null);
  const [alive, setAlive] = useState(false);

  useEffect(() => {
    const file = stickerFile(emoji), el = stage.current;
    if (!now || !file || !el || still()) return;
    const born = performance.now(), gone = new AbortController();
    let art: AnimationItem | undefined, timer = 0, leave = () => {};

    void (async () => {
      const [{ default: lottie }, data] = await Promise.all([
        import("lottie-web/build/player/lottie_light"),
        fetch(file, { signal: gone.signal }).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
      ]);
      if (gone.signal.aborted) return;
      const end: number = data.op, rest: number = data.rest ?? 0;
      const from: AnimationSegment = [rest, end], whole: AnimationSegment = [0, end];
      const home: AnimationSegment[] = rest ? [[0, rest]] : [];
      const a = art = lottie.loadAnimation({ container: el, renderer: "svg", loop: false, autoplay: false, animationData: data, rendererSettings: { progressiveLoad: false } });
      let busy = true;
      const settle = () => { busy = false; a.goToAndStop(rest, true); };
      const play = (rounds: AnimationSegment[]) => { busy = true; a.playSegments(rounds, true); };
      a.setSubframe(false);
      a.addEventListener("complete", () => { a.resetSegments(true); settle(); });
      a.goToAndStop(rest, true);
      if (!el.firstElementChild) throw new Error("nothing drawn");
      setAlive(true);
      timer = window.setTimeout(() => play([from, whole, ...home]), Math.max(0, LANDED_MS - (performance.now() - born)));
      leave = addSpot({ el, over: false, again: () => { if (!busy && !still()) play([from, ...home]); } });
    })().catch(() => { if (!gone.signal.aborted) { art?.destroy(); setAlive(false); } });

    return () => { gone.abort(); clearTimeout(timer); leave(); art?.destroy(); setAlive(false); };
  }, [emoji, now]);

  return (
    <span className={`lb-sticker${you ? " lb-sticker-you" : ""}`} data-now={now ? "" : undefined} aria-hidden={you ? undefined : true}>
      <span style={alive ? { visibility: "hidden" } : undefined}>{emoji}</span>
      <span ref={stage} aria-hidden style={{ position: "absolute", left: "50%", top: "50%", width: "1.2em", height: "1.2em", margin: "-.6em 0 0 -.6em", visibility: alive ? undefined : "hidden" }} />
    </span>
  );
}
