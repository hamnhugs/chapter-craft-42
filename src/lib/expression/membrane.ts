import { STILL, type Body } from "./score";

/**
 * A bubble's skin: one closed line round the words, made of points on springs.
 *
 * Six dials (score.ts) bend it, words push on it, and a voice makes it tremble.
 * There are no "burst" or "cloud" pictures anywhere: a shape is a setting, so
 * every shape can turn into every other, half way is a shape too, and a word
 * that lands hard dents whatever shape it lands in.
 *
 * Pure arithmetic: no DOM, no clock. `step(dt)` moves it, `path()` writes it.
 */
export const PAD = 30;
const KEYS = Object.keys(STILL) as (keyof Body)[];
const MAX_POINTS = 420;

interface P { x: number; y: number; nx: number; ny: number; /** distance along the outline, 0..1 */ u: number; /** 0 top .. 1 bottom */ v: number }

/** Evenly spaced points round a rounded rectangle, with the way out at each. */
export function rim(w: number, h: number, radii: [number, number, number, number], spacing = 5): P[] {
  const lim = Math.min(w, h) / 2;
  const [tl, tr, br, bl] = radii.map((r) => Math.min(Math.max(1, r), lim));
  const q = Math.PI / 2;
  const segs: { len: number; at: (d: number) => [number, number, number, number] }[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number, nx: number, ny: number) => { const len = Math.hypot(x1 - x0, y1 - y0); if (len > 0.01) segs.push({ len, at: (d) => [x0 + ((x1 - x0) * d) / len, y0 + ((y1 - y0) * d) / len, nx, ny] }); };
  const arc = (cx: number, cy: number, r: number, a0: number) => segs.push({ len: r * q, at: (d) => { const a = a0 + d / r; return [cx + r * Math.cos(a), cy + r * Math.sin(a), Math.cos(a), Math.sin(a)]; } });
  line(tl, 0, w - tr, 0, 0, -1); arc(w - tr, tr, tr, -q);
  line(w, tr, w, h - br, 1, 0); arc(w - br, h - br, br, 0);
  line(w - br, h, bl, h, 0, 1); arc(bl, h - bl, bl, q);
  line(0, h - bl, 0, tl, -1, 0); arc(tl, tl, tl, Math.PI);
  const total = segs.reduce((a, s) => a + s.len, 0);
  const n = Math.max(24, Math.min(MAX_POINTS, Math.round(total / spacing)));
  const out: P[] = [];
  let si = 0, base = 0;
  for (let i = 0; i < n; i++) {
    const d = (total * i) / n;
    while (si < segs.length - 1 && d > base + segs[si].len) base += segs[si++].len;
    const [x, y, nx, ny] = segs[si].at(d - base);
    out.push({ x, y, nx, ny, u: i / n, v: h ? y / h : 0 });
  }
  return out;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

export class Membrane {
  private pts: P[] = [];
  private d = new Float32Array(0);
  private vel = new Float32Array(0);
  private w = 0;
  private h = 0;
  private radii: [number, number, number, number] = [24, 24, 24, 4];
  /** Where the dials are, and where they are going. */
  now: Body = { ...STILL };
  goal: Body = { ...STILL };
  private dv: Body = { ...STILL };
  /** Seconds of living motion left. Waves and shivers fade out with it, and the
   *  shape stays: a bubble is not allowed to fidget for ever. */
  private life = 0;
  private t = 0;
  private hum = 0;
  /** Free space left and right of the bubble. On a phone a burst has a few
   *  pixels to burst into, so it is drawn smaller there, not cut off. */
  room: [number, number] = [PAD, PAD];

  size(w: number, h: number, radii: [number, number, number, number]): void {
    if (Math.abs(w - this.w) < 0.5 && Math.abs(h - this.h) < 0.5 && radii.every((r, i) => r === this.radii[i]) && this.pts.length) return;
    const old = this.d, oldV = this.vel;
    this.w = w; this.h = h; this.radii = radii;
    this.pts = rim(w, h, radii);
    const n = this.pts.length;
    this.d = new Float32Array(n); this.vel = new Float32Array(n);
    // A streaming reply grows line by line; the dents move with it.
    for (let i = 0; i < n && old.length; i++) { const j = Math.min(old.length - 1, Math.round((i / n) * old.length)); this.d[i] = old[j]; this.vel[i] = oldV[j]; }
  }

  aim(b: Body, seconds = 3.4): void { this.goal = { ...b }; this.life = Math.max(this.life, seconds); }
  /** Skip the moving there: history, and people who asked for no motion. */
  settleAt(b: Body): void { this.goal = { ...b }; this.now = { ...b }; this.dv = { ...STILL }; this.life = 0; this.d.fill(0); this.vel.fill(0); }

  /** Something landed at (x, y) inside the bubble: the nearest skin is thrown out. */
  kick(x: number, y: number, force: number): void {
    const reach = 70 + Math.abs(force) * 5;
    for (let i = 0; i < this.pts.length; i++) {
      const p = this.pts[i], far = Math.hypot(p.x - x, (p.y - y) * 1.15);
      if (far < reach) this.vel[i] += force * 14 * (1 - far / reach) ** 2;
    }
  }
  /** Loudness of the voice reading this bubble, 0..1. */
  voice(level: number): void { this.hum = Math.max(0, Math.min(1, level)); }

  step(dtIn: number): void {
    let left = Math.min(0.05, dtIn);
    this.life = Math.max(0, this.life - left);
    while (left > 1e-4) {
      const dt = Math.min(0.006, left);
      left -= dt; this.t += dt;
      for (const k of KEYS) {
        // Springy enough to overshoot once: a shape arrives with a bounce.
        this.dv[k] += ((this.goal[k] - this.now[k]) * 120 - this.dv[k] * 13) * dt;
        this.now[k] += this.dv[k] * dt;
      }
      const n = this.pts.length, d = this.d, v = this.vel;
      for (let i = 0; i < n; i++) {
        const a = d[(i - 1 + n) % n], b = d[(i + 1) % n];
        v[i] += ((a + b - 2 * d[i]) * 1700 - d[i] * 190 - v[i] * 9) * dt;
      }
      for (let i = 0; i < n; i++) d[i] = Math.max(-9, Math.min(PAD - 8, d[i] + v[i] * dt));
    }
  }

  settled(): boolean {
    if (this.life > 0 || this.hum > 0.01) return false;
    for (const k of KEYS) if (Math.abs(this.goal[k] - this.now[k]) > 0.004 || Math.abs(this.dv[k]) > 0.01) return false;
    for (let i = 0; i < this.d.length; i++) if (Math.abs(this.d[i]) > 0.08 || Math.abs(this.vel[i]) > 1.5) return false;
    return true;
  }
  /** Is it just a bubble? Then the theme's own box can draw it. */
  plain(): boolean { return this.settled() && KEYS.every((k) => Math.abs(this.goal[k]) < 0.02); }

  /** The outline, in a box that starts PAD above and left of the bubble. */
  points(): { x: number; y: number }[] {
    const { now: b, t, h } = this, n = this.pts.length;
    const alive = Math.min(1, this.life / 1.2);
    const per = 2 * (this.w + h);
    // Big bubbles get proportionally more points and lobes, never a sea of them.
    const teeth = Math.max(11, Math.min(40, Math.round(per / 42))), lobes = Math.max(8, Math.min(26, Math.round(per / 62)));
    const out = new Array(n);
    for (let i = 0; i < n; i++) {
      const p = this.pts[i], a = p.u * Math.PI * 2;
      let o = this.d[i];
      if (b.spikes > 0.004) {
        const f = p.u * teeth, k = Math.floor(f), tri = 1 - Math.abs((f - k) * 2 - 1);
        const size = 0.45 + 0.55 * Math.sin((k % teeth) * 12.9898) ** 2;
        o += b.spikes * (tri ** 1.6 * 32 * size - 4);
      }
      if (b.puff > 0.004) o += b.puff * (Math.abs(Math.sin(p.u * lobes * Math.PI)) * 13 - 3) * (1 + 0.1 * alive * Math.sin(t * 1.7 + a * 3));
      if (b.wave > 0.004) o += b.wave * Math.sin(a * Math.max(4, Math.round(lobes * 0.7)) - t * 3.2 * alive) * 5;
      if (b.shiver > 0.004) o += b.shiver * (0.35 + 0.65 * alive) * Math.sin(i * 2.4 + (alive > 0 ? Math.floor(t * 26) * 1.9 : 0)) * 1.9;
      o += b.swell * 5 * (b.swell < 0 ? 0.7 : 1);
      if (this.hum > 0.01) o += this.hum * Math.sin(a * 9 - t * 16) * 3.4;
      if (o > 0) o *= 1 - Math.abs(p.nx) * (1 - Math.min(1, this.room[p.nx < 0 ? 0 : 1] / 24));
      let x = p.x + p.nx * o, y = p.y + p.ny * o;
      if (b.droop > 0.004) {
        // Weight runs to the bottom: shoulders in, belly down.
        const belly = Math.max(0, p.ny) * (0.5 + 0.5 * Math.sin(p.x / 34 + 0.8));
        y += b.droop * (belly * 17 + (p.ny < 0 ? 2.5 : 0));
        x += b.droop * p.nx * (p.v - 0.35) * 7;
      }
      out[i] = { x: Math.max(-PAD + 1, Math.min(this.w + PAD - 1, x)) + PAD, y: Math.max(-PAD + 1, Math.min(h + PAD - 1, y)) + PAD };
    }
    return out;
  }

  path(): string {
    const q = this.points(), n = q.length;
    if (!n) return "";
    let s = `M${r1((q[n - 1].x + q[0].x) / 2)} ${r1((q[n - 1].y + q[0].y) / 2)}`;
    // A scream has corners. Anything gentler is rounded from point to point.
    if (this.now.spikes > 0.1) return "M" + q.map((p) => `${r1(p.x)} ${r1(p.y)}`).join("L") + "Z";
    for (let i = 0; i < n; i++) { const a = q[i], b = q[(i + 1) % n]; s += `Q${r1(a.x)} ${r1(a.y)} ${r1((a.x + b.x) / 2)} ${r1((a.y + b.y) / 2)}`; }
    return s + "Z";
  }
}
