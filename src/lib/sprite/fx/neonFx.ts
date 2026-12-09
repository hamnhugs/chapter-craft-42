import { BASE_Y, CX, type Vec } from "../wormGeometry";
import type { Mood } from "../wormAnimator";
import { beadsOf, clamp, fxOverride, lerp, noise2, seeded, smoothstep, tipsOf, type WormFx, type WormFxFactory, type WormFxFrame } from "../wormFx";
import { TUBES, roomState } from "@/components/themes/bookwormRoomLight";
import { roomOverride } from "@/components/themes/roomPointer";
import { cachedWeather, skyClock, skyPaint } from "@/lib/vegasSky";

/**
 * NEON — the worm is a sign, and its voice is the current in the tube.
 *
 * The room's law is "the signs light the street". Applied to the worm, the
 * worm stops being a thing that is lit and becomes a thing that lights: seven
 * lengths of glass tube (six beads and the head), each with its own gas, wired
 * in series from the head down to the tail. Every part of it is driven by a
 * number the worm already had:
 *
 * 1. THE VOICE IS THE DISCHARGE CURRENT. The animator already runs the voice
 *    down the body as a delay line (`swell0..5`: each bead hears the syllable
 *    a few hundredths of a second after the one above it). A discharge tube's
 *    light is proportional to its current, so each bead's brightness is a
 *    resting level plus its swell — and a spoken syllable is a pulse of light
 *    that leaves the head and runs down the glass to the tail, then out along
 *    the wet pavement. Speech you can watch travel.
 *
 * 2. IT BEHAVES LIKE A REAL TUBE.
 *    - It STRIKES. A cold tube does not come on; it tries two to five times
 *      (flashes of 30-120 ms, the gaps shrinking by about 0.6 each time),
 *      catches, overshoots to ~1.15 and settles in about 300 ms. The sign
 *      strikes from the head electrode down, bead by bead, on mount and
 *      whenever it wakes from sleep.
 *    - MERCURY WARMS UP. The blue-green colours are argon with a drop of
 *      mercury, which strikes as dim lavender argon and takes seconds to
 *      come up to colour as the mercury vaporises. Red-orange neon is at
 *      full colour the instant it strikes. So the magenta and gold rims snap
 *      on while the green body and the cyan rims arrive lavender and warm.
 *    - STARVED, IT GUTTERS. Too little current and a discharge cannot hold:
 *      when the voice trails off the far end of the series string — the tail
 *      — flickers first, and striations ("beading") crawl along the glass.
 *    - A FAILING ELECTRODE (`oops`): one bead buzzes, re-strikes in irregular
 *      bursts and blackens at its ends, the way sputtered electrode metal
 *      coats the glass. It strikes again properly when the mood passes.
 *    - `sleep` is the transformer switched off: milky unlit glass and an
 *      ember. `think` is a marquee chase (the animator's thought pulses,
 *      tail to head, over a dimmed sign). `cheer` over-volts the whole sign
 *      and chases it. A `pet` draws an arc between the feelers.
 *
 * 3. THE STREET. There is no room under the worm for a reflection, so the
 *    light lies on the wet floor line as a smear running away to the left —
 *    the tail's light nearest the foot, the head's furthest out — and the
 *    voice pulse can be watched arriving along it. When Vegas has rain (the
 *    same reading the sky in the app bar uses, or `?room=rain`) it rains, but
 *    only where the worm's light reaches: at night a drop is invisible until
 *    it crosses a light cone. Drops that land in the pool leave ripple rings.
 *
 * Flicker safety (WCAG 2.3.1): everything that flashes is one bead at a time —
 * a few pixels across. The large soft layers (bloom, pool) follow a low-passed
 * copy of the current, the strike is staggered so the sign never flashes as a
 * whole, and a pet's surge cannot be re-fired more than 2.5 times a second.
 *
 * `?wormfx=rain` pins the rain, `?wormfx=dead` pins the failing bead,
 * `?wormfx=strike` re-strikes the sign on every change of mood.
 */

// --- the sign ----------------------------------------------------------------

/** Six beads, tail first, then the head. Wired in series from the head. */
export const TUBE_N = 7;
export const HEAD = 6;

export type Hue = "green" | "magenta" | "cyan" | "gold";
/** Neon strikes at full colour; argon-mercury strikes lavender and warms. */
export const MERCURY: Record<Hue, boolean> = { green: true, cyan: true, magenta: false, gold: false };
/**
 * How the sign is glazed. The glass of every section is the worm's own green
 * (a mercury tube), which is what keeps it one creature. Along its edges run
 * the Strip's three colours the way the room's own tubes use them: magenta on
 * the left, cyan on the right, gold where it is closest — here, the feelers.
 * Magenta and gold are neon and strike at once; the green and the cyan arrive
 * lavender and warm up. So the left edge of a waking worm is lit first.
 */
export const RIM = { left: "magenta", right: "cyan", tip: "gold", glass: "green" } as const satisfies Record<string, Hue>;

export const SIGN = {
  /** Resting current by mood, as a share of the rated one. Thinking and
   *  speaking run the sign low so that the pulses have somewhere to go. */
  rest: { sleep: 0, idle: 0.6, watch: 0.64, listen: 0.64, think: 0.3, read: 0.52, speak: 0.4, cheer: 0.95, oops: 0.5 } as Record<Mood, number>,
  /** What a full swell adds. */
  gain: 1.0,
  /** The swell reaches the tail at a third of its strength (the animator's
   *  BEAD_GAIN, so the body does not pulse as one). Light needs less of that
   *  than girth does: give some of it back, or the pulse dies before the tail. */
  comp: [1.9, 1.65, 1.4, 1.2, 1.08, 1, 1] as readonly number[],
  /** Unlit glass still shows a little: the last of the afterglow. */
  ember: 0.05,
  /** Seconds between one tube striking and the next one down. */
  stagger: 0.085,
  /** Seconds for mercury to come up to colour. */
  warm: 2.2,
  /** A cold mercury tube gives about half its light. */
  coldLight: 0.55,
  /** How long the large soft layers take to follow the current. */
  bloomLag: 0.07,
  /** Which tubes starve first, tail to head. */
  starve: [1, 0.7, 0.4, 0.15, 0, 0, 0] as readonly number[],
  chaseHz: 2.1,
  /** The least time between two surges, seconds (flicker safety). */
  surgeGap: 0.4,
} as const;

