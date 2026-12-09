import { VIEW_H, VIEW_W, type Shape, type Vec, type WormParams, type WormPose } from "./wormGeometry";
import type { Mood, WormSignals } from "./wormAnimator";

/**
 * EFFECTS — what a theme adds to the worm.
 *
 * Until now a theme could only recolour the worm. Each theme's ROOM has one law
 * of physics (docs/theme-rooms/README.md), and the worm was the one thing in
 * the room the law did not touch. An effect is that law applied to the worm:
 * it is handed the live pose every frame — the spine, the head, each bead's
 * swell, the voice, the breath — and draws on two canvases, one under the worm
 * and one over it. See docs/worm-effects/README.md.
 *
 * THE RULES AN EFFECT HOLDS (the worm's own, extended):
 *
 * 1. IT STOPS. The host's frame loop runs until the animator AND the effect
 *    report settled. Anything an effect sets moving has to die inside the
 *    worm's own motion budget (4.8 s after the last event, SC 2.2.2), so every
 *    emitter is multiplied by `sig.alive` or fired by an event.
 * 2. SLOW IS A TICK, NOT A LOOP. Something that takes a minute (dust, frost)
 *    asks for ONE frame now and then through `host.later`; it never holds the
 *    loop open.
 * 3. REDUCED MEANS STILL. With `reduced` set an effect may draw a still state
 *    (a glow, a shadow, a label) and nothing that travels.
 * 4. IT NEVER EATS A TAP and is never read: the canvases are `aria-hidden` and
 *    `pointer-events: none`, like the worm.
 * 5. THE SIMULATION IS SEPARATE FROM THE DRAWING, so it can be tested without a
 *    canvas. Every effect exports its pure parts.
 *
 * Everything is drawn in the worm's own VIEW units (120 x 130, tail rooted at
 * CX, BASE_Y); the host has already scaled the contexts.
 */

/** How far the canvases reach past the worm's own box, in view units. The worm
 *  is docked in the bottom-right corner of the transcript, which clips, so
 *  there is room up and to the left and almost none down or right. */
export const FX_PAD = { left: 118, top: 96, right: 8, bottom: 0 } as const;
export const FX_W = FX_PAD.left + VIEW_W + FX_PAD.right;
export const FX_H = FX_PAD.top + VIEW_H + FX_PAD.bottom;

export type WormFxEvent = "pet" | "pop" | "nod" | "clause" | "topic" | "glint";

export interface WormFxFrame {
  /** Seconds since the last frame, clamped like the animator's. */
  dt: number;
  /** Seconds this effect has been running. */
  t: number;
  p: WormParams;
  pose: WormPose;
  mood: Mood;
  sig: WormSignals;
  reduced: boolean;
}

export interface WormFxHost {
  /** Cleared by the host before every frame; view units. */
  under: CanvasRenderingContext2D;
  over: CanvasRenderingContext2D;
  /** The wrapper round the canvases and the worm. An effect may set data
   *  attributes and custom properties HERE (never on :root). */
  root: HTMLElement;
  svg: SVGSVGElement;
  /** Device pixels per view unit — for hairlines and pixel-sized specks. */
  scale(): number;
  /** Ask for frames: something outside the conversation changed. */
  wake(): void;
  /** One frame after `ms`, without holding the loop open. Cancelled on dispose. */
  later(ms: number): void;
  /** Uniform 0..1. Injected so the lab and the tests can replay a scene. */
  rng(): number;
}

export interface WormFx {
  frame(f: WormFxFrame): void;
  event?(e: WormFxEvent, strength: number): void;
  /** True once nothing is travelling. The host stops its loop on this. */
  settled(): boolean;
  dispose(): void;
}

export type WormFxFactory = (host: WormFxHost) => WormFx;

// ---------------------------------------------------------------------------
// Shared arithmetic. Small, pure, and the same in every effect.

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};

/** A small seeded generator (mulberry32) for scenes that must replay. */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Value noise in 2D, 0..1, smooth. Enough for vapour and flicker; no tables. */
export function noise2(x: number, y: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const h = (i: number, j: number) => {
    let n = Math.imul(i, 374761393) + Math.imul(j, 668265263);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(h(xi, yi), h(xi + 1, yi), u), lerp(h(xi, yi + 1), h(xi + 1, yi + 1), u), v);
}

