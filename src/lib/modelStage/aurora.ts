// Aurora. Each day is a ray in the curtain, as tall as that day was busy.
// The curtain sways and comes to rest; choosing throws a corona.
import { clamp, ease, hash, type StagePainter } from "./stage";

const paint: StagePainter = (f) => {
  const { ctx, w, h, plot } = f;
  for (let i = 0; i < 46; i++) {
    const a = 0.25 + 0.5 * hash(i + 3) + 0.2 * Math.sin(f.clock * 1.6 + i);
    ctx.fillStyle = `rgba(242,245,252,${clamp(a) * 0.55})`;
    const r = hash(i + 90) > 0.86 ? 1.5 : 1;
    ctx.fillRect(hash(i) * w, hash(i + 50) * h * 0.8, r, r);
  }
  const base = plot.y + plot.h;
  const hill = ctx.createLinearGradient(0, base - 10, 0, h);
  hill.addColorStop(0, "rgba(111,240,192,0)");
  hill.addColorStop(1, "rgba(111,240,192,0.16)");
  ctx.fillStyle = hill;
  ctx.fillRect(0, base - 10, w, h);

  ctx.globalCompositeOperation = "lighter";
  const corona = f.chosen >= 0 ? Math.exp(-f.chosen * 1.3) : 0;
  if (f.series) {
    const s = f.series, rays = 120, rw = (plot.w / rays) * 3.2;
    for (let i = 0; i < rays; i++) {
      const u = i / (rays - 1), at = u * (s.length - 1), k = Math.floor(at);
      const v = s[k] + ((s[k + 1] ?? s[k]) - s[k]) * (at - k);
      const born = ease((f.t - u * 0.7) / 0.9);
      const sway = Math.sin(u * 7 + f.clock * 1.3) * 5 + Math.sin(u * 17 - f.clock * 0.9) * 2.5;
      const x = plot.x + u * plot.w + sway;
      const foot = base - 6 + Math.sin(u * 5 + f.clock * 0.8) * 5;
      const top = foot - (8 + v * (plot.h - 14)) * born * (1 + corona * 0.25);
      const a = (0.05 + 0.1 * (0.6 + 0.4 * Math.sin(u * 60 + f.clock * 2.2))) * born * (1 + corona * 1.5);
      const g = ctx.createLinearGradient(0, top, 0, foot + 5);
      g.addColorStop(0, "rgba(185,166,255,0)");
      g.addColorStop(0.4, `rgba(150,170,255,${a * 0.75})`);
      g.addColorStop(0.86, `rgba(111,240,192,${a * 1.7})`);
      g.addColorStop(1, "rgba(111,240,192,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - rw / 2, top, rw, foot + 5 - top);
    }
  }
  if (corona > 0.02) {
    const g = ctx.createRadialGradient(plot.x + plot.w / 2, plot.y, 2, plot.x + plot.w / 2, plot.y, plot.w * (0.35 + f.chosen * 0.5));
    g.addColorStop(0, `rgba(185,166,255,${0.5 * corona})`);
    g.addColorStop(0.5, `rgba(111,240,192,${0.22 * corona})`);
    g.addColorStop(1, "rgba(111,240,192,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.globalCompositeOperation = "source-over";
};
export default paint;
