// Dexter's Laboratory. Usage on an oscilloscope: the beam sweeps once, then a
// reticle springs to the busiest day and reads it out. Choosing it throws the
// switch, and an arc jumps the terminals.
import { clamp, hash, points, spring, trace, type StagePainter } from "./stage";

const paint: StagePainter = (f) => {
  const { ctx, w, h, plot } = f;
  ctx.lineWidth = 1;
  for (let x = plot.x; x <= plot.x + plot.w + 1; x += plot.w / 10) {
    ctx.fillStyle = "rgba(0,238,252,0.12)";
    ctx.fillRect(Math.round(x), plot.y, 1, plot.h);
  }
  for (let i = 0; i <= 4; i++) {
    ctx.fillStyle = i === 4 ? "rgba(0,238,252,0.4)" : "rgba(0,238,252,0.12)";
    ctx.fillRect(plot.x, Math.round(plot.y + (plot.h * i) / 4), plot.w, 1);
  }
  if (f.series) {
    const pts = points(f, 4);
    const sweep = clamp(f.t / 1.1);
    ctx.lineJoin = "round";
    let end: [number, number] = pts[0];
    for (const [lw, blur, col] of [[5, 14, "rgba(0,238,252,0.25)"], [1.8, 7, "#7df8ff"]] as const) {
      ctx.lineWidth = lw;
      ctx.shadowBlur = blur;
      ctx.shadowColor = "#00eefc";
      ctx.strokeStyle = col;
      end = trace(ctx, pts, sweep);
      ctx.stroke();
    }
    if (sweep < 1) {
      ctx.beginPath();
      ctx.arc(end[0], end[1], 3.2, 0, 7);
      ctx.fillStyle = "#fff";
      ctx.fill();
    }
    ctx.shadowBlur = 0;

    const k = spring((f.t - 1.1) / 0.8);
    if (k > 0) {
      let top = 0;
      f.series.forEach((v, i) => { if (v > f.series![top]) top = i; });
      const [px, py] = pts[top];
      const r = 10 + (1 - k) * 46;
      ctx.strokeStyle = "#ff6fd0";
      ctx.lineWidth = 1.5;
      for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        ctx.beginPath();
        ctx.moveTo(px + sx * r, py + sy * (r - 5));
        ctx.lineTo(px + sx * r, py + sy * r);
        ctx.lineTo(px + sx * (r - 5), py + sy * r);
        ctx.stroke();
      }
      if (f.t > 1.5) {
        ctx.font = `600 10px ${f.labelFont}`;
        const label = `PEAK ${f.peak}`;
        const tw = ctx.measureText(label).width;
        const lx = px + 16 + tw > w - 4 ? px - 18 - tw : px + 16;
        ctx.fillStyle = "rgba(21,6,41,0.85)";
        ctx.fillRect(lx - 4, py - 3, tw + 8, 15);
        ctx.fillStyle = "#ffd0f0";
        ctx.fillText(label, lx, py + 8);
      }
    }
  }
  if (f.chosen >= 0 && f.chosen < 0.9) {
    const a = 1 - f.chosen / 0.9, frame = Math.floor(f.chosen * 24);
    ctx.shadowBlur = 16;
    ctx.shadowColor = "#bd00ff";
    ctx.strokeStyle = `rgba(240,215,255,${a})`;
    ctx.lineWidth = 2;
    for (let b = 0; b < 2; b++) {
      ctx.beginPath();
      for (let i = 0; i <= 22; i++) {
        const y = h / 2 + (hash(i * 3.1 + frame * 7 + b * 41) - 0.5) * h * 0.7 * Math.sin((i / 22) * Math.PI);
        if (i) ctx.lineTo((w * i) / 22, y); else ctx.moveTo(0, y);
      }
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
  }
};
export default paint;
