// Bookworm Studio: a gas discharge tube, with the worm as its electrode.
//
// The gas says how much is left, in the colours real tubes have: mercury green,
// helium-sodium amber, neon red. Current enters where the worm stands: each
// syllable is a surge that runs down the column. While something is going on
// the column breaks into striations, the bright bands of a real positive
// column. The far end behaves like a cathode: a bright knot, then a dark space.
// The tube strikes on in fits, and it is seen again in the wet street below.

import { clamp, noise2, smoothstep } from "@/lib/sprite/wormFx";
import { BAR_H, byHeat, DelayLine, glowSprite, Motes, pill, rgba, type BarFxFactory, type RGB } from "./barFx";

const GAS: [RGB, RGB, RGB] = [[52, 255, 176], [255, 170, 48], [255, 52, 74]];
const HOT: RGB = [255, 252, 244];
const SPEED = 230; // px a second down the tube
const STEP = 4;

/** Light from the column `d` px from the worm. */
export function column(d: number, t: number, surge: number, agitation: number, spacing = 15): number {
  const band = 0.5 + 0.5 * Math.cos(((d - t * 46) / spacing) * Math.PI * 2);
  return clamp(0.5 + surge * 0.85 + agitation * 0.95 * (band * band * band - 0.35), 0.08, 1.6);
}

/** A tube striking: on, off, on, then an overshoot that settles to 1. */
export function strike(t: number): number {
  if (t >= 1.1) return 1;
  if (t < 0.06) return 0.9;
  if (t < 0.17) return 0.05;
  if (t < 0.24) return 0.7;
  if (t < 0.42) return 0.1;
  return 1 + 0.5 * Math.exp(-(t - 0.42) * 7);
}

