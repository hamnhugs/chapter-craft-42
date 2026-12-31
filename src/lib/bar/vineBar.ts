// Scriptorium: a gilded rule with a vine growing along what is left of it.
//
// The border of an illuminated page, alive. The rule is gold leaf, in small
// squares laid by hand, and flashes as the worm leans, because leaf throws
// light one way at a time. A vine is drawn along it, always the same one for
// the same width: a stem that crosses the rule, a leaf at each bend, a tendril,
// a flower now and then. Room lost, the leaves nearest the end turn and fall.
// The worm's voice is a breeze that starts at its feet and runs down the vine.
// The greens are verdigris, then ochre, then vermilion, as in the pigment box.

import { clamp, seeded, smoothstep } from "@/lib/sprite/wormFx";
import { BAR_H, byHeat, DelayLine, mix, Motes, rgba, type BarFxFactory, type RGB } from "./barFx";

const LEAF: [RGB, RGB, RGB] = [[58, 150, 96], [208, 142, 34], [206, 62, 38]];
const VEIN: [RGB, RGB, RGB] = [[166, 222, 150], [255, 218, 130], [255, 170, 130]];
const STEM: [RGB, RGB, RGB] = [[44, 104, 66], [130, 92, 34], [122, 44, 32]];
const LAPIS: RGB = [58, 96, 206], ROSE: RGB = [222, 74, 92], GOLD: RGB = [232, 184, 78];
const SPEED = 170;

export interface Sprig { x: number; side: 1 | -1; size: number; kind: "leaf" | "flower" | "tendril"; tilt: number }
/** Laid out from the worm's end, so losing room never moves what remains. */
export function sprigs(w: number, seed = 7): Sprig[] {
  const r = seeded(seed), out: Sprig[] = [];
  let side: 1 | -1 = 1;
  for (let d = 9, i = 0; d < w - 5; d += 10 + r() * 4, i++) {
    const kind = i % 7 === 4 ? "flower" : i % 5 === 2 ? "tendril" : "leaf";
    out.push({ x: w - d, side, size: 6.4 + r() * 2.8, kind, tilt: (r() - 0.5) * 0.5 });
    side = side === 1 ? -1 : 1;
  }
  return out;
}
export const stemY = (d: number) => BAR_H / 2 + Math.sin((d * Math.PI) / 24) * 4.6;

/** A lobed leaf pointing along +x, `L` long. */
function leafPath(ctx: CanvasRenderingContext2D, L: number) {
  ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(L * 0.2, -L * 0.62, L * 0.62, -L * 0.56, L * 0.66, -L * 0.2); ctx.quadraticCurveTo(L * 0.9, -L * 0.3, L * 1.12, 0); ctx.quadraticCurveTo(L * 0.9, L * 0.3, L * 0.66, L * 0.2); ctx.bezierCurveTo(L * 0.62, L * 0.56, L * 0.2, L * 0.62, 0, 0);
}

