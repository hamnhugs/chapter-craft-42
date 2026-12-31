// Dexter's Lab: the worm is a load on a beam, seen through crossed polarisers.
//
// Clear plastic between polarising filters shows its own stress as coloured
// fringes. This is that, worked out rather than painted: the beam's bending is
// its first six modes, each a damped spring pushed by the worm's weight; the
// stress is bending (moment times distance from the middle) plus the fan that
// spreads under a point load (Flamant). Stress delays one polarisation by a
// distance, and each colour of light comes through as sin²(π·delay/wavelength).
// No stress is black, and the order of the colours is the real one.
// The spent part is only the drawing of a beam.

import { clamp } from "@/lib/sprite/wormFx";
import { BAR_H, byHeat, mix, rgba, type BarFxFactory, type RGB } from "./barFx";

const INK: [RGB, RGB, RGB] = [[40, 240, 150], [255, 186, 60], [255, 70, 110]];
const MODES = 6;
const COL = 2, ROWS = 12;

/** White light between crossed polarisers, for a delay in micrometres. */
export function fringe(delay: number): RGB {
  const out = [0.65, 0.54, 0.45].map((l) => 255 * Math.sin((Math.PI * delay) / l) ** 2 * Math.exp(-delay * 0.16));
  return [out[0], out[1], out[2]];
}

export class Beam {
  q = new Float32Array(MODES); v = new Float32Array(MODES);
  /** `loads` are [place 0..1, weight]. Ends rest on supports. */
  step(dt: number, loads: [number, number][]) {
    for (let s = 0; s < 4; s++) for (let m = 0; m < MODES; m++) {
      const n = m + 1, w = 9 * Math.pow(n, 1.35);
      let f = 0; for (const [u, p] of loads) f += p * Math.sin(n * Math.PI * u);
      const rest = (f * 6.5) / (n * n * n);
      this.v[m] += ((rest - this.q[m]) * w * w - this.v[m] * (1.7 + n * 1.1)) * (dt / 4);
      this.q[m] += this.v[m] * (dt / 4);
    }
  }
  kick(u: number, k: number) { for (let m = 0; m < MODES; m++) this.v[m] += (k * Math.sin((m + 1) * Math.PI * u)) / (m + 1); }
  /** Sag in px. */
  y(u: number) { let s = 0; for (let m = 0; m < MODES; m++) s += this.q[m] * Math.sin((m + 1) * Math.PI * u); return s; }
  /** Bending moment, arbitrary units: the curvature of the shape. */
  moment(u: number) { let s = 0; for (let m = 0; m < MODES; m++) s += this.q[m] * (m + 1) ** 2 * Math.sin((m + 1) * Math.PI * u); return s; }
  moving() { return this.v.some((x) => Math.abs(x) > 0.12); }
}

