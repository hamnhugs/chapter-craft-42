// Desolate Lab. Steel gauges in a dark room, and the dust on them is the
// model's age: one listed this week is clean, a two-year-old one is buried.
// Choosing it blows the dust off.
import { clamp, ease, hash, type StagePainter } from "./stage";

/** 0 = listed today, 1 = two years of dust. */
export const dustDepth = (ageDays: number): number => clamp(Math.sqrt(Math.max(0, ageDays) / 730));

/** The tube light: dead, a stutter, then on. */
export const lamp = (t: number): number =>
  t < 0.12 ? 0.12 : t < 0.18 ? 0.8 : t < 0.36 ? 0.2 : t < 0.42 ? 0.95 : t < 0.6 ? 0.45 : 1;

const paint: StagePainter = (f) => {
  const { ctx, w, h, plot } = f;
  const on = lamp(f.t), base = plot.y + plot.h;
  const blown = f.chosen < 0 ? 0 : ease(f.chosen / 0.9);
  const cone = ctx.createRadialGradient(plot.x + plot.w / 2, -20, 10, plot.x + plot.w / 2, 0, plot.w * 0.8);
  cone.addColorStop(0, `rgba(229,226,225,${0.16 * on})`);
  cone.addColorStop(1, "rgba(229,226,225,0)");
  ctx.fillStyle = cone;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = `rgba(229,226,225,${0.35 * on})`;
  ctx.fillRect(plot.x, base, plot.w, 1);

  const depth = dustDepth(f.ageDays) * (1 - blown);
  const pile = 1.5 + depth * 9;
  if (f.series) {
    const n = f.series.length, slot = plot.w / n, bw = Math.max(2, slot - 3);
    for (let i = 0; i < n; i++) {
      const bh = Math.max(2, f.series[i] * (plot.h - pile - 4)) * ease((f.t - 0.35 - i * 0.012) / 0.6);
      const x = plot.x + i * slot, top = base - bh;
      const last = i === n - 1;
      const g = ctx.createLinearGradient(x, 0, x + bw, 0);
      const lo = 60 + 70 * on, hi = 100 + 90 * on;
      g.addColorStop(0, last ? `rgba(207,105,89,${0.55 + 0.45 * on})` : `rgb(${lo},${lo + 2},${lo + 4})`);
      g.addColorStop(0.35, last ? "#cf6959" : `rgb(${hi},${hi + 1},${hi + 2})`);
      g.addColorStop(1, last ? "#7c3a30" : "rgb(48,50,52)");
      ctx.fillStyle = g;
      ctx.fillRect(x, top, bw, bh);
      if (depth > 0.02) {
        ctx.fillStyle = `rgba(168,160,148,${0.35 + 0.45 * depth})`;
        ctx.beginPath();
        ctx.moveTo(x - 1, top);
        ctx.quadraticCurveTo(x + bw * (0.3 + 0.4 * hash(i)), top - pile * 1.7 * (0.6 + 0.4 * hash(i + 7)), x + bw + 1, top);
        ctx.fill();
      }
    }
  }
  if (depth > 0.02) {
    ctx.fillStyle = `rgba(168,160,148,${0.12 + 0.3 * depth})`;
    ctx.beginPath();
    ctx.moveTo(0, h);
    for (let x = 0; x <= w; x += 12) ctx.lineTo(x, base + 4 - pile * 0.5 * (0.5 + 0.5 * Math.sin(x * 0.05) * Math.sin(x * 0.013 + 2)));
    ctx.lineTo(w, h);
    ctx.fill();
  }
  // Motes in the light, or the whole lot leaving.
  for (let i = 0; i < 40; i++) {
    const drift = f.clock * (3 + hash(i) * 5);
    let x = hash(i + 1) * w + Math.sin(f.clock * 0.6 + i) * 6, y = (hash(i + 2) * h + drift) % h;
    let a = 0.12 + 0.3 * hash(i + 3);
    if (f.chosen >= 0 && f.chosen < 1.4) {
      x += f.chosen * (240 + hash(i + 5) * 380);
      y -= f.chosen * 34 * hash(i + 6);
      a = 0.75 * (1 - f.chosen / 1.4);
    }
    ctx.fillStyle = `rgba(214,206,194,${a * on})`;
    const r = 0.8 + hash(i + 4) * 1.2;
    ctx.fillRect(x, y, r, r);
  }
};
export default paint;