/** Seconds after catching for the overshoot to have settled. */
export const STRIKE_SETTLE = 0.3;
export const STRIKE_OVERSHOOT = 1.15;

/**
 * One tube's attempt to strike, as the times its light turns on and off:
 * [on, off, on, off, …, on]. One to four failed flashes of 30-100 ms, the
 * dark gaps shrinking by 0.6 as the gas ionises, and then it catches.
 */
export function makeStrike(rand: () => number): number[] {
  const edges: number[] = [];
  const fails = 1 + Math.floor(rand() * 4);
  let t = 0;
  let gap = 0.07 + rand() * 0.06;
  for (let i = 0; i < fails; i++) {
    edges.push(t);
    t += 0.03 + rand() * 0.07;
    edges.push(t);
    t += gap;
    gap *= 0.6;
  }
  edges.push(t);
  return edges;
}

/** Light from a striking tube `t` seconds in: 0 in the gaps, a weak flash on
 *  each failed attempt, then the overshoot and its settling. */
export function strikeLevel(edges: readonly number[], t: number): number {
  if (t < 0) return 0;
  const last = edges[edges.length - 1];
  if (t >= last) return 1 + (STRIKE_OVERSHOOT - 1) * Math.exp(-(t - last) / (STRIKE_SETTLE / 3));
  for (let i = 0; i + 1 < edges.length; i += 2) {
    if (t >= edges[i] && t < edges[i + 1]) return 0.72;
  }
  return 0;
}

export interface Tube {
  /** A strike in progress, and seconds into it (negative: waiting its turn). */
  edges: number[] | null;
  st: number;
  /** The discharge is established (or being). False: transformer off. */
  lit: boolean;
  /** Mercury up to colour, 0..1 (the glass and the cyan rim; neon ignores it). */
  warm: number;
  /** The current through it right now, 0..~2. Drives the glass itself. */
  level: number;
  /** The same, low-passed. Drives the bloom and the pool. */
  glow: number;
  /** Blackened ends, 0..1. */
  black: number;
  /** Striations showing, 0..1. */
  beading: number;
}

// --- the street --------------------------------------------------------------

/** The wet floor line. The tail is rooted at BASE_Y; the canvas ends at 130. */
export const FLOOR_Y = BASE_Y + 5;

export interface Drop {
  x: number;
  y: number;
  vx: number;
  vy: number;
  len: number;
  /** Where on the floor it lands (a little depth). */
  floor: number;
}
export interface Ripple {
  x: number;
  y: number;
  age: number;
  life: number;
  r: number;
}
export interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
}

export const RAIN = {
  /** Drops per second across the strip the worm can light. */
  rate: 130,
  max: 110,
  x0: CX - 112,
  x1: CX + 78,
  top: -60,
  /** View units a second; a slight wind from the right. */
  fall: 250,
  wind: -34,
  rippleMax: 18,
  /** Ripples only form where there is a pool to form them in. */
  poolX0: CX - 84,
  poolX1: CX + 26,
} as const;
export const SPARK_MAX = 48;

/** A ripple is a ring that expands and fades (Lagarde, "Water drop 1 —
 *  observe rainfall"): it opens fast and slows, and thins as it spreads. */
export const rippleRadius = (r: Ripple, lag = 0): number => r.r * Math.sqrt(clamp((r.age - lag) / r.life, 0, 1));
export function rippleAlpha(r: Ripple, lag = 0): number {
  const u = (r.age - lag) / r.life;
  return u <= 0 || u >= 1 ? 0 : (1 - u) * (1 - u) * smoothstep(u / 0.08);
}

// --- the simulation ----------------------------------------------------------

export interface NeonInput {
  dt: number;
  mood: Mood;
  /** Motion budget: nothing travels or flickers once this is spent. */
  budget: number;
  reduced: boolean;
  /** The current asked of each tube, 0..1: the six swells tail to neck, then
   *  the head (the voice itself). */
  drive: ArrayLike<number>;
  voice: number;
  raining: boolean;
  /** Pin the failing bead (`?wormfx=dead`). */
  dead?: boolean;
}

const snapTo = (v: number, to: number, k: number, eps: number) => {
  const n = v + (to - v) * k;
  return Math.abs(to - n) < eps ? to : n;
};

export class NeonSim {
  tubes: Tube[] = [];
  drops: Drop[] = [];
  ripples: Ripple[] = [];
  sparks: Spark[] = [];
  /** The failing bead, or -1. */
  bad = -1;
  /** Over-voltage from a touch, 0..1, decaying. */
  surge = 0;
  /** The arc between the feelers: seconds old, or -1. */
  arc = -1;
  arcSeed = 0;
  /** A spark standing on the feelers, 0..1, decaying. */
  flare = 0;
  /** How starved the far end of the string is, 0..1. */
  starved = 0;
  t = 0;

  private power = false;
  private begun = false;
  private rest = 0;
  private restTo = 0;
  private cur = 0;
  private hold = 0;
  private chase = 0;
  private chasing = false;
  private burstOn = false;
  private burstT = 0;
  private bursting = false;
  private sinceSurge = 10;
  private emit = 0;

  constructor(private rand: () => number) {
    for (let j = 0; j < TUBE_N; j++) {
      this.tubes.push({ edges: null, st: 0, lit: false, warm: 0, level: SIGN.ember, glow: SIGN.ember, black: 0, beading: 0 });
    }
  }

  /** Strike the whole sign, from the head electrode down. Not `animated`:
   *  it is simply on (reduced motion, or no budget to spend on a show). */
  strike(animated: boolean) {
    for (let j = 0; j < TUBE_N; j++) this.strikeOne(j, animated, (HEAD - j) * SIGN.stagger);
  }

