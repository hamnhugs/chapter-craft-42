// Aurora: a channel of meltwater, lit from beneath, freezing from the far end.
//
// The water is a real height field (Müller, "Fast water simulation", GDC 2008):
// columns joined to their neighbours, height only ever moving between them, so
// none is made or lost. The worm stands in it. Its weight pushes the surface
// down, a hop throws drops that fall back and ring, its voice is a ripple.
// Light gathers under the troughs and crests as it does on a pool floor
// (brightness follows the curvature), and the surface sheds aurora where it is
// moving: oxygen green, then dawn amber, then the red that burns highest.
// What has been used is ice, in six-fold ferns.

import { clamp } from "@/lib/sprite/wormFx";
import { BAR_H, byHeat, glowSprite, mix, Motes, PAD, pill, rgba, type BarFxFactory, type RGB } from "./barFx";

const LIGHT: [RGB, RGB, RGB] = [[64, 246, 178], [255, 190, 92], [255, 74, 92]];
const DEEP: [RGB, RGB, RGB] = [[8, 92, 122], [122, 66, 40], [104, 16, 58]];
const TIPS: [RGB, RGB, RGB] = [[150, 110, 255], [255, 110, 150], [170, 60, 220]];
export const CELL = 4;

/** Height above rest (px, up is positive) and its speed, per column. */
export class Water {
  h: Float32Array; v: Float32Array; private from = 0;
  constructor(readonly n: number) { this.h = new Float32Array(n); this.v = new Float32Array(n); }
  /** Wave speed is fixed and the step is split so c·dt/dx stays under 1. */
  step(dt: number, from: number, c = 115, damp = 1.5) {
    const { h, v, n } = this, lo = clamp(from, 0, n - 1);
    if (lo !== this.from) {
      // The ice has moved: what water there is levels out in the room it has.
      this.from = lo; for (let i = 0; i < lo; i++) h[i] = v[i] = 0;
      const mean = this.volume() / (n - lo); for (let i = lo; i < n; i++) h[i] -= mean;
    }
    const steps = Math.max(1, Math.ceil((c * dt) / (CELL * 0.6))), s = dt / steps, k = (c / CELL) ** 2;
    for (let q = 0; q < steps; q++) {
      for (let i = lo; i < n; i++) {
        const l = i > lo ? h[i - 1] : h[i], r = i < n - 1 ? h[i + 1] : h[i];
        v[i] = (v[i] + (l + r - 2 * h[i]) * k * s) * Math.exp(-damp * s);
      }
      for (let i = lo; i < n; i++) h[i] = clamp(h[i] + v[i] * s, -9, 14);
    }
  }
  /** Push at `x` without adding water: what goes down there comes up beside. */
  push(x: number, amount: number, width = 9) {
    let sum = 0; const g: number[] = [];
    const a = Math.max(this.from, Math.floor((x - width * 4) / CELL)), b = Math.min(this.n - 1, Math.ceil((x + width * 4) / CELL));
    for (let i = a; i <= b; i++) { const d = ((i + 0.5) * CELL - x) / width; const e = (1 - d * d) * Math.exp((-d * d) / 2); g.push(e); sum += e; }
    if (g.length < 3) return;
    for (let i = a; i <= b; i++) this.v[i] += amount * (g[i - a] - sum / g.length);
  }
  energy() { let e = 0; for (let i = 0; i < this.n; i++) e = Math.max(e, Math.abs(this.h[i]), Math.abs(this.v[i]) * 0.05); return e; }
  volume() { return this.h.reduce((a, b) => a + b, 0); }
}

/** Ice ferns, as line segments: spines along the channel with 60° side arms. */
export function ferns(w: number, rng: () => number): [number, number, number, number, number][] {
  const out: [number, number, number, number, number][] = [];
  for (let x = 0; x < w; x += 9 + rng() * 9) {
    const y = 2 + rng() * 8, len = 14 + rng() * 16, tilt = (rng() - 0.5) * 0.3;
    out.push([x, y, x + len, y + tilt * len, 0.9]);
    for (let d = 3; d < len - 1; d += 3) for (const s of [-1, 1]) {
      const arm = (1 - d / len) * 7 + 1.5, a = tilt + s * (Math.PI / 3), px = x + d, py = y + tilt * d;
      out.push([px, py, px + Math.cos(a) * arm, py + Math.sin(a) * arm, 0.55]);
    }
  }
  return out;
}