/**
 * Curl of a noise potential: a velocity field with no divergence, so particles
 * carried by it swirl and never bunch into sinks. The standard trick for cheap
 * smoke (Bridson, Houriham & Nordenstam 2007, "Curl-noise for procedural fluid
 * flow"). Returned in the same units as `x`, `y` per unit time.
 */
export function curl2(x: number, y: number, e = 0.35): Vec {
  const n1 = noise2(x, y + e);
  const n2 = noise2(x, y - e);
  const n3 = noise2(x + e, y);
  const n4 = noise2(x - e, y);
  return { x: (n1 - n2) / (2 * e), y: -(n3 - n4) / (2 * e) };
}

/** Where the mouth is, and which way breath leaves it. The face looks out of
 *  the screen, so there is no true "forward" to draw; breath is shown leaving
 *  toward the open side of the stage (the worm is docked on the right, so
 *  left), tipped by however the head is cocked. */
export function mouthOf(pose: WormPose): { at: Vec; out: Vec } {
  const { p, forward, r } = pose.head;
  const at = { x: p.x - forward.x * r * 0.4 - r * 0.18, y: p.y - forward.y * r * 0.4 };
  const ox = -0.9 - forward.x * 0.35;
  const oy = 0.12 - forward.y * 0.3 - 0.3;
  const m = Math.hypot(ox, oy) || 1;
  return { at, out: { x: ox / m, y: oy / m } };
}

/** Centre and radius of each bead as drawn, tail first. */
export function beadsOf(pose: WormPose): { x: number; y: number; r: number }[] {
  const out: { x: number; y: number; r: number }[] = [];
  for (const s of pose.shapes) {
    if (s.k === "circle" && s.key.startsWith("bead")) out.push({ x: s.cx, y: s.cy, r: s.r });
  }
  return out;
}

/** The antenna tips, left then right. */
export function tipsOf(pose: WormPose): Vec[] {
  const out: Vec[] = [];
  for (const s of pose.shapes) {
    if (s.k === "circle" && s.key.startsWith("antennaTip")) out.push({ x: s.cx, y: s.cy });
  }
  return out;
}

const SOLID = (s: Shape) => s.key === "body" || s.key === "head" || s.key.startsWith("bead");

/**
 * The worm's silhouette as one canvas path — body, beads and head, the same
 * fills that are tappable. Effects clip to it (dust lies ON the worm), stroke
 * it (a tube of light) or throw it (a shadow).
 */
export function silhouette(pose: WormPose): Path2D {
  const path = new Path2D();
  for (const s of pose.shapes) {
    if (!SOLID(s)) continue;
    if (s.k === "path") path.addPath(new Path2D(s.d));
    else if (s.k === "circle") {
      path.moveTo(s.cx + s.r, s.cy);
      // Wound the same way as the body and head outlines (which run
      // anticlockwise on screen), or a non-zero fill cancels wherever a bead
      // overlaps them and the silhouette comes out with holes.
      path.arc(s.cx, s.cy, s.r, 0, Math.PI * 2, true);
    }
  }
  return path;
}

/** How fast the head is travelling, view units per second, from two poses. */
export class HeadTracker {
  private last: Vec | null = null;
  v: Vec = { x: 0, y: 0 };
  speed = 0;
  update(pose: WormPose, dt: number) {
    const h = pose.head.p;
    if (this.last && dt > 0) {
      const k = clamp(dt * 18, 0, 1);
      this.v.x += ((h.x - this.last.x) / dt - this.v.x) * k;
      this.v.y += ((h.y - this.last.y) / dt - this.v.y) * k;
      this.speed = Math.hypot(this.v.x, this.v.y);
    }
    this.last = { x: h.x, y: h.y };
  }
}

/** Read a colour the theme gave the worm, resolved to something a canvas takes. */
export function inkOf(el: Element, name: string, fallback: string): string {
  try {
    const v = getComputedStyle(el).getPropertyValue(name).trim();
    return v || fallback;
  } catch {
    return fallback;
  }
}

/** `?wormfx=<state>` pins an effect's state for screenshots, like `?room=`. */
export function fxOverride(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return new URLSearchParams(window.location.search).get("wormfx");
  } catch {
    return null;
  }
}