  private strikeOne(j: number, animated: boolean, wait = 0) {
    const tube = this.tubes[j];
    tube.lit = true;
    if (animated) {
      tube.edges = makeStrike(this.rand);
      tube.st = -wait;
      tube.warm = 0;
    } else {
      tube.edges = null;
      tube.warm = 1;
    }
  }

  /** A touch: a brief over-voltage, an arc across the feelers, and sparks. */
  pet(tips: readonly Vec[]) {
    if (this.sinceSurge >= SIGN.surgeGap) {
      this.surge = 1;
      this.sinceSurge = 0;
    }
    if (tips.length === 2) {
      this.arc = 0;
      this.arcSeed = this.rand() * 100;
      this.spray(tips[0], 5, 70);
      this.spray(tips[1], 5, 70);
    }
  }

  /** A tool starting: a spark at the feelers. */
  glint(tips: readonly Vec[]) {
    this.flare = 1;
    for (const p of tips) this.spray(p, 3, 46);
  }

  spray(at: Vec, n: number, speed: number) {
    for (let i = 0; i < n; i++) {
      if (this.sparks.length >= SPARK_MAX) this.sparks.shift();
      const a = -Math.PI / 2 + (this.rand() - 0.5) * 2.6;
      const s = speed * (0.4 + this.rand() * 0.9);
      this.sparks.push({ x: at.x, y: at.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, age: 0, life: 0.28 + this.rand() * 0.4 });
    }
  }

