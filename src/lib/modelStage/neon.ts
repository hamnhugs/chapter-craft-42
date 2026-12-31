// Bookworm Studio. The usage line is a neon tube over a wet street, under a
// row of marquee bulbs. It strikes on like a real one: a few flashes, then
// overshoot. Choosing the model runs the whole sign at full current.
import { clamp, points, trace, type StagePainter } from "./stage";

/** Tube brightness while it strikes: 0..~1.25. */
export function strike(t: number): number {
  if (t < 0.08) return 0;
  if (t < 0.14) return 0.9;
  if (t < 0.24) return 0.08;
  if (t < 0.29) return 1;
  if (t < 0.43) return 0.15;
  if (t < 0.5) return 1.1;
  return 1 + 0.25 * Math.exp(-(t - 0.5) * 5);
}

const paint: StagePainter = (f) => {
  const { ctx, w, h, plot } = f;
  const on = strike(f.t) + (f.chosen >= 0 ? 0.9 * Math.exp(-f.chosen * 1.6) : 0);
  const street = plot.y + plot.h;

  const glow = ctx.createLinearGradient(0, street - 60, 0, h);
  glow.addColorStop(0, "rgba(106,53,217,0)");
  glow.addColorStop(1, `rgba(106,53,217,${0.34 * clamp(on)})`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // Marquee bulbs, chasing.
  const gap = 14, count = Math.floor((w - 12) / gap);
  const step = Math.floor(f.clock * 7);
  for (let i = 0; i <= count; i++) {
    const lit = f.chosen >= 0 && f.chosen < 1.4 ? Math.floor(f.chosen * 12) % 2 === i % 2 || f.chosen > 0.7 : (i - step) % 3 === 0;
    const x = 6 + (w - 12 - count * gap) / 2 + i * gap;
    ctx.beginPath();
    ctx.arc(x, 6, 2, 0, 7);
    ctx.fillStyle = lit ? "#ffe9b0" : "rgba(255,201,77,0.28)";
    ctx.shadowColor = "#ffc94d";
    ctx.shadowBlur = lit ? 9 : 0;
    ctx.fill();
  }
  ctx.shadowBlur = 0;

  ctx.fillStyle = "rgba(46,230,255,0.22)";
  ctx.fillRect(plot.x, street, plot.w, 1);
  if (!f.series) return;

  const pts = points(f, 6);
  const tube = ctx.createLinearGradient(plot.x, 0, plot.x + plot.w, 0);
  tube.addColorStop(0, "#ff3d9a");
  tube.addColorStop(0.55, "#b26bff");
  tube.addColorStop(1, "#2ee6ff");
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const draw = (alpha: number) => {
    for (const [width, blur, a, core] of [[7, 22, 0.35, false], [3.4, 10, 0.95, false], [1.2, 0, 0.95, true]] as const) {
      ctx.globalAlpha = clamp(a * on * alpha);
      ctx.strokeStyle = core ? "#fff6ff" : tube;
      ctx.shadowColor = "#ff5fb0";
      ctx.shadowBlur = blur;
      ctx.lineWidth = width;
      trace(ctx, pts);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  };
  // The unlit glass is always there.
  ctx.strokeStyle = "rgba(195,189,224,0.25)";
  ctx.lineWidth = 2.5;
  trace(ctx, pts);
  ctx.stroke();
  draw(1);

  // The street gives it back, squashed and rippling.
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, street + 1, w, h - street);
  ctx.clip();
  ctx.translate(Math.sin(f.clock * 2.4) * 1.2, street * 1.35 + 1);
  ctx.scale(1, -0.35);
  draw(0.32);
  ctx.restore();
};
export default paint;