const factory: BarFxFactory = ({ ctx, rng, nudge, ride }) => {
  let water = new Water(1);
  let ice: ReturnType<typeof ferns> = [];
  let iceSheet: HTMLCanvasElement | null = null;
  const drops = new Motes(36);
  const spark = glowSprite([225, 245, 255]);
  const rays = LIGHT.map((c, i) => {
    const el = document.createElement("canvas"); el.width = 16; el.height = 64;
    const g = el.getContext("2d");
    if (g) { const gr = g.createLinearGradient(0, 64, 0, 0); gr.addColorStop(0, rgba(c, 0.95)); gr.addColorStop(0.4, rgba(mix(c, TIPS[i], 0.45), 0.4)); gr.addColorStop(1, rgba(TIPS[i], 0)); g.fillStyle = gr; g.fillRect(0, 0, 16, 64);
      const soft = g.createLinearGradient(0, 0, 16, 0); soft.addColorStop(0, "transparent"); soft.addColorStop(0.5, "#000"); soft.addColorStop(1, "transparent");
      g.globalCompositeOperation = "destination-in"; g.fillStyle = soft; g.fillRect(0, 0, 16, 64); }
    return el;
  });
  const curtain: number[] = [];
  let lastLoad = 1, crack = 0, phase = 0, busy = true, told = 0;
  const pokes: { x: number; age: number; k: number }[] = [];

  return {
    event(e, k, x) {
      if (e === "poke") { water.push(x, -95 * k, 7); pokes.push({ x, age: 0, k: 0.7 }); }
      if (e === "pop" || e === "pet") pokes.push({ x: -1, age: 0, k });
      if (e === "clause" || e === "nod") water.push(x, -26 * k, 8);
      if (e === "spend") { crack = 1; water.push(x + 10, 80, 10); pokes.push({ x, age: 0, k: 0.8 }); }
      if (e === "refill") { water.push(x + 10, -120, 14); pokes.push({ x, age: 0, k: 1 }); }
    },
    settled: () => !busy,
    frame({ dt, t, w, x0, heat, worm, reduced }) {
      const n = Math.max(2, Math.ceil(w / CELL));
      if (water.n !== n) {
        water = new Water(n); ice = ferns(w, rng); curtain.length = 0;
        iceSheet = document.createElement("canvas"); iceSheet.width = Math.ceil(w * 2); iceSheet.height = BAR_H * 2;
        const g = iceSheet.getContext("2d");
        if (g) {
          g.scale(2, 2); g.lineCap = "round";
          for (const [a, b, c, d, s] of ice) { g.strokeStyle = `rgba(214,240,255,${s * 0.7})`; g.lineWidth = s; g.beginPath(); g.moveTo(a, b); g.lineTo(c, d); g.stroke(); }
        }
      }
      const wx = worm.x;
      if (!reduced) {
        if (wx !== null) {
          const jump = worm.load - lastLoad; lastLoad = worm.load;
          if (Math.abs(jump) > 0.004) water.push(wx, -jump * 85, 9);
          phase += dt * (24 + worm.voice * 22);
          if (worm.voice > 0.02) water.push(wx, Math.sin(phase) * worm.voice * 620 * dt, 6);
          if (worm.alive > 0.02) water.push(wx - 14, Math.sin(t * 2.6) * worm.alive * 26 * dt, 14);
        }
        for (const p of pokes) {
          if (p.x < 0 && wx !== null) {
            for (let i = 0; i < 5 + p.k * 6; i++) drops.add({ x: wx + (rng() - 0.5) * 18, y: 0, vx: (rng() - 0.65) * 90, vy: -60 - rng() * 95 * p.k, life: 1.4, k: 0.8 + rng() * 1.1, spin: 0 });
            water.push(wx, -90 * p.k, 8); p.age = 99;
          }
          p.age += dt;
          // Told when the ring gets there, not when it was made.
          if (p.age < 90 && wx !== null && p.age * 115 >= Math.abs(wx - p.x) - 6) { if (t - told > 0.6) { nudge(p.k); told = t; } p.age = 99; }
        }
        for (let i = pokes.length - 1; i >= 0; i--) if (pokes[i].age > 8) pokes.splice(i, 1);
        drops.step(dt, 420, 0, (m) => { if (m.vy > 0 && m.y > 2 && m.x > x0) { water.push(m.x, -16 * m.k, 5); return true; } return m.y > BAR_H; });
        water.step(dt, Math.floor(x0 / CELL));
        crack = Math.max(0, crack - dt * 0.8);
      }
      const light = byHeat(LIGHT, heat), deep = byHeat(DEEP, heat);
      const top = (i: number) => 3.2 - water.h[clamp(i, 0, n - 1)];
      const i0 = clamp(Math.floor(x0 / CELL), 0, n - 1);

      // The channel, and the ice in the spent part of it.
      pill(ctx, 0, 0, w, BAR_H, 5);
      ctx.fillStyle = "rgba(10,24,40,0.9)"; ctx.fill();
      ctx.save(); ctx.clip();
      if (x0 > 1 && iceSheet) {
        ctx.save(); ctx.beginPath();
        // The ice front is a jagged one, and it creeps rather than jumps.
        ctx.moveTo(0, 0); for (let y = 0; y <= BAR_H; y += 3) ctx.lineTo(x0 + 2 + ((y / 3) % 2 ? 4 : 0), y); ctx.lineTo(0, BAR_H); ctx.clip();
        const g = ctx.createLinearGradient(0, 0, 0, BAR_H);
        g.addColorStop(0, "rgba(196,226,246,0.42)"); g.addColorStop(1, "rgba(92,138,176,0.24)");
        ctx.fillStyle = g; ctx.fillRect(0, 0, x0 + 8, BAR_H);
        ctx.drawImage(iceSheet, 0, 0, iceSheet.width / 2, BAR_H);
        if (crack > 0) {
          ctx.strokeStyle = `rgba(255,255,255,${crack})`; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(x0, 5);
          for (let d = 0, k = 0; d < 90 * (1.4 - crack); d += 9, k++) ctx.lineTo(x0 - d, 5 + ((k * 37) % 7) - 3);
          ctx.stroke();
        }
        ctx.restore();
      }
      ctx.restore();

      // Water, drawn past the channel's rim where a wave stands above it.
      const surface = () => { ctx.beginPath(); ctx.moveTo(x0, top(i0)); for (let i = i0; i < n; i++) ctx.lineTo(Math.min(w - 1, (i + 0.5) * CELL), top(i)); ctx.lineTo(w - 1, top(n - 1)); };
      if (w - x0 > 2) {
        surface(); ctx.lineTo(w - 1, BAR_H - 4); ctx.quadraticCurveTo(w - 1, BAR_H - 1, w - 5, BAR_H - 1); ctx.lineTo(x0 + (x0 < 2 ? 5 : 0), BAR_H - 1); ctx.closePath();
        const g = ctx.createLinearGradient(0, -4, 0, BAR_H);
        g.addColorStop(0, rgba(light, 0.95)); g.addColorStop(0.45, rgba(mix(light, deep, 0.55), 0.95)); g.addColorStop(1, rgba(deep, 0.95));
        ctx.fillStyle = g; ctx.fill();
        ctx.save(); ctx.globalCompositeOperation = "lighter";
        const ray = rays[Math.round(clamp(heat, 0, 2))];
        ctx.beginPath(); ctx.rect(x0, -PAD.top, w - x0 - 1, PAD.top + BAR_H - 1); ctx.clip();
        for (let i = i0; i < n; i++) {
          const bend = -(top(i - 1) + top(i + 1) - 2 * top(i));
          const x = i * CELL, still = 0.09 + 0.07 * Math.sin(i * 0.9) * Math.sin(i * 0.37 + 1);
          const a = clamp(still + bend * 0.5, 0, 0.75);
          ctx.globalAlpha = a * 0.8; ctx.drawImage(spark, x - CELL * 1.2, 4.5 - water.h[i] * 0.3, CELL * 3.4, 8); ctx.globalAlpha = 1;
          // Curtains: what the moving surface gives off, rising and dying slowly.
          const near = wx === null ? 0 : Math.exp(-(((x - wx) / 90) ** 2));
          const give = reduced ? 0 : Math.abs(water.v[i]) * 0.018 + near * (worm.voice * 0.5 + worm.think * 0.35 * (0.6 + 0.4 * Math.sin(x * 0.12 - t * 3)));
          const c = (curtain[i] ?? 0) + (clamp(give, 0, 1) - (curtain[i] ?? 0)) * Math.min(1, dt * (give > (curtain[i] ?? 0) ? 9 : 1.6));
          curtain[i] = c;
          const fold = 0.55 + 0.45 * Math.sin(x * 0.21 + Math.sin(x * 0.043 + t * 0.7) * 3);
          if (c > 0.02) { ctx.globalAlpha = clamp(c * 0.85 * fold, 0, 0.8); const tall = 8 + c * 24 * (0.5 + 0.5 * fold); ctx.drawImage(ray, x - CELL, top(i) - tall, CELL * 3, tall + 1); ctx.globalAlpha = 1; }
        }
        ctx.restore();
        surface(); ctx.strokeStyle = "rgba(240,255,252,0.85)"; ctx.lineWidth = 1.1; ctx.stroke();
      }
      for (const m of drops.list) { const r = m.k; ctx.fillStyle = rgba(mix(light, [255, 255, 255], 0.5), 0.95); ctx.beginPath(); ctx.ellipse(m.x, m.y, r * 0.8, r * (1 + Math.abs(m.vy) * 0.004), 0, 0, 7); ctx.fill(); ctx.globalAlpha = 0.4; ctx.drawImage(spark, m.x - 4, m.y - 4, 8, 8); ctx.globalAlpha = 1; }
      pill(ctx, 0.5, 0.5, w - 1, BAR_H - 1, 5); ctx.strokeStyle = "rgba(190,226,240,0.4)"; ctx.lineWidth = 1; ctx.stroke();
      if (wx !== null) { const i = Math.round(wx / CELL); ride(reduced || i < i0 ? 0 : -(water.h[clamp(i - 1, i0, n - 1)] + water.h[clamp(i, i0, n - 1)] + water.h[clamp(i + 1, i0, n - 1)]) * 0.3); }
      const lit = curtain.some((c) => c > 0.02);
      busy = !reduced && (water.energy() > 0.06 || drops.list.length > 0 || crack > 0 || lit || pokes.length > 0);
    },
  };
};
export default factory;