  step(i: NeonInput) {
    const { dt } = i;
    this.t += dt;
    this.sinceSurge += dt;
    const live = !i.reduced && i.budget > 0.02;

    // --- the transformer ---
    const want = i.mood !== "sleep";
    if (want && !this.power) {
      this.power = true;
      this.strike(live);
    } else if (!want && this.power) {
      this.power = false;
      for (const tube of this.tubes) {
        tube.lit = false;
        tube.edges = null;
        tube.warm = 0;
      }
    }

    // --- the resting current eases between moods; one gentle swing ---
    this.restTo = SIGN.rest[i.mood];
    this.rest = live && this.begun ? snapTo(this.rest, this.restTo, 1 - Math.exp(-dt / 0.18), 0.004) : this.restTo;
    this.begun = true;

    // --- starvation: the mean current falling away from what it just was ---
    this.cur = live ? snapTo(this.cur, i.voice, 1 - Math.exp(-dt / 0.22), 0.003) : 0;
    this.hold = live ? Math.max(this.cur, this.hold - dt / 1.1) : 0;
    this.starved = this.hold > 0.12 ? clamp((this.hold - this.cur - 0.1) / 0.3, 0, 1) * clamp(i.budget * 3, 0, 1) : 0;

    // --- a failing electrode ---
    const failing = i.mood === "oops" || !!i.dead;
    if (failing && this.bad < 0) {
      // Never the tail (too small to read) and never the neck (under the chin).
      this.bad = 1 + Math.floor(this.rand() * 4);
      this.burstOn = false;
      this.burstT = 0.05;
    } else if (!failing && this.bad >= 0) {
      if (this.power) this.strikeOne(this.bad, live);
      this.bad = -1;
    }
    this.bursting = failing && live && this.power;
    if (this.bursting) {
      this.burstT -= dt;
      if (this.burstT <= 0) {
        // Irregular on purpose: a failing tube has no rhythm. Lit briefly,
        // dark for longer.
        this.burstOn = !this.burstOn;
        this.burstT = this.burstOn ? 0.04 + this.rand() * 0.2 : 0.09 + this.rand() * 0.45;
      }
    }

    // --- cheer: over-volted, and chased tail to head like marquee bulbs ---
    this.chasing = i.mood === "cheer" && live;
    if (this.chasing) this.chase += dt * SIGN.chaseHz;

    this.surge = live ? this.surge * Math.exp(-dt / 0.24) : 0;
    if (this.surge < 0.01) this.surge = 0;
    this.flare = live ? this.flare * Math.exp(-dt / 0.16) : 0;
    if (this.flare < 0.02) this.flare = 0;
    if (this.arc >= 0) {
      this.arc += dt;
      if (this.arc > 0.24 || !live) this.arc = -1;
    }

    // --- the tubes ---
    const tick = Math.floor(this.t * 26);
    for (let j = 0; j < TUBE_N; j++) {
      const tube = this.tubes[j];
      let want = SIGN.ember;
      tube.beading = 0;
      if (tube.lit) {
        let s = 1;
        if (tube.edges) {
          if (!live) tube.edges = null;
          else {
            tube.st += dt;
            s = strikeLevel(tube.edges, tube.st);
            if (tube.st > tube.edges[tube.edges.length - 1] + STRIKE_SETTLE + 0.1) tube.edges = null;
          }
        }
        // Mercury only starts to vaporise once the discharge holds.
        if (tube.warm < 1) {
          if (!live) tube.warm = 1;
          else if (!tube.edges || tube.st >= tube.edges[tube.edges.length - 1]) tube.warm = Math.min(1, tube.warm + dt / SIGN.warm);
        }
        const chase = this.chasing ? Math.pow(Math.max(0, Math.sin((this.chase - j / TUBE_N) * Math.PI * 2)), 3) * 0.75 * i.budget : 0;
        const drive = this.rest + SIGN.gain * clamp(i.drive[j] * SIGN.comp[j], 0, 1.2) + chase + this.surge * 0.5;
        want = s * lerp(SIGN.coldLight, 1, tube.warm) * drive;

        // Starved: dropouts, tail first. Stepped at 26 Hz from a hash, so it
        // is the same every replay and a dropout lasts a visible 38 ms.
        const g = this.starved * SIGN.starve[j];
        if (g > 0.02) {
          const h = noise2(tick, j * 13);
          want *= h < g * 0.5 ? 0.14 : 1 - 0.35 * g * noise2(tick + 7, j * 13);
          tube.beading = g;
        }

        if (j === this.bad) {
          if (this.bursting && this.burstOn) {
            // The buzz: a discharge fighting to hold, at mains-ish roughness.
            want *= 0.3 + 0.7 * noise2(this.t * 55, 3.3);
            tube.beading = 0.85;
          } else want = SIGN.ember * 2;
        }
        tube.level = Math.max(SIGN.ember, want);
      } else {
        // Switched off: the afterglow goes in about a tenth of a second.
        tube.level = live ? snapTo(tube.level, SIGN.ember, 1 - Math.exp(-dt / 0.11), 0.004) : SIGN.ember;
      }
      tube.glow = live ? snapTo(tube.glow, tube.level, 1 - Math.exp(-dt / SIGN.bloomLag), 0.004) : tube.level;
      const blackTo = j === this.bad ? 1 : 0;
      tube.black = live ? snapTo(tube.black, blackTo, 1 - Math.exp(-dt / (blackTo ? 0.35 : 0.7)), 0.01) : blackTo;
    }

    // --- rain ---
    if (live && i.raining) {
      this.emit += dt * RAIN.rate * i.budget;
      while (this.emit >= 1) {
        this.emit -= 1;
        if (this.drops.length >= RAIN.max) break;
        const r = this.rand;
        const vy = RAIN.fall * (0.85 + r() * 0.4);
        this.drops.push({
          x: lerp(RAIN.x0, RAIN.x1, r()),
          y: RAIN.top - r() * 30,
          vx: RAIN.wind,
          vy,
          len: 6 + r() * 7,
          floor: Math.min(FLOOR_Y + 0.6, FLOOR_Y - 2 + r() * 2.6),
        });
      }
    } else this.emit = 0;
    for (let k = this.drops.length - 1; k >= 0; k--) {
      const d = this.drops[k];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      if (d.y >= d.floor || !live) {
        if (live && d.x > RAIN.poolX0 && d.x < RAIN.poolX1) {
          if (this.ripples.length >= RAIN.rippleMax) this.ripples.shift();
          this.ripples.push({ x: d.x, y: d.floor, age: 0, life: 0.6 + this.rand() * 0.35, r: 4.5 + this.rand() * 5 });
        }
        this.drops.splice(k, 1);
      }
    }
    for (let k = this.ripples.length - 1; k >= 0; k--) {
      const r = this.ripples[k];
      r.age += dt;
      // The second ring trails the first, so a ripple outlives `life` by that.
      if (r.age >= r.life + 0.16 || !live) this.ripples.splice(k, 1);
    }

    // --- sparks: hot metal, so they fall ---
    for (let k = this.sparks.length - 1; k >= 0; k--) {
      const s = this.sparks[k];
      s.age += dt;
      if (s.age >= s.life || !live) {
        this.sparks.splice(k, 1);
        continue;
      }
      const drag = Math.exp(-2.2 * dt);
      s.vx *= drag;
      s.vy = s.vy * drag + 230 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
  }

  /** The sign's whole light, 0..~1.6: the mean current. For tests of flicker. */
  mean(): number {
    let sum = 0;
    for (const tube of this.tubes) sum += tube.level;
    return sum / TUBE_N;
  }

  moving(): boolean {
    if (this.drops.length || this.ripples.length || this.sparks.length) return true;
    if (this.surge > 0 || this.flare > 0 || this.arc >= 0 || this.hold > 0) return true;
    if (this.rest !== this.restTo || this.chasing || this.bursting) return true;
    for (let j = 0; j < TUBE_N; j++) {
      const tube = this.tubes[j];
      if (tube.edges || (tube.lit && tube.warm < 1) || tube.glow !== tube.level) return true;
      if (tube.black !== (j === this.bad ? 1 : 0)) return true;
      if (!tube.lit && tube.level !== SIGN.ember) return true;
    }
    return false;
  }
}

// --- the drawing -------------------------------------------------------------

type RGB = [number, number, number];
const hex = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix3 = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgb = (c: RGB) => `rgb(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])})`;

type Paint = Hue | "lavender" | "white";
const PAINT: Record<Paint, RGB> = {
  green: hex("#4fd69c"),
  magenta: hex(TUBES.magenta),
  cyan: hex(TUBES.cyan),
  gold: hex(TUBES.gold),
  /** Argon before the mercury has come up. */
  lavender: hex("#a78bff"),
  white: hex(TUBES.white),
};
const PAINTS = Object.keys(PAINT) as Paint[];

/** Bloom: a soft disc with a hot middle, drawn once per colour. Blurring live
 *  is slow and Safari's canvas cannot do it at all. */
function haloSprite(c: RGB): HTMLCanvasElement {
  const el = document.createElement("canvas");
  el.width = el.height = 96;
  const g = el.getContext("2d")!;
  const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  const [r, gr, b] = c.map(Math.round);
  grad.addColorStop(0, `rgba(${r},${gr},${b},0.85)`);
  grad.addColorStop(0.22, `rgba(${r},${gr},${b},0.46)`);
  grad.addColorStop(0.5, `rgba(${r},${gr},${b},0.13)`);
  grad.addColorStop(0.78, `rgba(${r},${gr},${b},0.03)`);
  grad.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 96, 96);
  return el;
}

/** Light lying on wet ground: a smear that peaks near its right-hand end and
 *  runs away to the left, broken into the short bright dashes a rough wet
 *  surface makes of any light. */