const factory: BarFxFactory = ({ ctx, rng, nudge, ride }) => {
  const voice = new DelayLine(4.5);
  const sparks = new Motes(40);
  const glows = GAS.map((c) => glowSprite(c));
  const hot = glowSprite(HOT);
  let struck = 0;
  let arc = 0;
  let agitation = 0;
  const waves: { x: number; dir: number; k: number }[] = [];
  let busy = true;

  return {
    event(e, k, x) {
      if (e === "pet" || e === "pop") arc = Math.max(arc, 0.35 + 0.3 * k);
      if (e === "spend" || e === "refill") { struck = Math.min(struck, 0.24); waves.push({ x, dir: 1, k: 1 }); }
      if (e === "poke" || e === "glint") waves.push({ x, dir: 1, k: 0.8 }, { x, dir: -1, k: 0.8 });
      if (waves.length > 8) waves.splice(0, waves.length - 8);
    },
    settled: () => !busy,
    frame({ dt, t, w, x0, heat, worm, reduced }) {
      const mid = BAR_H / 2, wx = worm.x ?? w;
      struck += dt; arc = Math.max(0, arc - dt);
      voice.push(worm.voice, dt);
      const want = reduced ? 0 : clamp(worm.alive * 0.35 + worm.think * 0.65 + worm.voice * 0.3, 0, 1);
      agitation += (want - agitation) * Math.min(1, dt * 4);
      for (const v of waves) v.x += v.dir * SPEED * 1.5 * dt;
      for (let i = waves.length - 1; i >= 0; i--) {
        const v = waves[i];
        if (v.dir > 0 && v.x >= wx && v.x - SPEED * 1.5 * dt < wx) { nudge(v.k); arc = Math.max(arc, 0.3); }
        if (v.x < x0 - 20 || v.x > w + 20) waves.splice(i, 1);
      }
      const on = reduced ? 1 : strike(struck);
      const gas = byHeat(GAS, heat);
      const glow = glows[Math.round(clamp(heat, 0, 2))];

      // The glass, and what is left of the gas in the dead part of it.
      pill(ctx, 0, 0, w, BAR_H);
      ctx.fillStyle = "rgba(9,7,30,0.85)"; ctx.fill();
      ctx.strokeStyle = "rgba(190,200,255,0.34)"; ctx.lineWidth = 1; ctx.stroke();
      const from = Math.min(x0, w - 6) + (x0 > 4 ? 5 : 3), to = w - 4;

      // The column, as light per slice.
      const light: number[] = [];
      for (let x = from; x <= to; x += STEP) {
        let surge = reduced ? 0 : voice.at(Math.abs(wx - x) / SPEED);
        for (const v of waves) { const d = (x - v.x) / 16; surge += v.k * Math.exp(-d * d); }
        let l = column(wx - x, t, surge, agitation) * on;
        // A starved tube flutters at its far end.
        if (!reduced && heat > 1 && agitation > 0.02) l *= 1 - (heat - 1) * 0.6 * smoothstep(1 - (x - from) / 70) * noise2(t * 13, x * 0.05);
        light.push(l);
      }
      ctx.save();
      ctx.globalCompositeOperation = "lighter";
      const body = (h: number, a: number, c: RGB, gain: number) => {
        ctx.beginPath();
        light.forEach((l, i) => ctx.lineTo(from + i * STEP, mid - h * (0.55 + l * gain)));
        for (let i = light.length - 1; i >= 0; i--) ctx.lineTo(from + i * STEP, mid + h * (0.55 + light[i] * gain));
        ctx.closePath(); ctx.fillStyle = rgba(c, a); ctx.fill();
      };
      if (light.length > 1) {
        const mean = light.reduce((a, b) => a + b, 0) / light.length;
        body(7, 0.10 * mean, gas, 0.7);
        body(4.6, 0.26 * mean, gas, 0.55);
        body(2.6, 0.75 * Math.min(1, on), gas, 0.55);
        for (let i = 0; i < light.length; i++) {
          const l = light[i], x = from + i * STEP;
          ctx.globalAlpha = clamp(l * 0.36, 0, 0.8);
          ctx.drawImage(glow, x - 9, mid - 13, 18, 26);
          if (l > 0.62) { ctx.globalAlpha = clamp((l - 0.62) * 1.1, 0, 0.9); ctx.drawImage(hot, x - 5, mid - 5, 10, 10); }
        }
        ctx.globalAlpha = 1;
        // The cathode: a knot of light at the end, and the dark space after it.
        ctx.globalAlpha = 0.9 * Math.min(1, on);
        ctx.drawImage(hot, from - 6, mid - 6, 12, 12);
        ctx.drawImage(glow, from - 14, mid - 14, 28, 28);
        // The street: the same light, stretched and broken by the wet.
        for (let i = 0; i < light.length; i += 2) {
          const x = from + i * STEP;
          const wet = noise2(x * 0.07, reduced ? 0 : t * 1.4);
          ctx.globalAlpha = clamp(light[i] * 0.34, 0, 0.55) * (0.35 + 0.65 * wet);
          ctx.drawImage(glow, x - 13, BAR_H - 3, 26, 11 + wet * 8);
        }
        ctx.globalAlpha = 1;
      }

      // Current jumping to the worm's feet.
      if (arc > 0 && worm.x !== null && !reduced) {
        for (let n = 0; n < 3; n++) {
          const foot = wx + (n - 1) * 5, root = wx + (n - 1) * 17 + (rng() - 0.5) * 8;
          ctx.beginPath(); ctx.moveTo(root, 2);
          for (let s = 1; s < 5; s++) ctx.lineTo(root + (foot - root) * (s / 5) + (rng() - 0.5) * 6, 2 - s * 2.2);
          ctx.lineTo(foot, -9);
          ctx.strokeStyle = rgba(gas, clamp(arc * 2, 0, 0.8)); ctx.lineWidth = 2.4; ctx.stroke();
          ctx.strokeStyle = rgba(HOT, clamp(arc * 3, 0, 1)); ctx.lineWidth = 0.9; ctx.stroke();
        }
        if (rng() < dt * 40) sparks.add({ x: wx, y: -4, vx: (rng() - 0.5) * 120, vy: -40 - rng() * 60, life: 0.5, k: 1, spin: 0 });
      }
      sparks.step(dt, 260);
      for (const m of sparks.list) { ctx.globalAlpha = m.life / m.max; ctx.drawImage(hot, m.x - 2.5, m.y - 2.5, 5, 5); ctx.drawImage(glow, m.x - 5, m.y - 5, 10, 10); }
      ctx.restore();

      // Glass: one highlight.
      ctx.fillStyle = "rgba(255,255,255,0.28)"; pill(ctx, 5, 1.8, w - 10, 1.1); ctx.fill();
      // Caps at both ends, where the wires go in.
      ctx.fillStyle = "rgba(96,92,140,0.95)"; pill(ctx, -1, 1.5, 4, BAR_H - 3, 1.5); ctx.fill(); pill(ctx, w - 3, 1.5, 4, BAR_H - 3, 1.5); ctx.fill();
      // Lifted by the current while it jumps.
      if (worm.x !== null) ride(reduced ? 0 : -Math.sin(Math.min(1, arc * 1.8) * Math.PI * 0.5) * 6);
      busy = !reduced && (struck < 1.2 || arc > 0 || agitation > 0.01 || waves.length > 0 || sparks.list.length > 0 || !voice.empty());
    },
  };
};
export default factory;
