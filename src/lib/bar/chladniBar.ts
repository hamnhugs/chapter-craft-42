// Desolate Lab: a trough of glowing dust on a plate that the voice shakes.
//
// Sand on a vibrating plate leaves the parts that move and gathers where the
// plate is still: Chladni's figures. The rule behind it (Grabec) is that each
// grain hops at random by an amount set by the vibration under it, so dust
// spreads at a rate D = amplitude² and drifts to where D is least. In one
// dimension that is one line of arithmetic per cell, ∂ρ/∂t = ∂²(Dρ)/∂x², done
// here so that no dust is made or lost. The worm's voice sets the plate going
// and its loudness picks the note, so it speaks in heaps and hollows. Silence
// lets them slump. The dust is phosphor: green, amber, then red.

import { clamp } from "@/lib/sprite/wormFx";
import { BAR_H, byHeat, glowSprite, mix, Motes, rgba, type BarFxFactory, type RGB } from "./barFx";

const PHOSPHOR: [RGB, RGB, RGB] = [[96, 255, 138], [255, 178, 44], [255, 66, 48]];
export const CELL = 3;
const DEPTH = 6.2; // px of dust when it lies flat

export class Dust {
  rho: Float32Array; private f: Float32Array;
  constructor(readonly n: number) { this.rho = new Float32Array(n).fill(1); this.f = new Float32Array(n + 1); }
  /** `amp(i)` is the vibration of the plate at a cell, 0..1. */
  shake(dt: number, from: number, amp: (i: number) => number, slump: number) {
    const { rho, f, n } = this, k = Math.min(0.24, dt * 26);
    const D = (i: number) => amp(i) ** 2 * k + slump * Math.min(0.2, dt * 6);
    for (let s = 0; s < 2; s++) {
      f.fill(0);
      for (let i = from + 1; i < n; i++) f[i] = D(i - 1) * rho[i - 1] - D(i) * rho[i];
      for (let i = from; i < n; i++) rho[i] += f[i] - f[i + 1];
    }
  }
  /** Throw dust out of a spot to either side; what leaves lands next door. */
  crater(at: number, k: number, from: number, r = 4) {
    for (let d = 0; d < r; d++) for (const s of d ? [-1, 1] : [1]) {
      const i = at + d * s, j = at + (r + d + 1) * s;
      if (i < from || i >= this.n || j < from || j >= this.n) continue;
      const m = this.rho[i] * clamp(k * (1 - d / r), 0, 0.8);
      this.rho[i] -= m; this.rho[j] += m;
    }
  }
  /** The dust that is left always covers what is left of the trough. */
  refit(from: number, before: number) {
    if (from > before) for (let i = before; i < from; i++) this.rho[i] = 0;
    else for (let i = from; i < before; i++) this.rho[i] = 1;
  }
  mass() { return this.rho.reduce((a, b) => a + b, 0); }
}

/** The plate's shape for note `n`: still at the nodes, free at both ends. */
export const plate = (u: number, n: number) => Math.abs(Math.cos(n * Math.PI * u));