function poolSprite(c: RGB, rand: () => number): HTMLCanvasElement {
  const W = 192;
  const H = 20;
  const el = document.createElement("canvas");
  el.width = W;
  el.height = H;
  const g = el.getContext("2d")!;
  const [r, gr, b] = c.map(Math.round);
  const h = g.createLinearGradient(0, 0, W, 0);
  h.addColorStop(0, `rgba(${r},${gr},${b},0)`);
  h.addColorStop(0.45, `rgba(${r},${gr},${b},0.32)`);
  h.addColorStop(0.74, `rgba(${r},${gr},${b},0.8)`);
  h.addColorStop(1, `rgba(${r},${gr},${b},0)`);
  g.fillStyle = h;
  g.fillRect(0, 0, W, H);
  // The sheen: dashes on the centre lines, brighter than the smear.
  g.globalCompositeOperation = "lighter";
  for (let i = 0; i < 46; i++) {
    const x = rand() * W;
    const w = 5 + rand() * 22;
    const y = H / 2 - 4 + Math.floor(rand() * 5) * 2;
    g.fillStyle = `rgba(${Math.min(255, r + 70)},${Math.min(255, gr + 70)},${Math.min(255, b + 70)},${(0.12 + rand() * 0.34).toFixed(2)})`;
    g.fillRect(x, y, w, 1.5);
  }
  // Soft across its height and at both ends.
  g.globalCompositeOperation = "destination-in";
  const v = g.createLinearGradient(0, 0, 0, H);
  v.addColorStop(0, "rgba(0,0,0,0)");
  v.addColorStop(0.5, "rgba(0,0,0,1)");
  v.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = v;
  g.fillRect(0, 0, W, H);
  const e = g.createLinearGradient(0, 0, W, 0);
  e.addColorStop(0, "rgba(0,0,0,0)");
  e.addColorStop(0.3, "rgba(0,0,0,1)");
  e.addColorStop(0.86, "rgba(0,0,0,1)");
  e.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = e;
  g.fillRect(0, 0, W, H);
  return el;
}

/** The glass itself, by current and by warmth: milky and unlit at 0, the
 *  worm's own green at its resting current, toward white when over-driven;
 *  and lavender instead of green while the mercury is cold. Strings, built
 *  once, because they are written to the SVG whenever a bead changes step. */
const L_STEPS = 40;
const W_STEPS = 8;
const L_TOP = 1.9;
function glassLut(lit: RGB, unlit: RGB): string[][] {
  const hot = mix3(lit, [255, 255, 255], 0.78);
  const cold = mix3(PAINT.lavender, unlit, 0.12);
  const out: string[][] = [];
  for (let w = 0; w <= W_STEPS; w++) {
    const row: string[] = [];
    const tone = mix3(cold, lit, 1 - Math.pow(1 - w / W_STEPS, 2));
    for (let l = 0; l <= L_STEPS; l++) {
      const v = (l / L_STEPS) * L_TOP;
      // 0.62 is where the theme's own worm colour sits; a resting sign is
      // the worm as designed, and everything else is a departure from it.
      const c = v < 0.62 ? mix3(unlit, tone, Math.pow(v / 0.62, 0.62)) : mix3(tone, hot, clamp((v - 0.62) / (L_TOP - 0.62), 0, 1));
      row.push(rgb(c));
    }
    out.push(row);
  }
  return out;
}

/** Is it raining in Las Vegas? The sky in the app bar marks itself when it
 *  is; where there is no bar, the same cached reading it was painted from. */
function vegasRain(): boolean {
  if (fxOverride() === "rain") return true;
  const pinned = roomState(roomOverride());
  if (pinned) return pinned === "rain";
  try {
    if (document.querySelector(".vs-sky[data-rain]")) return true;
    const w = cachedWeather();
    return w ? skyPaint(skyClock(Date.now()), w.w).rain : false;
  } catch {
    return false;
  }
}

const TAU = Math.PI * 2;
/** Half the angle a rim tube runs round its bead, each side. */
const RIM_SPAN = 1.02;

