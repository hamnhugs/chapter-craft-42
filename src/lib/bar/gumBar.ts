// Fruit Stripe: a stick of gum. Lime while there is plenty, then orange, then
// cherry; what is gone has been bitten off, and only the foil is left.
//
// Gum is viscoelastic: hit it and it wobbles, lean on it and it flows. The
// surface here is both at once, a quick springy part and a slow part that
// follows it and lets go over a couple of seconds, so the worm leaves a dent.
// The stripes are printed on it, so they bend where it stretches. When the worm
// hops, the gum comes with it in strings that thin, sag and snap.

import { clamp } from "@/lib/sprite/wormFx";
import { BAR_H, byHeat, Motes, rgba, type BarFxFactory, type RGB } from "./barFx";

const FLAVOUR: [RGB, RGB, RGB][] = [
  [[34, 164, 84], [246, 128, 24], [222, 26, 56]],
  [[150, 214, 60], [255, 196, 40], [255, 112, 140]],
  [[250, 222, 74], [255, 236, 150], [255, 214, 222]],
  [[46, 190, 160], [240, 92, 52], [184, 20, 84]],
];
const CELL = 5;

export class Gum {
  /** Up is positive. `u` is the springy part, `set` the dent it remembers. */
  u: Float32Array; v: Float32Array; set: Float32Array;
  constructor(readonly n: number) { this.u = new Float32Array(n); this.v = new Float32Array(n); this.set = new Float32Array(n); }
  step(dt: number, x: number | null, load: number) {
    const s = dt / 3;
    for (let q = 0; q < 3; q++) for (let i = 0; i < this.n; i++) {
      const d = x === null ? 9 : ((i + 0.5) * CELL - x) / 11;
      // A foot presses in, and what it displaces swells up on either side.
      const want = -load * 3.4 * (1 - d * d * 0.42) * Math.exp(-d * d * 0.5);
      const l = this.u[Math.max(0, i - 1)], r = this.u[Math.min(this.n - 1, i + 1)];
      this.v[i] += ((want - this.u[i]) * 300 + (l + r - 2 * this.u[i]) * 420 - this.v[i] * 9) * s;
      this.u[i] = clamp(this.u[i] + this.v[i] * s, -6, 9);
      this.set[i] += (this.u[i] * 0.5 - this.set[i]) * Math.min(1, s * 0.9);
    }
  }
  kick(x: number, k: number, width = 12) { for (let i = 0; i < this.n; i++) { const d = ((i + 0.5) * CELL - x) / width; this.v[i] += k * Math.exp(-d * d); } }
  y(i: number) { const j = clamp(Math.round(i), 0, this.n - 1); return this.u[j] * 0.75 + this.set[j]; }
  moving() { return this.v.some((x) => Math.abs(x) > 0.5) || this.u.some((x, i) => Math.abs(x * 0.5 - this.set[i]) > 0.12); }
}

interface Strand { dx: number; len: number; k: number; snapped: number }