const factory: BarFxFactory = ({ ctx, nudge, ride }) => {
  const beam = new Beam();
  const pokes: { x: number; k: number; age: number }[] = [];
  const cell = document.createElement("canvas"); let img: ImageData | null = null; const cg = cell.getContext("2d");
  let busy = true, first = true, shown = 1, gauge = 0, scan = 0;
  return {
    event(e, k, x) {
      if (e === "poke") pokes.push({ x, k, age: 0 });
      if (e === "pop" || e === "pet") beam.kick(0.93, 34 * k);
      if (e === "clause" || e === "nod") beam.kick(0.93, 9 * k);
      if (e === "spend" || e === "refill") { scan = 1; beam.kick(0.5, e === "spend" ? 26 : -26); }
      if (pokes.length > 5) pokes.shift();
    },
    settled: () => !busy,
    frame({ dt, t, w, x0, heat, worm, reduced }) {
      const wx = worm.x, u = wx === null ? 0.9 : clamp(wx / w, 0.02, 0.98);
      const weight = wx === null ? 0 : reduced ? 1 : worm.load + worm.voice * 0.9 * Math.sin(t * 34) + (worm.breath - 0.5) * 0.25 * worm.alive;
      const loads: [number, number][] = [[u, weight * 1.5]];
      for (const p of pokes) { p.age += dt; loads.push([p.x / w, 1.6 * p.k * Math.max(0, 1 - p.age / 0.5)]); if (p.age > 0.22 && p.age - dt <= 0.22) nudge(p.k * 0.8); }
      while (pokes.length && pokes[0].age > 0.6) pokes.shift();
      if (first || reduced) { for (let i = 0; i < 400; i++) beam.step(1 / 60, loads); first = false; } else beam.step(dt, loads);
      scan = Math.max(0, scan - dt * 0.9);
      shown += (weight - shown) * Math.min(1, dt * 5); gauge = shown;
      const ink = byHeat(INK, heat);
      const y = (x: number) => 7 * Math.tanh(beam.y(x / w) / 7);

      // Supports, and the line the beam would be without a load.
      ctx.lineWidth = 1; ctx.strokeStyle = "rgba(120,220,255,0.55)";
      for (const x of [7, w - 7]) { ctx.beginPath(); ctx.moveTo(x, BAR_H + 1); ctx.lineTo(x - 5, BAR_H + 8); ctx.lineTo(x + 5, BAR_H + 8); ctx.closePath(); ctx.stroke(); }
      ctx.setLineDash([5, 3, 1, 3]); ctx.strokeStyle = "rgba(120,220,255,0.35)"; ctx.beginPath(); ctx.moveTo(0, BAR_H / 2); ctx.lineTo(w, BAR_H / 2); ctx.stroke(); ctx.setLineDash([]);

      // The spent part: outline, stations and hatching, nothing in it.
      const outline = (a: number, b: number) => { ctx.beginPath(); for (let x = a; x <= b; x += 6) ctx.lineTo(x, y(x)); ctx.lineTo(b, y(b)); for (let x = b; x >= a; x -= 6) ctx.lineTo(x, y(x) + BAR_H); ctx.lineTo(a, y(a) + BAR_H); ctx.closePath(); };
      if (x0 > 2) {
        outline(0, x0); ctx.fillStyle = "rgba(14,8,40,0.8)"; ctx.fill(); ctx.strokeStyle = "rgba(120,220,255,0.6)"; ctx.stroke();
        ctx.save(); ctx.clip(); ctx.strokeStyle = "rgba(120,220,255,0.2)"; ctx.beginPath();
        for (let x = -12; x < x0; x += 7) { ctx.moveTo(x, y(clamp(x, 0, w)) + BAR_H); ctx.lineTo(x + 12, y(clamp(x, 0, w))); } ctx.stroke(); ctx.restore();
      }

      // The plastic: a small picture of the stress, hung on the bent shape.
      const cols = Math.max(1, Math.ceil((w - x0) / COL));
      if (cg && w - x0 > 1) {
        if (!img || cell.width !== cols) { cell.width = cols; cell.height = ROWS; img = cg.createImageData(cols, ROWS); }
        const px = img.data;
        for (let c = 0; c < cols; c++) {
          const x = x0 + (c + 0.5) * COL, m = beam.moment(clamp(x / w, 0, 1));
          for (let r = 0; r < ROWS; r++) {
            const yy = ((r + 0.5) / ROWS) * BAR_H, eta = (yy - BAR_H / 2) / (BAR_H / 2);
            let s = m * eta * 0.17;
            const fan = (lx: number, p: number) => { const dx = x - lx, dy = yy + 3.5; const d2 = dx * dx + dy * dy; return (p * 20 * dy) / d2; };
            if (wx !== null) s -= fan(wx, weight * 0.72);
            for (const p of pokes) s -= fan(p.x, 1.1 * p.k * Math.max(0, 1 - p.age / 0.5));
            const delay = Math.abs(s) * 0.62 + 0.12, col = mix([ink[0] * 0.72, ink[1] * 0.72, ink[2] * 0.72], fringe(delay), 0.92 * clamp(delay * 2.6 - 0.35, 0, 1)), i = (r * cols + c) * 4;
            px[i] = Math.min(255, col[0] * 1.1); px[i + 1] = Math.min(255, col[1] * 1.1); px[i + 2] = Math.min(255, col[2] * 1.1); px[i + 3] = 255;
          }
        }
        cg.putImageData(img, 0, 0);
        ctx.imageSmoothingEnabled = true;
        for (let c = 0; c < cols; c++) { const x = x0 + c * COL, cw = Math.min(COL, w - x); if (cw > 0) ctx.drawImage(cell, c, 0, 1, ROWS, x, y(x), cw + 0.4, BAR_H); }
        // It is a clear thing: one light along the top edge.
        ctx.beginPath(); for (let x = x0 + 4; x < w - 3; x += 6) ctx.lineTo(x, y(x) + 2.4); ctx.strokeStyle = "rgba(255,255,255,0.4)"; ctx.lineWidth = 1; ctx.stroke();
        outline(x0, w); ctx.strokeStyle = rgba(ink, 0.95); ctx.lineWidth = 1.1; ctx.stroke();
      }

      // Where the reading is taken: a caliper jaw, and after a change a scan.
      const e = y(x0);
      ctx.strokeStyle = rgba(ink, 1); ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x0, e - 5); ctx.lineTo(x0, e + BAR_H + 4); ctx.moveTo(x0 - 4, e - 5); ctx.lineTo(x0 + 4, e - 5); ctx.stroke();
      if (scan > 0) { const x = x0 + (w - x0) * (1 - scan); ctx.fillStyle = rgba([255, 255, 255], scan * 0.9); ctx.fillRect(x, y(x) - 3, 1.6, BAR_H + 6); }
      if (wx !== null) ride(y(wx));
      // The load, as an engineer would draw it.
      if (wx !== null && w > 320) {
        const lx = wx - 30, len = clamp(5 + gauge * 5, 3, 17), ty = y(lx);
        ctx.strokeStyle = ctx.fillStyle = "rgba(255,96,190,0.95)"; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.moveTo(lx, ty - 3 - len); ctx.lineTo(lx, ty - 3); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(lx, ty - 1); ctx.lineTo(lx - 2.6, ty - 6); ctx.lineTo(lx + 2.6, ty - 6); ctx.fill();
        ctx.font = "600 8px 'JetBrains Mono', ui-monospace, monospace"; ctx.textAlign = "right"; ctx.textBaseline = "alphabetic";
        ctx.fillText(`${Math.max(0, gauge * 1.2).toFixed(2)} mN`, lx - 5, ty - 7);
      }
      busy = !reduced && (beam.moving() || pokes.length > 0 || scan > 0 || Math.abs(weight - shown) > 0.02);
    },
  };
};
export default factory;
