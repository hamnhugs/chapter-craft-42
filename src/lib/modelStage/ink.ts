// Scriptorium. A scribe rules the page and writes the month as one line of
// ink, wet at the nib; gold is laid under it. Choosing it sets a wax seal.
import { clamp, ease, points, trace, type StagePainter } from "./stage";

const paint: StagePainter = (f) => {
  const { ctx, w, h, plot } = f;
  const base = plot.y + plot.h;
  if (f.dark) {
    const flick = 1 + 0.05 * Math.sin(f.clock * 9) + 0.04 * Math.sin(f.clock * 23);
    const g = ctx.createRadialGradient(w * 0.82, h * 0.2, 4, w * 0.82, h * 0.2, w * 0.7 * flick);
    g.addColorStop(0, "rgba(232,170,80,0.26)");
    g.addColorStop(1, "rgba(232,170,80,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  ctx.globalAlpha = f.dark ? 0.7 : 0.55;
  ctx.fillStyle = f.colors.border;
  for (let i = 0; i <= 4; i++) ctx.fillRect(plot.x, Math.round(plot.y + (plot.h * i) / 4), plot.w * ease((f.t - i * 0.05) / 0.4), 1);
  ctx.globalAlpha = 1;

  if (f.series) {
    const pts = points(f, 5);
    const u = ease((f.t - 0.25) / 1.7);
    const end = trace(ctx, pts, u);
    ctx.lineTo(end[0], base);
    ctx.lineTo(pts[0][0], base);
    ctx.closePath();
    const sheen = plot.x + ((f.clock * 0.25) % 1.2) * plot.w;
    const gold = ctx.createLinearGradient(sheen - 90, plot.y, sheen + 90, base);
    const ga = clamp((f.t - 0.5) / 1.6) * (f.dark ? 0.42 : 0.5);
    gold.addColorStop(0, `rgba(190,140,40,${ga})`);
    gold.addColorStop(0.5, `rgba(250,220,130,${ga * 1.15})`);
    gold.addColorStop(1, `rgba(190,140,40,${ga})`);
    ctx.fillStyle = gold;
    ctx.fill();
    // Two passes, a hair apart: a broad nib is thick one way and thin the other.
    ctx.strokeStyle = f.colors.fg;
    ctx.lineJoin = "round";
    for (const [dx, dy, lw] of [[0, 0, 1.7], [1.1, -0.9, 1.1]]) {
      ctx.save();
      ctx.translate(dx, dy);
      ctx.lineWidth = lw;
      trace(ctx, pts, u);
      ctx.stroke();
      ctx.restore();
    }
    if (u < 1) {
      // The quill.
      ctx.save();
      ctx.translate(end[0], end[1]);
      ctx.rotate(-0.95 + Math.sin(f.t * 18) * 0.03);
      ctx.fillStyle = f.colors.fg;
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(12, -2); ctx.lineTo(12, 2);
      ctx.fill();
      ctx.fillStyle = f.dark ? "rgba(238,223,186,0.8)" : "rgba(143,32,20,0.72)";
      ctx.beginPath();
      ctx.moveTo(11, 0);
      ctx.quadraticCurveTo(30, -11, 54, -3);
      ctx.quadraticCurveTo(32, 7, 11, 0);
      ctx.fill();
      ctx.restore();
    }
  }
  if (f.chosen >= 0) {
    const k = clamp(f.chosen / 0.22);
    const r = 19, x = plot.x + plot.w - r - 4, y = plot.y + r + 2;
    ctx.save();
    ctx.translate(x, y);
    const s = 1 + (1 - k) * 0.9;
    ctx.scale(s, s);
    ctx.globalAlpha = k;
    ctx.shadowColor = "rgba(40,10,0,0.45)";
    ctx.shadowBlur = 6;
    ctx.shadowOffsetY = 2;
    ctx.beginPath();
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI * 2, rr = r + Math.sin(a * 5 + 1) * 1.6 + Math.sin(a * 9) * 0.9;
      if (i) ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); else ctx.moveTo(rr, 0);
    }
    const wax = ctx.createRadialGradient(-6, -7, 2, 0, 0, r + 3);
    wax.addColorStop(0, "#d2513c");
    wax.addColorStop(1, "#861a10");
    ctx.fillStyle = wax;
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = "rgba(70,8,2,0.6)";
    ctx.beginPath();
    ctx.arc(0, 0, r - 5, 0, 7);
    ctx.stroke();
    // A bookworm's B, pressed in.
    ctx.fillStyle = "rgba(70,8,2,0.75)";
    ctx.font = `700 19px Cormorant, Georgia, serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("B", 0, 1);
    ctx.restore();
  }
};
export default paint;
