import type { Mood, WormSignals } from "@/lib/sprite/wormAnimator";
import type { WormParams, WormPose } from "@/lib/sprite/wormGeometry";
import { clamp } from "@/lib/sprite/wormFx";
import type { Fullness } from "@/lib/contextMeter";

/**
 * LIVING BARS — the context bar under the worm, one per theme.
 *
 * A theme's room has one law of physics (docs/theme-rooms) and so does its worm
 * (docs/worm-effects). The bar is the ground the worm stands on, so it gets the
 * same law, and the two are coupled: the worm's weight, voice, breath and hops
 * act on the bar every frame, and what happens in the bar reaches the worm.
 *
 * What is left is drawn from the RIGHT, so the worm stands on what is left and
 * the empty part comes toward it from the far end. In the last tenth or so the
 * ground it stands on is gone.
 *
 * Coordinates are CSS pixels with (0,0) at the bar's top left; the bar is
 * `w` by BAR_H and the canvas reaches PAD past it. The rules are the worm's:
 * it stops (`settled`), reduced motion means still, never a tap, nothing on
 * :root, no per-frame blur, and the simulation is separate from the drawing.
 */
export const BAR_H = 12;
export const PAD = { x: 12, top: 34, bottom: 10 } as const;

export type BarEvent = "spend" | "refill" | "poke" | "pet" | "pop" | "nod" | "clause" | "topic" | "glint";

export interface WormLoad {
  /** Where it stands on the bar; null when there is no worm on screen. */
  x: number | null;
  /** 1 standing still, more as it lands, less as it leaps. */
  load: number;
  /** -1..1, which way its head leans. */
  lean: number;
  voice: number;
  think: number;
  breath: number;
  alive: number;
  mood: Mood;
}

export interface BarFrame {
  dt: number;
  t: number;
  w: number;
  /** Shown room, 0..1, already eased; the fill runs from `x0` to `w`. */
  left: number;
  x0: number;
  /** 0 roomy, 1 filling, 2 nearly full, eased between. */
  heat: number;
  worm: WormLoad;
  reduced: boolean;
}

export interface BarHost {
  ctx: CanvasRenderingContext2D;
  rng(): number;
  /** Something in the bar reached the worm's feet. */
  nudge(strength: number): void;
  /** Carry the worm: how far the ground under it is from level, px, down is
   *  positive. It rides the wave, sinks in the gum, hangs from the strings. */
  ride(y: number): void;
}

export interface BarFx {
  frame(f: BarFrame): void;
  event?(e: BarEvent, strength: number, x: number): void;
  settled(): boolean;
}
export type BarFxFactory = (host: BarHost) => BarFx;

export const HEAT: Record<Fullness, number> = { roomy: 0, filling: 1, "nearly-full": 2 };

// ── The worm's side ─────────────────────────────────────────────────────────

/** Carries the worm's live state to the bar without a React render. */
export class WormBridge {
  readonly worm: WormLoad = { x: null, load: 1, lean: 0, voice: 0, think: 0, breath: 0, alive: 0, mood: "idle" };
  private wakers = new Set<(e?: BarEvent, strength?: number) => void>();
  /** Given to BookWorm; called inside its frame. */
  frame = (p: WormParams, pose: WormPose, sig: WormSignals, mood: Mood) => {
    const w = this.worm;
    w.load = clamp(1 + (1 - p.stretch) * 7, 0, 3);
    w.lean = clamp((pose.head.p.x - 57) / 30, -1, 1);
    w.voice = sig.voice; w.think = sig.think; w.breath = sig.breath; w.alive = sig.alive; w.mood = mood;
    this.wakers.forEach((l) => l());
  };
  beat = (e: BarEvent, strength = 1) => this.wakers.forEach((l) => l(e, strength));
  listen(l: (e?: BarEvent, strength?: number) => void) { this.wakers.add(l); return () => { this.wakers.delete(l); }; }
}

// ── Shared arithmetic ───────────────────────────────────────────────────────

export type RGB = readonly [number, number, number];
export const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const rgba = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a < 0.002 ? 0 : a.toFixed(3)})`;
/** Three colours, one per level, blended by heat. */
export const byHeat = (c: readonly [RGB, RGB, RGB], heat: number): RGB => (heat <= 1 ? mix(c[0], c[1], clamp(heat, 0, 1)) : mix(c[1], c[2], clamp(heat - 1, 0, 1)));

/** The voice as it leaves the worm's feet and runs along the bar: sample it by
 *  distance and you get what was said that long ago. */
export class DelayLine {
  private buf: Float32Array;
  private head = 0;
  private acc = 0;
  private quiet = Infinity;
  constructor(private seconds: number, private rate = 60) { this.buf = new Float32Array(Math.ceil(seconds * rate) + 1); }
  push(v: number, dt: number) {
    this.acc += dt * this.rate;
    while (this.acc >= 1) {
      this.acc -= 1;
      this.head = (this.head + 1) % this.buf.length;
      this.buf[this.head] = v;
    }
    this.quiet = v > 0.004 ? 0 : this.quiet + dt;
  }
  at(age: number): number {
    if (age < 0 || age >= this.seconds) return 0;
    const i = age * this.rate, a = Math.floor(i), n = this.buf.length;
    const u = this.buf[(this.head - a + n * 2) % n], v = this.buf[(this.head - a - 1 + n * 2) % n];
    return u + (v - u) * (i - a);
  }
  empty() { return this.quiet >= this.seconds; }
}

export interface Mote { x: number; y: number; vx: number; vy: number; life: number; max: number; k: number; spin: number }
/** Ballistic bits with a hard cap and a hard life, so a burst always ends. */
export class Motes {
  list: Mote[] = [];
  constructor(private cap = 60) {}
  add(m: Omit<Mote, "max">) { if (this.list.length < this.cap) this.list.push({ ...m, max: m.life }); }
  step(dt: number, gravity: number, drag = 0, land?: (m: Mote) => boolean) {
    this.list = this.list.filter((m) => {
      m.vy += gravity * dt;
      const d = Math.exp(-drag * dt);
      m.vx *= d; m.vy *= d;
      m.x += m.vx * dt; m.y += m.vy * dt; m.life -= dt;
      return m.life > 0 && !(land && land(m));
    });
  }
}

/** A soft round light, baked once: per-frame blur is what melts phones. */
export function glowSprite(c: RGB, r = 32): HTMLCanvasElement {
  const el = document.createElement("canvas");
  el.width = el.height = r * 2;
  const g = el.getContext("2d");
  if (g) {
    const grad = g.createRadialGradient(r, r, 0, r, r, r);
    grad.addColorStop(0, rgba(c, 1)); grad.addColorStop(0.25, rgba(c, 0.45)); grad.addColorStop(0.6, rgba(c, 0.1)); grad.addColorStop(1, rgba(c, 0));
    g.fillStyle = grad; g.fillRect(0, 0, r * 2, r * 2);
  }
  return el;
}

export function pill(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r = h / 2) {
  ctx.beginPath();
  if (w > 0) ctx.roundRect(x, y, w, h, Math.min(r, w / 2));
}