const factory: BarFxFactory = ({ ctx, rng, nudge, ride }) => {
  let plan: Sprig[] = [], grown: number[] = [], width = 0, leaf: number[] = [];
  const voice = new DelayLine(5), falling = new Motes(40);
  const gusts: { x: number; dir: number; k: number }[] = [];
  let bloom = 0, bloomTo = 0, tilt = 0, busy = true, was = 0;
  return {
    event(e, k, x) {
      if (e === "poke") gusts.push({ x, dir: 1, k }, { x, dir: -1, k });
      if (e === "pop" || e === "pet") { gusts.push({ x, dir: -1, k: 1.2 * k }); bloomTo = 1; for (let i = 0; i < 7 * k; i++) falling.add({ x: x + (rng() - 0.5) * 26, y: -6, vx: (rng() - 0.6) * 60, vy: -30 - rng() * 45, life: 2.2, k: -1, spin: rng() * 6 }); }
      if (e === "spend" || e === "refill") gusts.push({ x, dir: 1, k: 1 });
      if (e === "glint" || e === "topic") bloomTo = 1;
      if (gusts.length > 8) gusts.splice(0, gusts.length - 8);
    },
    settled: () => !busy,
    frame({ dt, t, w, x0, heat, worm, reduced }) {
      const wx = worm.x ?? w;
      if (width !== w) { width = w; plan = sprigs(w); grown = plan.map(() => (reduced ? 1 : 0)); const r = seeded(3); leaf = Array.from({ length: Math.ceil(w / 11) + 1 }, () => r()); }
      voice.push(worm.voice, dt);
      for (let i = gusts.length - 1; i >= 0; i--) { const g = gusts[i], a = g.x; g.x += g.dir * SPEED * 1.6 * dt; g.k *= Math.exp(-dt * 0.35); if (g.dir > 0 && a < wx && g.x >= wx) nudge(g.k * 0.8); if (g.x < x0 - 30 || g.x > w + 30) gusts.splice(i, 1); }
      if (worm.think > 0.3) bloomTo = 1;
      if (worm.alive < 0.02) bloomTo = 0;
      bloom += (bloomTo - bloom) * Math.min(1, dt * 2.4);
      tilt += (worm.lean + (worm.breath - 0.5) * 0.5 * worm.alive - tilt) * Math.min(1, dt * 8);
      const wind = (x: number) => { if (reduced) return 0; const v = voice.at(Math.abs(wx - x) / SPEED); let g = v * 1.1 + worm.alive * 0.07; for (const q of gusts) { const d = (x - q.x) / 24; g += q.k * Math.exp(-d * d); } return g * Math.sin(t * 9 + x * 0.13); };

      // Spent: the ruled line and its prickings, waiting for a scribe.
      ctx.strokeStyle = "rgba(150,108,60,0.7)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(1, 3.5); ctx.lineTo(x0, 3.5); ctx.moveTo(1, BAR_H - 3.5); ctx.lineTo(x0, BAR_H - 3.5); ctx.stroke();
      ctx.fillStyle = "rgba(150,108,60,0.85)"; for (let x = w - Math.floor(w / 24) * 24; x < x0 - 2; x += 24) { ctx.beginPath(); ctx.arc(x, BAR_H / 2, 0.9, 0, 7); ctx.fill(); }

      if (w - x0 > 2) {
        // Gold, a square of leaf at a time.
        for (let i = Math.floor(x0 / 11); i * 11 < w; i++) {
          const a = Math.max(x0, i * 11), b = Math.min(w, (i + 1) * 11); if (b <= a) continue;
          const facing = Math.cos((leaf[i] - 0.5) * 2.6 + tilt * 2.4 + i * 0.35), flash = Math.max(0, facing) ** 7;
          ctx.fillStyle = rgba(mix(mix([146, 98, 28], GOLD, 0.45 + 0.4 * facing), [255, 248, 214], flash * 0.85));
          ctx.fillRect(a, 2.5, b - a + 0.3, BAR_H - 5);
        }
        ctx.strokeStyle = "rgba(74,40,14,0.9)"; ctx.lineWidth = 0.9; ctx.strokeRect(x0 + 0.4, 2.5, w - x0 - 0.8, BAR_H - 5);
        const stem = byHeat(STEM, heat), green = byHeat(LEAF, heat), vein = byHeat(VEIN, heat);
        for (const [c, lw] of [[[24, 18, 12], 2.9], [stem, 1.8]] as [RGB, number][]) { ctx.strokeStyle = rgba(c); ctx.lineWidth = lw; ctx.lineCap = "round"; ctx.beginPath(); for (let x = w - 2; x > x0 + 1; x -= 3) ctx.lineTo(x, stemY(w - x) + wind(x) * 0.7); ctx.stroke(); }
        plan.forEach((s, i) => {
          const alive = s.x > x0 + 4, g0 = grown[i];
          const target = alive ? 1 : 0;
          grown[i] = reduced ? target : clamp(g0 + Math.sign(target - g0) * dt * (alive ? 1.7 : 2.6) * (alive && i && grown[i - 1] < 0.35 ? 0 : 1), 0, 1);
          if (!reduced && !alive && g0 > 0.9 && grown[i] <= 0.9 && s.kind !== "tendril") falling.add({ x: s.x, y: stemY(w - s.x), vx: -10 - rng() * 20, vy: -18, life: 2.4, k: s.size, spin: rng() * 6 });
          const g = smoothstep(grown[i]); if (g < 0.02) return;
          const y = stemY(w - s.x), blow = wind(s.x), dir = -s.side;
          ctx.save(); ctx.translate(s.x, y); ctx.rotate(dir * (0.62 + s.tilt * 0.6) * -1 + Math.PI + blow * 0.75);
          const L = s.size * 1.35 * g;
          if (s.kind === "leaf") {
            // A lobed leaf, inked, with its light side to the worm.
            leafPath(ctx, L);
            ctx.fillStyle = rgba(mix(green, vein, clamp(0.08 + Math.abs(blow) * 0.5, 0, 0.6))); ctx.fill(); ctx.strokeStyle = "rgba(24,18,12,0.9)"; ctx.lineWidth = 0.8; ctx.stroke();
            ctx.strokeStyle = rgba(vein, 0.9); ctx.lineWidth = 0.7; ctx.beginPath(); ctx.moveTo(L * 0.1, 0); ctx.lineTo(L * 0.92, 0); ctx.stroke();
          } else if (s.kind === "tendril") {
            ctx.strokeStyle = rgba(stem); ctx.lineWidth = 1.1; ctx.beginPath();
            for (let a = 0; a < 11 * g; a += 0.35) { const r = L * 0.95 * (1 - a / 13); ctx.lineTo(L * 0.75 - Math.cos(a * 0.75) * r * 0.75, Math.sin(a * 0.75) * r * 0.6); } ctx.stroke();
          } else {
            const open = 0.55 + 0.45 * bloom, c = i % 2 ? ROSE : LAPIS; ctx.translate(L * 0.72, 0);
            for (let p = 0; p < 5; p++) { ctx.save(); ctx.rotate((p * Math.PI * 2) / 5 + blow * 0.4); ctx.beginPath(); ctx.ellipse(L * 0.36 * open, 0, L * 0.36, L * 0.25 * open, 0, 0, 7); ctx.fillStyle = rgba(mix(c, [255, 255, 255], 0.12 + 0.2 * bloom)); ctx.fill(); ctx.strokeStyle = "rgba(24,18,12,0.85)"; ctx.lineWidth = 0.7; ctx.stroke(); ctx.restore(); }
            ctx.beginPath(); ctx.arc(0, 0, L * 0.19, 0, 7); ctx.fillStyle = rgba(mix(GOLD, [255, 255, 255], bloom * 0.5)); ctx.fill(); ctx.stroke();
          }
          ctx.restore();
        });
      }
      if (worm.x !== null) ride(reduced ? 0 : wind(wx) * 1.6);
      // Leaves and petals come down the way they do: rocking.
      falling.step(dt, 38, 0.9);
      const lost = byHeat(LEAF, Math.min(2, heat + 1));
      for (const m of falling.list) { const petal = m.k < 0, L = petal ? 3 : m.k * 1.2; ctx.save(); ctx.translate(m.x + Math.sin(m.life * 5 + m.spin) * 5, m.y); ctx.rotate(m.spin + Math.sin(m.life * 5) * 1.1); ctx.globalAlpha = clamp(m.life * 1.5, 0, 1) * clamp((BAR_H + 9 - m.y) / 6, 0, 1); if (petal) { ctx.beginPath(); ctx.ellipse(0, 0, L, L * 0.5, 0, 0, 7); } else { ctx.scale(1, 0.55 + 0.45 * Math.sin(m.life * 4 + m.spin)); leafPath(ctx, L); }
        ctx.fillStyle = petal ? rgba(m.spin > 3 ? ROSE : LAPIS) : rgba(lost); ctx.fill(); ctx.strokeStyle = "rgba(24,18,12,0.7)"; ctx.lineWidth = 0.6; ctx.stroke(); ctx.restore(); }
      const growing = plan.some((s, i) => grown[i] !== (s.x > x0 + 4 ? 1 : 0));
      const drift = Math.abs(tilt - was); was = tilt;
      busy = !reduced && (growing || falling.list.length > 0 || gusts.length > 0 || !voice.empty() || Math.abs(bloomTo - bloom) > 0.01 || drift > 0.0005);
    },
  };
};
export default factory;