const neonFx: WormFxFactory = (host) => {
  const sim = new NeonSim(host.rng);
  const bake = seeded(1946); // the year the Golden Nugget's sign went up
  const halo = {} as Record<Paint, HTMLCanvasElement>;
  const pool = {} as Record<Paint, HTMLCanvasElement>;
  for (const k of PAINTS) {
    halo[k] = haloSprite(PAINT[k]);
    pool[k] = poolSprite(PAINT[k], bake);
  }
  const ink = PAINTS.reduce((o, k) => ((o[k] = rgb(PAINT[k])), o), {} as Record<Paint, string>);

  // The glass: the SVG's own fills, taken over for as long as the effect lives.
  const lutBody = glassLut(hex("#4fd69c"), hex("#2c3f4e"));
  const lutDark = glassLut(hex("#2fb37f"), hex("#243544"));
  interface Glass { el: SVGElement | null; tube: number; lut: string[][]; prop: "fill" | "stroke"; last: string }
  const q = (k: string) => host.svg.querySelector<SVGElement>(`[data-k="${k}"]`);
  const glass: Glass[] = [];
  for (let j = 0; j < 6; j++) glass.push({ el: q(`bead${j}`), tube: j, lut: j % 2 ? lutDark : lutBody, prop: "fill", last: "" });
  glass.push({ el: q("head"), tube: HEAD, lut: lutBody, prop: "fill", last: "" });
  glass.push({ el: q("body"), tube: -1, lut: lutBody, prop: "fill", last: "" });
  for (const k of ["antennaL", "antennaR"]) glass.push({ el: q(k), tube: HEAD, lut: lutDark, prop: "stroke", last: "" });
  for (const k of ["antennaTipL", "antennaTipR"]) glass.push({ el: q(k), tube: HEAD, lut: lutDark, prop: "fill", last: "" });

  const mode = fxOverride();
  let raining = vegasRain();
  let wasLive = false;
  let lastMood: Mood | null = null;
  let lastTips: Vec[] = [];
  let headAt = -1;
  const drive = new Float32Array(TUBE_N);
  /** Where each tube's light is this frame: x, y, radius. */
  const lx = new Float32Array(TUBE_N);
  const ly = new Float32Array(TUBE_N);
  const lr = new Float32Array(TUBE_N);

  /** The glass and the cyan are mercury and give half their light cold. The
   *  magenta and the gold are neon and never were cold: undo it for them. */
  const uncold = (tube: Tube) => (tube.lit ? 1 / lerp(SIGN.coldLight, 1, tube.warm) : 1);

  /** One sprite, centred. */
  const stamp = (ctx: CanvasRenderingContext2D, img: HTMLCanvasElement, x: number, y: number, r: number, a: number) => {
    if (a < 0.012) return;
    ctx.globalAlpha = a > 1 ? 1 : a;
    ctx.drawImage(img, x - r, y - r, r * 2, r * 2);
  };

  const fx: WormFx = {
    frame(f: WormFxFrame) {
      const speaking = f.mood === "speak";
      const budget = f.reduced ? 0 : Math.max(f.sig.alive, speaking && f.sig.voice > 0.01 ? 1 : 0);
      const live = budget > 0.02;
      // The weather is read once per waking, never per frame.
      if (live && !wasLive) raining = vegasRain();
      wasLive = live;
      if (mode === "strike" && lastMood !== null && f.mood !== lastMood && f.mood !== "sleep" && lastMood !== "sleep") sim.strike(live);
      lastMood = f.mood;

      const p = f.p;
      drive[0] = p.swell0;
      drive[1] = p.swell1;
      drive[2] = p.swell2;
      drive[3] = p.swell3;
      drive[4] = p.swell4;
      drive[5] = p.swell5;
      // The head is the electrode: it carries the voice itself, undelayed.
      // A thought arriving from below lights it as it lights the neck.
      drive[HEAD] = speaking ? f.sig.voice : p.swell5 * 0.85;

      sim.step({ dt: f.dt, mood: f.mood, budget, reduced: f.reduced, drive, voice: speaking ? f.sig.voice : 0, raining: raining && !f.reduced, dead: mode === "dead" });

      const beads = beadsOf(f.pose);
      const tips = tipsOf(f.pose);
      lastTips = tips;
      const head = f.pose.head;
      for (let j = 0; j < 6 && j < beads.length; j++) {
        lx[j] = beads[j].x;
        ly[j] = beads[j].y;
        lr[j] = beads[j].r;
      }
      lx[HEAD] = head.p.x;
      ly[HEAD] = head.p.y;
      lr[HEAD] = head.r;
      const T = sim.tubes;
      const k = host.scale();
      const hair = 1 / k;
      const fade = smoothstep(budget * 3);

      // --- the glass: the worm's own shapes take the current ---
      let meanL = 0;
      let minW = 1;
      for (let j = 0; j < 6; j++) {
        meanL += T[j].level / 6;
        if (T[j].lit) minW = Math.min(minW, T[j].warm);
      }
      for (const g of glass) {
        if (!g.el) continue;
        const level = g.tube < 0 ? meanL : T[g.tube].level;
        const warm = g.tube < 0 ? minW : T[g.tube].lit ? T[g.tube].warm : 1;
        const c = g.lut[Math.round(clamp(warm, 0, 1) * W_STEPS)][Math.round(clamp(level / L_TOP, 0, 1) * L_STEPS)];
        if (c !== g.last) {
          g.last = c;
          g.el.style.setProperty(g.prop, c);
        }
      }

      // --- under the worm: bloom, the pool on the street, the rain ---
      const u = host.under;
      u.save();
      u.globalCompositeOperation = "lighter";
      for (let j = 0; j < TUBE_N; j++) {
        const tube = T[j];
        const a = clamp(tube.glow, 0, 1.7);
        if (a < 0.02) continue;
        const cold = tube.lit ? 1 - tube.warm : 0;
        const r = lr[j];
        const big = j === HEAD ? 2.5 : 3.1;
        const R = r * big * (0.86 + 0.26 * a);
        // The glass's own light, then each rim's thrown out to its own side.
        stamp(u, halo.lavender, lx[j], ly[j], R, 0.42 * a * cold);
        stamp(u, halo.green, lx[j], ly[j], R, 0.5 * a * (1 - cold));
        stamp(u, halo.magenta, lx[j] - r * 1.05, ly[j], R * 0.92, 0.36 * a * uncold(tube));
        stamp(u, halo.lavender, lx[j] + r * 1.05, ly[j], R * 0.92, 0.3 * a * cold);
        stamp(u, halo.cyan, lx[j] + r * 1.05, ly[j], R * 0.92, 0.36 * a * (1 - cold));
        if (a > 1) stamp(u, halo.white, lx[j], ly[j], r * 2.2, 0.4 * (a - 1));
      }

      // The pool: each tube's light lands further out the higher it hangs, so
      // the pulse that runs down the body runs in along the street. Magenta
      // faces that way, so the street is magenta; the glass's own green lies
      // at the foot, the cyan side spills a little to the right, and the gold
      // of the feelers lands furthest out.
      const wet = raining ? 1.3 : 1;
      const baseX = lx[0];
      const py = FLOOR_Y - 1;
      const ph = 7.6;
      let foot = 0;
      let footCold = 0;
      for (let j = 0; j < TUBE_N; j++) {
        const tube = T[j];
        const g = clamp(tube.glow, 0, 1.6);
        foot += (g * (TUBE_N - j)) / 20;
        footCold += (tube.lit ? 1 - tube.warm : 0) / TUBE_N;
        const a = g * uncold(tube) * 0.4 * wet;
        if (a < 0.02) continue;
        const w = 30 + j * 2;
        u.globalAlpha = Math.min(1, a);
        u.drawImage(pool.magenta, baseX + 2 - j * 9.5 - w * 0.74, py - ph / 2, w, ph);
      }
      foot = Math.min(1, foot * 0.62 * wet);
      u.globalAlpha = foot * (1 - footCold);
      u.drawImage(pool.green, baseX - 22, py - ph / 2, 34, ph);
      u.globalAlpha = foot * 0.8 * (1 - footCold);
      u.drawImage(pool.cyan, baseX - 4, py - ph / 2, 30, ph);
      u.globalAlpha = foot * footCold;
      u.drawImage(pool.lavender, baseX - 16, py - ph / 2, 42, ph);
      u.globalAlpha = Math.min(1, clamp(T[HEAD].glow, 0, 1.6) * 0.42 * wet);
      u.drawImage(pool.gold, baseX - 106, py - ph / 2, 46, ph);

      // Rain, seen only where a tube's light reaches it. A drop takes the
      // colour of the side of the sign it is falling past.
      if (sim.drops.length) {
        u.lineCap = "round";
        u.lineWidth = Math.max(0.42, hair * 0.9);
        for (const d of sim.drops) {
          let sum = 0;
          let best = 0;
          let who = HEAD;
          const my = d.y - d.len * 0.5;
          for (let j = 0; j < TUBE_N; j++) {
            const dx = d.x - lx[j];
            const dy = my - ly[j];
            const reach = lr[j] * 2.4;
            const e = (T[j].glow * reach * reach) / (reach * reach + dx * dx + dy * dy);
            sum += e;
            if (e > best) {
              best = e;
              who = j;
            }
          }
          const a = clamp(sum * 0.52 - 0.04, 0, 0.9) * fade;
          if (a < 0.02) continue;
          const side = (d.x - lx[who]) / lr[who];
          u.globalAlpha = a;
          u.strokeStyle = side < -0.5 ? ink.magenta : side > 0.5 ? (T[who].warm < 0.5 ? ink.lavender : ink.cyan) : ink.white;
          const s = d.len / d.vy;
          u.beginPath();
          u.moveTo(d.x, d.y);
          u.lineTo(d.x - d.vx * s, d.y - d.len);
          u.stroke();
        }
      }
      // Ripples: two rings a little apart in time, flattened by the low
      // angle the floor is seen from.
      if (sim.ripples.length) {
        u.lineWidth = Math.max(0.4, hair * 0.8);
        u.strokeStyle = ink.white;
        for (const r of sim.ripples) {
          // Lit by the pool it is in: brightest near the foot.
          const lit = clamp(1.15 - Math.abs(r.x - (baseX - 24)) / 64, 0.15, 1) * clamp(T[0].glow + T[3].glow, 0.2, 1.4);
          for (let ring = 0; ring < 2; ring++) {
            const lag = ring * 0.16;
            const a = rippleAlpha(r, lag) * lit * 0.5 * fade;
            if (a < 0.02) continue;
            const rad = rippleRadius(r, lag);
            u.globalAlpha = a;
            u.beginPath();
            u.ellipse(r.x, r.y, rad, Math.min(rad * 0.26, 130 - r.y - 0.3), 0, 0, TAU);
            u.stroke();
          }
        }
      }
      u.restore();

      // --- over the worm: the tubes themselves ---
      const o = host.over;
      o.save();
      o.lineCap = "round";
      o.lineJoin = "round";
      // Too small for a rim to be more than a smudge: thin the layers out.
      const fine = k >= 1.4;

      // The gas inside each section: a soft hot middle, so a bead reads as a
      // lit volume and a pulse as light swelling inside the glass.
      o.globalCompositeOperation = "lighter";
      for (let j = 0; j < 6 && j < beads.length; j++) {
        const L = T[j].level;
        stamp(o, halo.white, lx[j] - lr[j] * 0.12, ly[j] - lr[j] * 0.12, lr[j] * 1.05, 0.07 + 0.42 * clamp(L - 0.45, 0, 1.2));
      }

      for (let j = 0; j < 6 && j < beads.length; j++) {
        const tube = T[j];
        const a0 = Math.max(0, j - 1);
        const a1 = Math.min(5, j + 1);
        const along = Math.atan2(ly[a1] - ly[a0], lx[a1] - lx[a0]);
        const span = RIM_SPAN * (1 - 0.42 * tube.black);
        const rad = Math.max(1, lr[j] - 0.5);
        const L = tube.level;
        const cold = tube.lit ? 1 - tube.warm : 0;
        // The next section up lies over this one (the head over the neck):
        // a rim stops where it goes under. Two circles `d` apart cross at the
        // angle the law of cosines gives.
        const nx = lx[j + 1] - lx[j];
        const ny = ly[j + 1] - ly[j];
        const d = Math.hypot(nx, ny) || 1;
        const over = lr[j + 1] * (j === 5 ? 0.98 : 1);
        const hidden = d >= rad + over ? 0 : Math.acos(clamp((d * d + rad * rad - over * over) / (2 * d * rad), -1, 1)) + 0.1;
        let toNext = Math.atan2(ny, nx) - along;
        toNext = along + Math.atan2(Math.sin(toNext), Math.cos(toNext));
        for (let side = -1; side <= 1; side += 2) {
          const mid = along + (side * Math.PI) / 2;
          const from = side > 0 ? Math.max(mid - span, toNext + hidden) : mid - span;
          const to = side < 0 ? Math.min(mid + span, toNext - hidden) : mid + span;
          if (to - from < 0.12) continue;
          // Neon gives all its light cold; mercury gives about half.
          const light = side < 0 ? L * uncold(tube) : L;
          o.globalCompositeOperation = "lighter";
          // The glow round the glass, then the gas, then its hot core.
          o.strokeStyle = side < 0 ? ink[RIM.left] : cold > 0.5 ? ink.lavender : ink[RIM.right];
          if (light > 0.08) {
            o.globalAlpha = clamp(0.24 * light, 0, 0.5);
            o.lineWidth = Math.max(3.4, hair * 2.6);
            o.beginPath();
            o.arc(lx[j], ly[j], rad, from, to);
            o.stroke();
          }
          o.globalAlpha = clamp(0.14 + 0.85 * light, 0, 1) * (light < 0.08 ? 0.45 : 1);
          o.lineWidth = Math.max(1.45, hair * 1.15);
          o.beginPath();
          o.arc(lx[j], ly[j], rad, from, to);
          o.stroke();
          if (light > 0.25) {
            o.strokeStyle = ink.white;
            o.globalAlpha = clamp((light - 0.25) * 1.25, 0, 0.95);
            o.lineWidth = Math.max(0.55, hair * 0.6);
            o.beginPath();
            o.arc(lx[j], ly[j], rad, from + 0.05, to - 0.05);
            o.stroke();
          }
          o.globalCompositeOperation = "source-over";
          // Striations: dark bands crawling along a starved discharge.
          if (tube.beading > 0.05 && L > 0.1 && fine) {
            o.strokeStyle = "rgb(13,11,38)";
            o.globalAlpha = 0.62 * tube.beading;
            o.lineWidth = 1.6;
            o.setLineDash([0.9, 1.5]);
            o.lineDashOffset = -f.t * 9 * side;
            o.beginPath();
            o.arc(lx[j], ly[j], rad, from, to);
            o.stroke();
            o.setLineDash([]);
          }
          // Sputtered metal on the glass at both electrodes.
          if (tube.black > 0.02) {
            o.strokeStyle = "rgb(10,8,26)";
            o.globalAlpha = 0.9 * tube.black;
            o.lineWidth = Math.max(2.6, hair * 1.7);
            o.beginPath();
            o.arc(lx[j], ly[j], rad, from - 0.34, from + 0.12);
            o.stroke();
            o.beginPath();
            o.arc(lx[j], ly[j], rad, to - 0.12, to + 0.34);
            o.stroke();
          }
        }
        // A highlight on the glass: there whether the tube is lit or not.
        if (fine) {
          o.strokeStyle = ink.white;
          o.globalAlpha = 0.22;
          o.lineWidth = Math.max(0.6, hair * 0.7);
          o.beginPath();
          o.arc(lx[j], ly[j], lr[j] * 0.6, -2.5, -1.75);
          o.stroke();
        }
      }

      // The head: one tube bent round the face, magenta into gold into cyan.
      if (headAt < 0 || f.pose.shapes[headAt]?.key !== "head") headAt = f.pose.shapes.findIndex((s) => s.key === "head");
      const hs = f.pose.shapes[headAt];
      const hl = T[HEAD].level * uncold(T[HEAD]);
      if (hs && hs.k === "path") {
        const path = new Path2D(hs.d);
        const cold = T[HEAD].lit ? 1 - T[HEAD].warm : 0;
        const g = o.createLinearGradient(head.p.x - head.r * 1.05, 0, head.p.x + head.r * 1.05, 0);
        g.addColorStop(0, ink.magenta);
        g.addColorStop(0.5, ink.gold);
        g.addColorStop(1, cold > 0.5 ? ink.lavender : ink.cyan);
        o.globalCompositeOperation = "lighter";
        o.strokeStyle = g;
        if (hl > 0.08) {
          o.globalAlpha = clamp(0.2 * hl, 0, 0.45);
          o.lineWidth = Math.max(3.6, hair * 2.6);
          o.stroke(path);
        }
        o.globalAlpha = clamp(0.14 + 0.8 * hl, 0, 1) * (hl < 0.08 ? 0.45 : 1);
        o.lineWidth = Math.max(1.5, hair * 1.15);
        o.stroke(path);
        if (hl > 0.25) {
          o.strokeStyle = ink.white;
          o.globalAlpha = clamp((hl - 0.25) * 1.1, 0, 0.9);
          o.lineWidth = Math.max(0.55, hair * 0.6);
          o.stroke(path);
        }
      }

      // The feelers are the electrodes: a bulb of gold on each tip.
      o.globalCompositeOperation = "lighter";
      for (const tip of tips) {
        const r = 4.4 + 2.4 * clamp(hl, 0, 1.6) + 5 * sim.flare;
        stamp(o, halo.gold, tip.x, tip.y, r, 0.1 + 0.66 * hl);
        if (hl > 0.3) stamp(o, halo.white, tip.x, tip.y, 1.8, clamp(hl - 0.3, 0, 0.9));
        if (sim.flare > 0) {
          // A spark standing on the tip: four points, the way a small bright
          // thing looks to an eye or a lens.
          const s = 2 + 9 * sim.flare;
          const w = Math.max(0.5, hair * 0.7);
          o.globalAlpha = clamp(sim.flare * 1.4, 0, 1);
          o.fillStyle = ink.white;
          o.fillRect(tip.x - s, tip.y - w / 2, s * 2, w);
          o.fillRect(tip.x - w / 2, tip.y - s, w, s * 2);
        }
      }

      // The arc of a touch: it jumps between the feelers and re-forks at 40 Hz.
      if (sim.arc >= 0 && tips.length === 2) {
        const life = 1 - sim.arc / 0.24;
        const jag = Math.floor(sim.arc * 40);
        const [a, b] = tips;
        const nx = -(b.y - a.y);
        const ny = b.x - a.x;
        const len = Math.hypot(nx, ny) || 1;
        for (let pass = 0; pass < 2; pass++) {
          o.strokeStyle = pass ? ink.white : ink.cyan;
          o.globalAlpha = (pass ? 0.95 : 0.5) * life;
          o.lineWidth = pass ? Math.max(0.5, hair * 0.7) : Math.max(1.9, hair * 1.8);
          o.beginPath();
          o.moveTo(a.x, a.y);
          for (let s = 1; s < 7; s++) {
            const w = s / 7;
            const off = (noise2(sim.arcSeed + s * 3.7, jag * 1.9) - 0.5) * 9 * Math.sin(Math.PI * w) - 4 * Math.sin(Math.PI * w);
            o.lineTo(lerp(a.x, b.x, w) + (nx / len) * off, lerp(a.y, b.y, w) + (ny / len) * off);
          }
          o.lineTo(b.x, b.y);
          o.stroke();
        }
      }

      // Sparks: drawn as the short streak their speed makes of them.
      if (sim.sparks.length) {
        o.lineWidth = Math.max(0.55, hair * 0.8);
        for (const s of sim.sparks) {
          const u2 = s.age / s.life;
          o.globalAlpha = (1 - u2 * u2) * fade;
          o.strokeStyle = u2 < 0.35 ? ink.white : ink.gold;
          o.beginPath();
          o.moveTo(s.x, s.y);
          o.lineTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035);
          o.stroke();
        }
      }
      o.restore();
    },
    event(e) {
      if (e === "pet") sim.pet(lastTips);
      else if (e === "glint") sim.glint(lastTips);
    },
    settled: () => !sim.moving(),
    dispose() {
      for (const g of glass) g.el?.style.removeProperty(g.prop);
    },
  };
  return fx;
};

export default neonFx;