const factory: BarFxFactory = ({ ctx, rng, nudge, ride }) => {
  let dust = new Dust(2), from = 0, grain: HTMLCanvasElement | null = null;
  const motes = new Motes(70);
  const glows = PHOSPHOR.map((c) => glowSprite(c));
  let note = 5, amp = 0, shock: { x: number; age: number; k: number }[] = [], tremble = 0, busy = true, hush = 9;
  return {
    event(e, k, x) {
      if (e === "pop" || e === "pet") { shock.push({ x, age: 0, k }); tremble = Math.max(tremble, 0.6 * k); }
      if (e === "poke") { shock.push({ x, age: 0, k: k * 0.8 }); }
      if (e === "topic" || e === "glint") { note = 3 + Math.floor(rng() * 7); tremble = Math.max(tremble, 0.7); }
      if (e === "clause") note = 4 + ((note + 2) % 7);
      if (e === "spend" || e === "refill") { tremble = 1; shock.push({ x: x + 6, age: 0, k: 1 }); }
      if (shock.length > 6) shock.shift();
    },
    settled: () => !busy,
    frame({ dt, t, w, x0, heat, worm, reduced }) {
      const n = Math.max(2, Math.ceil(w / CELL)), edge = clamp(Math.floor(x0 / CELL), 0, n - 1), wx = worm.x;
      if (dust.n !== n) {
        dust = new Dust(n); from = 0; grain = document.createElement("canvas"); grain.width = 256; grain.height = 48;
        const g = grain.getContext("2d");
        if (g) for (let i = 0; i < 2600; i++) { const b = rng(); g.fillStyle = b > 0.86 ? "rgba(255,255,255,0.85)" : b > 0.4 ? "rgba(255,255,255,0.16)" : "rgba(0,0,0,0.42)"; g.fillRect(rng() * 256, rng() * 48, 1 + rng(), 1 + rng() * 0.6); }
      }
      if (edge !== from) { dust.refit(edge, from); from = edge; }
      const span = Math.max(1, n - from);
      if (!reduced) {
        tremble = Math.max(0, tremble - dt * 0.75);
        const want = clamp(worm.voice * 1.15 + worm.think * 0.42 + tremble, 0, 1);
        amp += (want - amp) * Math.min(1, dt * (want > amp ? 14 : 5));
        if (worm.voice > 0.05) { const to = 4 + worm.voice * 7; note += (to - note) * Math.min(1, dt * 1.5); }
        hush = amp > 0.03 ? 0 : hush + dt;
        const a = amp, k = Math.max(2, Math.min(note, span / 7));
        dust.shake(dt, from, (i) => a * plate((i - from) / span, k), hush > 0.25 && hush < 4.2 ? 1 : 0);
        // Grains thrown where the plate moves most.
        if (a > 0.08) for (let q = 0; q < 3; q++) if (rng() < a * 0.55) {
          const i = from + Math.floor(rng() * span), p = plate((i - from) / span, k);
          if (p > 0.6 && dust.rho[i] > 0.15) motes.add({ x: i * CELL, y: BAR_H - 2 - dust.rho[i] * DEPTH, vx: (rng() - 0.5) * 24, vy: -30 - rng() * 75 * a * p, life: 0.8, k: 0.6 + rng() * 0.7, spin: 0 });
        }
        for (const s of shock) {
          if (s.age === 0) {
            const i = Math.round(s.x / CELL); dust.crater(i, 0.75 * s.k, from, 5);
            for (let q = 0; q < 12 * s.k; q++) motes.add({ x: s.x + (rng() - 0.5) * 22, y: 2, vx: (rng() - 0.5) * 100, vy: -40 - rng() * 100, life: 1.1, k: 0.6 + rng() * 0.8, spin: 0 });
          }
          s.age += dt;
          const reach = wx === null ? 99 : Math.abs(wx - s.x) / 260; if (reach > 0.04 && s.age >= reach && s.age - dt < reach) nudge(s.k * 0.8);
        }
        shock = shock.filter((s) => s.age < 2.8);
        motes.step(dt, 300, 0.6, (m) => m.vy > 0 && m.y > BAR_H - 3);
      }
      // It buzzes with the plate, and jumps when the plate is struck.
      if (wx !== null) ride(reduced ? 0 : Math.sin(t * 71) * amp * 0.7 - tremble * tremble * Math.abs(Math.sin(t * 17)) * 5);
      const col = byHeat(PHOSPHOR, heat), glow = glows[Math.round(clamp(heat, 0, 2))];

      // The trough: stamped steel, with marks punched along it.
      const steel = ctx.createLinearGradient(0, 0, 0, BAR_H); steel.addColorStop(0, "#1a1c1c"); steel.addColorStop(1, "#33383a");
      ctx.beginPath(); ctx.moveTo(3, 0); ctx.lineTo(w - 3, 0); ctx.lineTo(w, 3); ctx.lineTo(w, BAR_H); ctx.lineTo(0, BAR_H); ctx.lineTo(0, 3); ctx.closePath();
      ctx.fillStyle = steel; ctx.fill();
      ctx.fillStyle = "rgba(170,178,180,0.4)"; for (let i = 1; i < 20; i++) ctx.fillRect((w * i) / 20, BAR_H - (i % 5 ? 3 : 5), 1, i % 5 ? 3 : 5);
      if (w - x0 > 2) {
        // Light first, then dust in front of it.
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        for (let i = from; i < n; i += 3) { const r = dust.rho[i]; ctx.globalAlpha = clamp(0.1 + r * 0.13, 0, 0.5); const s = 13 + Math.min(12, r * 5); ctx.drawImage(glow, i * CELL - s, BAR_H - 3 - Math.min(18, r * DEPTH) * 0.6 - s * 0.8, s * 2, s * 1.8); }
        ctx.restore();
        const top = (i: number) => BAR_H - 1 - Math.min(26, dust.rho[clamp(i, from, n - 1)] * DEPTH);
        const heap = () => { ctx.beginPath(); ctx.moveTo(x0, BAR_H - 1); for (let i = from; i < n; i++) ctx.lineTo(clamp((i + 0.5) * CELL, x0, w - 1), (top(i - 1) + 2 * top(i) + top(i + 1)) / 4); ctx.lineTo(w - 1, BAR_H - 1); ctx.closePath(); };
        heap(); const g = ctx.createLinearGradient(0, -12, 0, BAR_H); g.addColorStop(0, rgba(mix(col, [255, 255, 255], 0.5))); g.addColorStop(0.55, rgba(col)); g.addColorStop(1, rgba(mix(col, [10, 20, 14], 0.62)));
        ctx.fillStyle = g; ctx.fill();
        if (grain) { ctx.save(); ctx.clip(); const jig = amp > 0.03 ? (rng() - 0.5) * 2 * amp : 0; for (let x = Math.floor(x0 / 256) * 256; x < w; x += 256) ctx.drawImage(grain, x + jig, BAR_H - 48 + jig); ctx.restore(); }
      }
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      for (const m of motes.list) { ctx.globalAlpha = clamp(m.life * 2, 0, 1); ctx.fillStyle = rgba(mix(col, [255, 255, 255], 0.45)); ctx.fillRect(m.x, m.y, m.k * 1.5, m.k * 1.5); ctx.globalAlpha *= 0.5; ctx.drawImage(glow, m.x - 4, m.y - 4, 8, 8); }
      ctx.restore();
      // The plate itself, blurred by its own shaking.
      if (amp > 0.03) { const k = Math.max(2, Math.min(note, span / 7)); ctx.strokeStyle = rgba(col, 0.5 * amp); ctx.lineWidth = 1; for (const s of [-1, 1]) { ctx.beginPath(); for (let i = from; i < n; i += 2) ctx.lineTo(i * CELL, BAR_H + 4 + s * 3 * amp * Math.cos((k * Math.PI * (i - from)) / span)); ctx.stroke(); } }
      else { ctx.strokeStyle = "rgba(170,178,180,0.35)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(4, BAR_H + 4); ctx.lineTo(w - 4, BAR_H + 4); ctx.stroke(); }
      busy = !reduced && (amp > 0.01 || motes.list.length > 0 || shock.length > 0 || hush < 4.3 || tremble > 0);
    },
  };
};
export default factory;
