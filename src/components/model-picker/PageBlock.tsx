import React, { useEffect, useRef } from "react";
import { clamp, ease, hash } from "@/lib/modelStage/stage";

/**
 * Money as a book, seen from the side it opens on. Its thickness is how many
 * replies the money buys, next to the other shop's book; its paper is ruffled
 * the way this one model's id says, so no two models have the same book. The
 * hole is real too: the worm has eaten as far as the replies already had.
 *
 * It says nothing the words beside it don't, and it holds still after 1.6 s.
 */
const H = 46, RUN_S = 1.6;

const PageBlock: React.FC<{ seed: string; pages: number; most: number; eaten: number; worm: boolean }> = ({ seed, pages, most, eaten, worm }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const from = useRef(0);

  useEffect(() => {
    const canvas = ref.current, ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let raf = 0;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const begun = performance.now(), start = from.current, goal = most > 0 ? pages / most : 0;
    let n = 7;
    for (const c of seed) n = (n * 31 + c.charCodeAt(0)) % 9973;

    const draw = (t: number) => {
      const w = canvas.clientWidth;
      if (!w) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = H * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, H);
      const cs = getComputedStyle(canvas);
      const tint = (name: string, a = 1) => `hsl(${cs.getPropertyValue(name).trim()} / ${a})`;
      const share = start + (goal - start) * ease(t / 0.7);
      from.current = share;
      if (share <= 0) return;
      const top = 14, foot = H - 3, cover = 4;
      const width = Math.max(12, (w - 30) * share), inside = width - cover * 2;
      // Paper, then its leaves: each line leans and stops a little differently.
      ctx.fillStyle = tint("--surface-container-highest");
      ctx.fillRect(cover, top + 2, inside, foot - top - 4);
      const leaves = Math.max(1, Math.min(pages, Math.floor(inside / 2.6)));
      ctx.lineWidth = 1;
      for (let i = 0; i < leaves; i++) {
        const x = cover + ((i + 0.5) / leaves) * inside, r = hash(n + i);
        ctx.strokeStyle = tint("--foreground", 0.16 + r * 0.34);
        ctx.beginPath();
        ctx.moveTo(x, top + 2 + r * 2.5);
        ctx.quadraticCurveTo(x + (hash(n + i * 3) - 0.5) * 2, (top + foot) / 2, x, foot - 2 - hash(n + i * 7) * 2);
        ctx.stroke();
      }
      const gone = pages > 0 ? clamp(eaten / pages) : 0;
      const mid = (top + foot) / 2 + 1;
      const wave = (x: number) => mid + Math.sin(x * 0.045 + n) * 4;
      if (gone > 0) {
        ctx.strokeStyle = tint("--background");
        ctx.lineWidth = 10;
        ctx.lineCap = "round";
        ctx.beginPath();
        const end = cover + inside * gone * ease(t / 1.1);
        for (let x = cover; x <= end; x += 3) ctx.lineTo(x, wave(x));
        ctx.lineTo(end, wave(end));
        ctx.stroke();
      }
      ctx.fillStyle = tint("--primary");
      for (const x of [0, width - cover]) { ctx.beginPath(); ctx.roundRect(x, top - 1, cover, foot - top + 2, 1.5); ctx.fill(); }
      if (worm) {
        // In the hole if it has eaten; else along the top, to the last page.
        const u = ease(t / 1.2), into = gone > 0;
        const head = into ? cover + inside * gone * u : 12 + (width - 6) * u;
        const y = (x: number, i: number) => (into ? wave(x) : top - 6 - Math.max(0, Math.sin(t * 9 - i * 0.9)) * 2.2 * (1 - u));
        for (let i = 6; i >= 0; i--) {
          const x = head - i * 4.2;
          if (x < (into ? -2 : 2)) continue;
          ctx.fillStyle = tint(i % 2 ? "--ring" : "--foreground");
          ctx.beginPath(); ctx.arc(x, y(x, i), i === 0 ? 4.8 : 3.9 - i * 0.18, 0, 7); ctx.fill();
        }
        ctx.fillStyle = tint("--background");
        ctx.beginPath(); ctx.arc(head + 1.6, y(head, 0) - 1.2, 1.2, 0, 7); ctx.fill();
      }
    };
    const loop = (now: number) => {
      const t = (now - begun) / 1000;
      draw(still ? RUN_S : Math.min(t, RUN_S));
      if (!still && t < RUN_S) raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    const ro = new ResizeObserver(() => { if (performance.now() - begun > RUN_S * 1000 || still) draw(RUN_S); });
    ro.observe(canvas);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [seed, pages, most, eaten, worm]);

  return <canvas ref={ref} className="mp-book" aria-hidden />;
};

export default PageBlock;
