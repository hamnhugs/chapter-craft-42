// Fruit Stripe. Every day is a stick of gum in one of the five flavours,
// pushed up out of the pack; foil light slides across. Choosing it bites down
// and the sugar flies.
import { clamp, hash, spring, type StagePainter } from "./stage";

export const FLAVOURS = ["#E63946", "#F28C28", "#F4C95D", "#5FA85A", "#4C8FBF"];

const paint: StagePainter = (f) => {
  const { ctx, w, h, plot } = f;
  const base = plot.y + plot.h;
  // The pack.
  const stripe = 9;
  for (let x = 0, i = 0; x < w; x += stripe, i++) {
    ctx.fillStyle = FLAVOURS[i % 5];
    ctx.fillRect(x, base, stripe, h - base);
  }
  ctx.fillStyle = "#111";
  ctx.fillRect(0, base, w, 1.5);

  if (f.series) {
    const n = f.series.length, slot = plot.w / n, bw = Math.max(3, slot - 2.5);
    const chew = f.chosen >= 0 && f.chosen < 0.7 ? 1 - 0.32 * Math.sin((f.chosen / 0.7) * Math.PI) : 1;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, w, base);
    ctx.clip();
    for (let i = 0; i < n; i++) {
      const up = spring((f.t - i * 0.018) / 0.75);
      const bh = Math.max(3, f.series[i] * (plot.h - 6)) * up * chew;
      const x = plot.x + i * slot;
      ctx.beginPath();
      ctx.roundRect(x, base - bh, bw, bh + 8, 2.5);
      ctx.fillStyle = FLAVOURS[i % 5];
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = "#111";
      ctx.stroke();
    }
    // Foil: one band of light, crossing the sticks only.
    ctx.globalCompositeOperation = "source-atop";
    const bx = plot.x - 60 + ((f.clock * 0.32) % 1.3) * (plot.w + 120);
    const g = ctx.createLinearGradient(bx - 34, 0, bx + 34, 24);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,0.55)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(plot.x, plot.y, plot.w, plot.h);
    ctx.restore();
  }
  if (f.chosen >= 0 && f.chosen < 1.5) {
    const t = f.chosen;
    for (let i = 0; i < 54; i++) {
      const vx = (hash(i) - 0.5) * 420, vy = -90 - hash(i + 60) * 190;
      const x = plot.x + plot.w / 2 + vx * t, y = base - 12 + vy * t + 260 * t * t;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(hash(i + 9) * 6 + t * 7);
      ctx.globalAlpha = clamp(1.5 - t);
      ctx.fillStyle = FLAVOURS[i % 5];
      const s = 3 + hash(i + 30) * 4;
      ctx.fillRect(-s / 2, -s / 2, s, s);
      ctx.restore();
    }
  }
};
export default paint;