const factory: BarFxFactory = ({ ctx, rng, nudge, ride }) => {
  let gum = new Gum(2);
  const crumbs = new Motes(40);
  let strands: Strand[] = [];
  let lift = 0, liftV = 0, bite = 0, busy = true, shimmer = 1;
  const pokes: { x: number; age: number; k: number }[] = [];
  return {
    event(e, k, x) {
      if (e === "pet" || e === "pop") {
        liftV = Math.max(liftV, 70 + 45 * k);
        strands = [-9, -4, 1, 5, 9].map((dx) => ({ dx: dx + (rng() - 0.5) * 3, len: 3.5 + rng() * 5, k: 0.7 + rng() * 0.6, snapped: 0 }));
      }
      if (e === "poke") { gum.kick(x, -130 * k); pokes.push({ x, age: 0, k }); }
      if (e === "clause" || e === "nod") gum.kick(x, -45 * k);
      if (e === "spend") {
        bite = 1; gum.kick(x + 8, 120);
        for (let i = 0; i < 16; i++) crumbs.add({ x: x + rng() * 6, y: rng() * BAR_H, vx: -20 - rng() * 70, vy: -50 - rng() * 80, life: 0.9 + rng() * 0.5, k: 1 + rng() * 2, spin: rng() * 6 });
        pokes.push({ x, age: 0, k: 1 });
      }
      if (e === "refill") { shimmer = 0; gum.kick(x + 20, 150, 30); pokes.push({ x, age: 0, k: 1 }); }
    },
    settled: () => !busy,
    frame({ dt, t, w, x0, heat, worm, reduced }) {
      const n = Math.max(2, Math.ceil(w / CELL)), wx = worm.x;
      if (gum.n !== n) { gum = new Gum(n); for (let i = 0; i < 90; i++) gum.step(1 / 60, wx, 1); }
      // The hop the strings are pulled by; the worm's own squash adds to it.
      liftV += (-lift * 190 - liftV * 7) * dt; lift = Math.max(0, lift + liftV * dt);
      if (!reduced) {
        const chew = worm.voice * Math.sin(t * 21) * 0.9;
        gum.step(dt, wx, clamp(worm.load - lift * 0.14 + chew, -1.2, 2.6));
        for (const p of pokes) { p.age += dt; const reach = wx === null ? 0 : Math.abs(wx - p.x) / 330; if (p.age >= reach && p.age - dt < reach) nudge(p.k * 0.9); }
        while (pokes.length && pokes[0].age > 3) pokes.shift();
        crumbs.step(dt, 330, 0.4);
        bite = Math.max(0, bite - dt * 1.6); shimmer = Math.min(1, shimmer + dt * 0.9);
      }
      if (wx !== null) ride(reduced ? 0 : -gum.y(wx / CELL - 0.5) * 0.8 - lift);
      // Foil: what the gum came in.
      ctx.beginPath(); ctx.roundRect(0, 1, w, BAR_H - 1, 3); ctx.fillStyle = "#d9dde2"; ctx.fill();
      ctx.save(); ctx.clip();
      for (let x = -6, i = 0; x < x0 + 8; x += 6, i++) {
        const tone = 205 + 44 * Math.sin(i * 1.7 + worm.lean * 2.2) * Math.sin(i * 0.6);
        ctx.fillStyle = `rgb(${tone | 0},${(tone + 4) | 0},${(tone + 9) | 0})`;
        ctx.beginPath(); ctx.moveTo(x, 1); ctx.lineTo(x + 6, 1); ctx.lineTo(x + 3, BAR_H); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
      ctx.strokeStyle = "rgba(24,20,20,0.85)"; ctx.lineWidth = 1.3; ctx.beginPath(); ctx.roundRect(0.6, 1, w - 1.2, BAR_H - 1.2, 3); ctx.stroke();

      if (w - x0 > 3) {
        const top = (x: number) => -gum.y(x / CELL - 0.5);
        const shape = () => {
          ctx.beginPath(); ctx.moveTo(x0, top(x0));
          for (let x = x0 + CELL; x < w - 2; x += CELL) ctx.lineTo(x, top(x));
          ctx.quadraticCurveTo(w, top(w), w, 4); ctx.lineTo(w, BAR_H - 3); ctx.quadraticCurveTo(w, BAR_H, w - 3, BAR_H); ctx.lineTo(x0, BAR_H);
          // Two bites and the ridge of gum between them.
          if (x0 > 3) { const r = BAR_H / 4 + 0.4, d = 1 + bite * 0.6; ctx.ellipse(x0, BAR_H - r, 4.4 * d, r, 0, Math.PI / 2, -Math.PI / 2, true); ctx.ellipse(x0, r + top(x0) * 0.5, 4.4 * d, r, 0, Math.PI / 2, -Math.PI / 2, true); }
          ctx.closePath();
        };
        ctx.save(); shape(); ctx.clip();
        const c = FLAVOUR.map((f) => byHeat(f, heat));
        ctx.fillStyle = rgba(c[1]); ctx.fillRect(x0 - 2, -14, w - x0 + 4, BAR_H + 16);
        // Printed stripes: sheared by the slope of the surface under them.
        const wide = 9;
        for (let x = x0 - ((x0 % (wide * 4)) + wide * 4), i = 0; x < w + 16; x += wide, i++) {
          const kind = i % 4; if (kind === 1) continue;
          const a = clamp(x, 0, w), pull = (top(a + 6) - top(a - 6)) * 1.5;
          ctx.fillStyle = rgba(c[kind]);
          ctx.beginPath(); ctx.moveTo(x + 7 + pull, -13); ctx.lineTo(x + 7 + wide * 0.72 + pull * 0.6, -13); ctx.lineTo(x + wide * 0.72, BAR_H + 1); ctx.lineTo(x, BAR_H + 1); ctx.closePath(); ctx.fill();
        }
        if (shimmer < 1) { const x = x0 + (w - x0) * shimmer; const g = ctx.createLinearGradient(x - 26, 0, x + 26, 0); g.addColorStop(0, "rgba(255,255,255,0)"); g.addColorStop(0.5, "rgba(255,255,255,0.85)"); g.addColorStop(1, "rgba(255,255,255,0)"); ctx.fillStyle = g; ctx.fillRect(x - 26, -14, 52, 30); }
        ctx.restore();
        ctx.lineJoin = "round"; shape(); ctx.strokeStyle = "rgba(24,20,20,0.95)"; ctx.lineWidth = 1.5; ctx.stroke();
        // A wet highlight that follows the surface.
        ctx.beginPath(); for (let x = x0 + 7; x < w - 6; x += CELL) ctx.lineTo(x, top(x) + 2.8); ctx.strokeStyle = "rgba(255,255,255,0.6)"; ctx.lineWidth = 1.3; ctx.lineCap = "round"; ctx.stroke();

        // Strings between the gum and the worm's foot.
        if (wx !== null && !reduced) {
          const col = rgba(c[1]), edge = "rgba(24,20,20,0.9)";
          for (const s of strands) {
            if (!s.snapped && lift > s.len) { s.snapped = 0.001; gum.kick(wx + s.dx * 1.6, 46, 6); }
            const bx = wx + s.dx * 1.05, by = top(bx) + 1, fx = wx + s.dx * 0.3, fy = -2.5 - lift;
            const thick = clamp(2.6 * s.k * Math.exp(-lift * 0.16), 0.5, 2.4);
            if (s.snapped) {
              s.snapped += dt * 3; if (s.snapped > 1) continue;
              const r = 1 - s.snapped, curl = Math.sin(s.snapped * 14) * 4 * r;
              for (const pass of [edge, col]) { ctx.strokeStyle = pass; ctx.lineWidth = pass === edge ? 2 : 1; ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo(bx + curl, by - 6 * r, bx + curl * 1.8, by - 11 * r); ctx.stroke(); }
            } else if (lift > 0.6) {
              const sag = (s.len - lift) * 0.25;
              for (const pass of [edge, col]) { ctx.strokeStyle = pass; ctx.lineWidth = thick + (pass === edge ? 1.2 : 0); ctx.beginPath(); ctx.moveTo(bx, by); ctx.quadraticCurveTo((bx + fx) / 2 + sag * Math.sign(s.dx || 1), (by + fy) / 2 + sag, fx, fy); ctx.stroke(); }
            }
          }
          if (lift < 0.3 && Math.abs(liftV) < 4) strands = [];
        }
        for (const m of crumbs.list) { ctx.save(); ctx.translate(m.x, m.y); ctx.rotate(m.spin + m.life * 7); ctx.globalAlpha = clamp(m.life * 3, 0, 1); ctx.fillStyle = rgba(c[(m.k * 7 | 0) % 4]); ctx.fillRect(-m.k, -m.k * 0.7, m.k * 2, m.k * 1.4); ctx.strokeStyle = "rgba(24,20,20,0.8)"; ctx.lineWidth = 0.6; ctx.strokeRect(-m.k, -m.k * 0.7, m.k * 2, m.k * 1.4); ctx.restore(); }
      }
      busy = !reduced && (gum.moving() || strands.length > 0 || crumbs.list.length > 0 || bite > 0 || shimmer < 1 || pokes.length > 0 || Math.abs(liftV) > 4);
    },
  };
};
export default factory;
