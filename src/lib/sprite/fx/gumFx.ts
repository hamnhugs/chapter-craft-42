import { BASE_Y, type Vec } from "../wormGeometry";
import type { Mood } from "../wormAnimator";
import { beadsOf, clamp, fxOverride, inkOf, lerp, mouthOf, smoothstep, tipsOf, type WormFx, type WormFxFactory, type WormFxFrame } from "../wormFx";
import { FLAVOR, FOIL, JUICE, freshnessAt } from "@/components/themes/fruitStripeRoomFlavor";
import { FLAVORS, STRIPE } from "@/components/themes/fruitStripeClock";

/**
 * FRUIT STRIPE — the worm is made of gum, and it blows bubbles.
 *
 * The room's law is flavour: strongest when fresh. Applied to the worm, that
 * is a creature made of striped chewing gum, and each part is driven by a
 * number the worm already had:
 *
 * 1. THE BUBBLE. While it thinks it blows a bubble from its mouth. Every
 *    thought pulse that climbs the body and reaches the neck (`swell5`) is a
 *    puff of air into it, so it grows in breaths, for as long as the thinking
 *    lasts. The membrane is a real ring of points held by its own tension and
 *    the air inside, so it lags behind the head and wobbles when the head
 *    moves. Gum film keeps its volume, so a bubble twice as wide is a quarter
 *    as thick: a small one is solid pink, a big one is pale and you can see
 *    the face through it.
 *
 *    When the answer arrives the bubble POPS, the way gum does and soap does
 *    not: the hole opens at the far side, the film pulls back in petals, the
 *    petals end up as limp ropes stuck across the face and a feeler, and then
 *    the worm reels them back in. An `oops` lets the air out instead and the
 *    skin just sags onto its chin. A pet pops it: you did that.
 *
 * 2. THE STRIPES. The five flavours are printed across the beads, at the
 *    wrapper's own angle, and turn with the body. Where the voice swells a
 *    bead the gum is stretched thinner and the print pales, so speech is a
 *    pale band travelling down the body. The room's flavour (fresh, fading,
 *    gone) sets how strong the print is; a fresh stick snaps it back and
 *    throws sugar.
 *
 * 3. THE STRETCH. When the worm stretches (a pop, a cheer) threads of gum are
 *    drawn out across the notches between beads; they thin, bead up and snap.
 *
 * 4. FOIL. A glint of the eye is answered by a glint of wrapper foil at a
 *    feeler.
 */

// --- the bubble --------------------------------------------------------------

export const BUBBLE = {
  /** Points round the membrane. Thirty-two is the fewest that still draws a
   *  smooth outline once the ring is dented. */
  n: 32,
  /** The wad it starts from, and the biggest it gets: wider than the head,
   *  which is the joke. View units (the head's radius is about 17). */
  rMin: 2.3,
  rMax: 24,
  /** Air to reach 63% of the way to full size. One second of steady thinking
   *  is about 0.7 "air", so half size comes in about 1.4 s. */
  tau: 1.4,
  /** Air per second of thinking, and extra while a thought pulse is at the
   *  neck: the bubble grows in puffs. */
  steady: 0.55,
  puff: 1.7,
  sub: 5,
  iters: 3,
  /** Wobble frequency of the far side, rad/s, for a full bubble and a small
   *  one. A balloon's wobble slows as it grows; these were set by eye. */
  wBig: 10,
  wSmall: 26,
  /** How much of its speed the film keeps each second. Gum is lossy. */
  keep: 0.055,
} as const;

/**
 * How opaque the film is at radius R. The gum's volume does not change as it
 * is blown, so thickness h falls as 1/R^2, and light through a pigmented film
 * is lost as exp(-mu*h) (Beer-Lambert). `mu` is set so a full bubble still
 * holds about a third of its colour.
 */
export function filmOpacity(R: number): number {
  const h = (6 / Math.max(R, 0.5)) ** 2;
  return 1 - Math.exp(-6.4 * h);
}

/** Radius for an amount of air: fast at first, easing to the cap. */
export function bubbleRadius(air: number): number {
  return BUBBLE.rMin + (BUBBLE.rMax - BUBBLE.rMin) * (1 - Math.exp(-Math.max(air, 0) / BUBBLE.tau));
}

export interface Bubble {
  x: Float32Array;
  y: Float32Array;
  px: Float32Array;
  py: Float32Array;
  air: number;
  /** Radius the film is being held to now (eased toward the air's radius). */
  R: number;
  /** Letting the air out (oops): the radius it had when that started. */
  sagFrom: number;
  /** Fastest point, view units per second. */
  speed: number;
}

// --- the pop -------------------------------------------------------------------

export const POP = {
  /** Nodes per rope. */
  m: 9,
  /** How fast the torn rim runs back toward the mouth, view units per second.
   *  A real gum film retracts at metres per second; at that speed the pop
   *  would be over inside one frame, so it is slowed to where the petals can
   *  be seen opening (about a quarter of a second for a full bubble). */
  rim: 190,
  /** Gum does not snap all the way back like soap: this much of each
   *  meridian is left as a limp rope. */
  left: 0.4,
  /** Seconds the ropes stay stuck before the worm reels them in, and how long
   *  the reeling takes. Sad ones hang about longer. */
  stick: 0.55,
  stickSad: 0.95,
  reel: 0.42,
  gravity: 300,
  drag: 4.5,
  maxRopes: 8,
} as const;

/** What a rope node is stuck to. */
const FREE = 0;
const ON_HEAD = 1;
const ON_TIP = 2; // + index of the feeler

export interface Rope {
  x: Float32Array;
  y: Float32Array;
  px: Float32Array;
  py: Float32Array;
  stuck: Uint8Array;
  /** Where a stuck node sits, in the head's own frame (forward, normal). */
  lx: Float32Array;
  ly: Float32Array;
  /** Rest length of one segment at the moment of the pop. */
  seg: number;
  /** 1 → 0: how much of that length is left. */
  ell: number;
  /** What it retracts to: just enough rope to reach where it sticks, with
   *  some to spare so it hangs. */
  left: number;
  age: number;
  reelAt: number;
  /** Where on the face (head frame) the free end is thrown; -1 = a feeler. */
  aimX: number;
  aimY: number;
  aimTip: number;
  /** Thickness at full length. */
  w: number;
  sad: boolean;
}

/** The comic "pop" ticks where the film first tore. */
export interface Snap {
  x: number;
  y: number;
  r: number;
  age: number;
}

export interface Crystal {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  age: number;
  life: number;
  /** Index into JUICE. */
  c: number;
  s: number;
}
export const CRYSTAL_MAX = 40;

// --- the stretch -----------------------------------------------------------------

export interface Strand {
  /** Between bead j and bead j+1 (tail first), on which side. */
  j: number;
  side: 1 | -1;
  /** Negative until its turn: the stretch runs up the body as a wave. */
  age: number;
  h0: number;
}
export const STRAND = {
  /** A thread of a viscoelastic liquid thins exponentially, h = h0*exp(-t/3λ)
   *  (elasto-capillary thinning; Entov & Hinch 1997). 3λ: */
  tau: 0.11,
  /** It breaks when it is this fraction of what it started as… */
  breakAt: 0.13,
  /** …and the two ends take this long to spring back. */
  recoil: 0.12,
  max: 10,
} as const;
export const strandBreakTime = (): number => -STRAND.tau * Math.log(STRAND.breakAt);
export const strandWidth = (s: Strand): number => s.h0 * Math.exp(-Math.max(s.age, 0) / STRAND.tau);

/** Foil glint at a feeler. */
export interface Spark {
  tip: number;
  age: number;
  life: number;
  hue: number;
}

// --- the stripes -----------------------------------------------------------------

/** How much of the print is left on a bead swollen by `swell` (-1..1). A bead
 *  that is 20% wider has its skin stretched over about 1.4x the area, and
 *  the same ink over more area is paler. */
export function stripeStrength(swell: number): number {
  return 1 - 0.85 * smoothstep(clamp(swell, 0, 1) * 1.5);
}

/** Mix two `#rrggbb` colours. */
export function mixHex(a: string, b: string, t: number): string {
  const pa = parseInt(a.slice(1), 16);
  const pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(lerp((pa >> s) & 255, (pb >> s) & 255, clamp(t, 0, 1)));
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}

/** What stale gum fades to: the colour of the gum itself, a little greyer. */
export const STALE_INK = "#D9A2B1";
/** The print on the beads, wrapper order. Melon is the worm's own pink, so it
 *  is printed as its pale tint or it would not show. */
export const STRIPE_INKS = FLAVORS.map((f) => (f.id === "melon" ? f.tint : f.ink));

/** The five stripe colours at a given freshness (1 → FLAVOR.floor). */
export function stripeInks(fresh: number): string[] {
  const gone = clamp((1 - fresh) / (1 - FLAVOR.floor), 0, 1);
  return STRIPE_INKS.map((c) => mixHex(c, STALE_INK, gone * 0.86));
}

// --- the simulation ------------------------------------------------------------

export interface GumInput {
  dt: number;
  mood: Mood;
  /** Motion budget: nothing travels once this is spent. */
  budget: number;
  reduced: boolean;
  mouth: { at: Vec; out: Vec };
  /** The drawn mouth itself, which is where popped gum is reeled back to. */
  lips: Vec;
  head: { p: Vec; forward: Vec; normal: Vec; r: number };
  tips: Vec[];
  breath: number;
  /** 0..1 while thinking. */
  think: number;
  /** The thought pulse at the neck, 0..1. */
  neck: number;
  /** Keep a full bubble whatever the mood (for looking at it). */
  pin?: boolean;
}

export class GumSim {
  bubble: Bubble | null = null;
  ropes: Rope[] = [];
  /** Seconds since the pop, while the torn film is still showing. */
  filmAge = -1;
  filmOp = 0;
  snaps: Snap[] = [];
  crystals: Crystal[] = [];
  strands: Strand[] = [];
  sparks: Spark[] = [];
  private lastMood: Mood | null = null;
  private live = false;
  /** A bubble was blown for this stretch of thinking and has gone. */
  private spent = false;

  constructor(private rand: () => number) {}

  // .. the bubble ..

  private centre(i: GumInput, R: number): Vec {
    // Hung from the mouth along the way breath leaves, and a big one sags.
    const b = this.bubble;
    const droop = b && b.sagFrom > 0 ? 0.03 : 0.008;
    return { x: i.mouth.at.x + i.mouth.out.x * R * 0.92, y: i.mouth.at.y + i.mouth.out.y * R * 0.92 + droop * R * R };
  }

  private blow(i: GumInput, air: number) {
    const n = BUBBLE.n;
    const b: Bubble = { x: new Float32Array(n), y: new Float32Array(n), px: new Float32Array(n), py: new Float32Array(n), air, R: bubbleRadius(air), sagFrom: 0, speed: 0 };
    this.bubble = b;
    this.rest(i);
  }

  /** Put the ring exactly where it would hang at rest. */
  private rest(i: GumInput) {
    const b = this.bubble;
    if (!b) return;
    const c = this.centre(i, b.R);
    for (let k = 0; k < BUBBLE.n; k++) {
      const a = (Math.PI * 2 * k) / BUBBLE.n;
      const ex = -i.mouth.out.x * Math.cos(a) + i.mouth.out.y * Math.sin(a);
      const ey = -i.mouth.out.y * Math.cos(a) - i.mouth.out.x * Math.sin(a);
      b.x[k] = b.px[k] = c.x + ex * b.R;
      b.y[k] = b.py[k] = c.y + ey * b.R;
    }
    b.speed = 0;
  }

  private stepBubble(i: GumInput) {
    const b = this.bubble;
    if (!b) return;
    const n = BUBBLE.n;
    if (b.sagFrom > 0) {
      // The air goes out of it: faster at first, like any leak.
      b.R = Math.max(BUBBLE.rMin, b.R * Math.exp(-5.5 * i.dt));
    } else {
      if (!i.pin) b.air += i.dt * i.think * (BUBBLE.steady + BUBBLE.puff * clamp(i.neck, 0, 1));
      const want = bubbleRadius(b.air) * (1 + 0.022 * i.breath * i.budget);
      b.R += (want - b.R) * clamp(i.dt * 9, 0, 1);
    }
    const R = b.R;
    const c = this.centre(i, R);
    const h = i.dt / BUBBLE.sub;
    if (h <= 0) return;
    const big = clamp((R - 6) / (BUBBLE.rMax - 6), 0, 1);
    const wFar = lerp(BUBBLE.wSmall, BUBBLE.wBig, big) * (b.sagFrom > 0 ? 0.55 : 1);
    // As the budget runs out the wobble is damped away, so it stops by
    // coming to rest and not by being frozen mid-swing.
    const keep = Math.pow(BUBBLE.keep * smoothstep(i.budget * 2.5), h);
    const edge = 2 * R * Math.sin(Math.PI / n);
    const areaWant = 0.5 * n * R * R * Math.sin((Math.PI * 2) / n);
    const ox = i.mouth.out.x;
    const oy = i.mouth.out.y;
    for (let s = 0; s < BUBBLE.sub; s++) {
      for (let k = 0; k < n; k++) {
        const vx = (b.x[k] - b.px[k]) * keep;
        const vy = (b.y[k] - b.py[k]) * keep;
        b.px[k] = b.x[k];
        b.py[k] = b.y[k];
        b.x[k] += vx;
        b.y[k] += vy;
      }
      for (let it = 0; it < BUBBLE.iters; it++) {
        // Tension: each stretch of film wants its share of the outline.
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n;
          const dx = b.x[j] - b.x[k];
          const dy = b.y[j] - b.y[k];
          const d = Math.hypot(dx, dy) || 1e-6;
          const f = (0.5 * 0.4 * (d - edge)) / d;
          b.x[k] += dx * f;
          b.y[k] += dy * f;
          b.x[j] -= dx * f;
          b.y[j] -= dy * f;
        }
        // Pressure: the air inside keeps its area, pushing every point out
        // (or in) along the outline's normal by the same amount.
        let area = 0;
        let per = 0;
        for (let k = 0; k < n; k++) {
          const j = (k + 1) % n;
          area += b.x[k] * b.y[j] - b.x[j] * b.y[k];
          per += Math.hypot(b.x[j] - b.x[k], b.y[j] - b.y[k]);
        }
        area *= 0.5;
        const sign = area < 0 ? -1 : 1;
        const push = clamp((0.6 * (areaWant - Math.abs(area))) / Math.max(per, 1e-3), -R, R);
        for (let k = 0; k < n; k++) {
          const a = (k + n - 1) % n;
          const j = (k + 1) % n;
          const tx = b.x[j] - b.x[a];
          const ty = b.y[j] - b.y[a];
          const d = Math.hypot(tx, ty) || 1e-6;
          b.x[k] += ((sign * ty) / d) * push;
          b.y[k] += ((-sign * tx) / d) * push;
        }
      }
      // The mouth holds it: rigidly at the lips, more and more loosely round
      // to the far side, which is what lets the far side lag and swing.
      for (let k = 0; k < n; k++) {
        const a = (Math.PI * 2 * k) / n;
        const far = Math.min(k, n - k) / (n / 2);
        const ex = -ox * Math.cos(a) + oy * Math.sin(a);
        const ey = -oy * Math.cos(a) - ox * Math.sin(a);
        const w = far < 0.07 ? 1 : Math.min(1, (lerp(70, wFar, smoothstep(far * 1.5)) * h) ** 2);
        b.x[k] += (c.x + ex * R - b.x[k]) * w;
        b.y[k] += (c.y + ey * R - b.y[k]) * w;
      }
    }
    let top = 0;
    for (let k = 0; k < n; k++) top = Math.max(top, Math.hypot(b.x[k] - b.px[k], b.y[k] - b.py[k]) / h);
    b.speed = top;
  }

  /** Centre and mean radius of the ring as it is now. */
  shape(): { x: number; y: number; r: number } | null {
    const b = this.bubble;
    if (!b) return null;
    let x = 0;
    let y = 0;
    for (let k = 0; k < BUBBLE.n; k++) {
      x += b.x[k];
      y += b.y[k];
    }
    x /= BUBBLE.n;
    y /= BUBBLE.n;
    let r = 0;
    for (let k = 0; k < BUBBLE.n; k++) r += Math.hypot(b.x[k] - x, b.y[k] - y);
    return { x, y, r: r / BUBBLE.n };
  }

  // .. the pop ..

  /**
   * The film tears at the point furthest from the mouth and comes back as
   * ropes. Each rope starts as one meridian of the bubble, mouth to far side:
   * seen from the side a meridian is half an ellipse, flatter the nearer it
   * runs to the middle. `how`: the answer came, a finger did it, or it was
   * let down (sad: no bang, no sugar, and it hangs about).
   */
  pop(i: GumInput, how: "answer" | "pet" | "sad") {
    const b = this.bubble;
    const sh = this.shape();
    if (!b || !sh) return;
    this.bubble = null;
    this.spent = true;
    const R = sh.r;
    // Too small to tear: it is just sucked back in.
    if (R < 4.5) return;
    const m0 = i.mouth.at;
    let ax = sh.x - m0.x;
    let ay = sh.y - m0.y;
    const al = Math.hypot(ax, ay) || 1;
    ax /= al;
    ay /= al;
    const bx = -ay;
    const by = ax;
    const sad = how === "sad";
    const count = sad ? 3 : 5 + Math.floor(this.rand() * 3);
    // Where each free end is thrown, as fractions of the head's radius in
    // screen directions from its centre: over the brow, an eye, a cheek, the
    // chin. The first goes for a feeler. (Sad ones are not thrown anywhere:
    // they just hang from the lip.)
    const aims: [number, number][] = sad
      ? [[0, 0], [0, 0], [0, 0]]
      : [[0, 0], [-0.5, -0.72], [0.12, -0.42], [0.62, -0.08], [0.3, 0.5], [-0.25, 0.72], [-0.75, 0.1], [0.5, -0.6]];
    const cvx = (b.x[BUBBLE.n / 2] - b.px[BUBBLE.n / 2]) / Math.max(i.dt / BUBBLE.sub, 1e-3);
    const cvy = (b.y[BUBBLE.n / 2] - b.py[BUBBLE.n / 2]) / Math.max(i.dt / BUBBLE.sub, 1e-3);
    const h = 1 / 180;
    this.ropes.length = 0;
    for (let k = 0; k < count && k < POP.maxRopes; k++) {
      // -1 (the upper outline) … +1 (the lower), a little uneven.
      const s = clamp(-1 + (2 * k) / (count - 1) + (this.rand() - 0.5) * 0.16, -1, 1);
      const rope: Rope = {
        x: new Float32Array(POP.m), y: new Float32Array(POP.m), px: new Float32Array(POP.m), py: new Float32Array(POP.m),
        stuck: new Uint8Array(POP.m), lx: new Float32Array(POP.m), ly: new Float32Array(POP.m),
        seg: 0, ell: 1, left: POP.left, age: 0,
        reelAt: (sad ? POP.stickSad : POP.stick) + this.rand() * 0.14,
        aimX: 0, aimY: 0, aimTip: -1,
        w: 0.95 + 0.35 * this.rand(),
        sad,
      };
      // Upper meridians go up the face, lower ones down it.
      const upper = by > 0 ? k : count - 1 - k;
      const aim = aims[sad ? k : upper % aims.length];
      if (!sad && upper === 0 && i.tips.length > 0) rope.aimTip = 0;
      // Screen offset → the head's own frame, so the rope rides the head.
      const wx = aim[0] * i.head.r;
      const wy = aim[1] * i.head.r;
      rope.aimX = wx * i.head.forward.x + wy * i.head.forward.y;
      rope.aimY = wx * i.head.normal.x + wy * i.head.normal.y;
      let len = 0;
      for (let j = 0; j < POP.m; j++) {
        const th = (Math.PI * j) / (POP.m - 1);
        const along = R * (1 - Math.cos(th));
        const across = R * Math.sin(th) * s;
        rope.x[j] = m0.x + ax * along + bx * across;
        rope.y[j] = m0.y + ay * along + by * across;
        // The film's own motion, plus the slap back toward the face as the
        // air leaves — more the further out the node is.
        const u = (j / (POP.m - 1)) ** 2;
        const kick = sad ? 0 : 1;
        const vx = cvx * u + kick * u * (-ax * 70 + bx * s * 95);
        const vy = cvy * u + kick * u * (-ay * 70 + by * s * 95 - 40);
        rope.px[j] = rope.x[j] - vx * h;
        rope.py[j] = rope.y[j] - vy * h;
        if (j > 0) len += Math.hypot(rope.x[j] - rope.x[j - 1], rope.y[j] - rope.y[j - 1]);
      }
      rope.seg = len / (POP.m - 1);
      const tgt = rope.aimTip >= 0 ? i.tips[rope.aimTip] : { x: i.head.p.x + wx, y: i.head.p.y + wy };
      rope.left = sad
        ? clamp((7 + 3.5 * k + 3 * this.rand()) / Math.max(len, 1), 0.16, 0.75)
        : clamp((1.22 * Math.hypot(tgt.x - m0.x, tgt.y - m0.y)) / Math.max(len, 1), 0.16, 0.75);
      this.ropes.push(rope);
    }
    this.filmAge = 0;
    this.filmOp = filmOpacity(R);
    if (!sad) {
      this.snaps.push({ x: m0.x + ax * R * 2, y: m0.y + ay * R * 2, r: R, age: 0 });
      if (this.snaps.length > 3) this.snaps.shift();
      this.sugar(sh.x, sh.y, how === "pet" ? 14 : 9, 60 + R * 4, R * 0.5);
    }
  }

  private stepRopes(i: GumInput) {
    if (this.filmAge >= 0) {
      this.filmAge += i.dt;
      if (this.ropes.length === 0) this.filmAge = -1;
    }
    const SUB = 3;
    const h = i.dt / SUB;
    const f = i.head.forward;
    const nr = i.head.normal;
    const hp = i.head.p;
    const m0 = i.lips;
    const last = POP.m - 1;
    for (let q = this.ropes.length - 1; q >= 0; q--) {
      const r = this.ropes[q];
      r.age += i.dt;
      const full = r.seg * last;
      const reeling = r.age >= r.reelAt;
      if (!reeling) {
        // The torn rim runs back at a fixed speed until the gum has given
        // back all the stretch it is going to.
        r.ell = Math.max(r.left, 1 - (POP.rim * (r.sad ? 0.5 : 1) * r.age * (r.age / (r.age + 0.04))) / full);
      } else {
        r.ell -= (i.dt * r.left) / POP.reel;
      }
      if (r.ell <= 0.03 || !this.live) {
        this.ropes.splice(q, 1);
        continue;
      }
      const rest = r.seg * r.ell;
      // Where its free end is going: a feeler, or its mark on the face.
      let tx = 0;
      let ty = 0;
      if (r.aimTip >= 0 && i.tips[r.aimTip]) {
        tx = i.tips[r.aimTip].x;
        ty = i.tips[r.aimTip].y;
      } else {
        tx = hp.x + f.x * r.aimX + nr.x * r.aimY;
        ty = hp.y + f.y * r.aimX + nr.y * r.aimY;
      }
      // The slap: as the air leaves, the film is thrown back at the face.
      const throwing = !reeling && !r.sad && r.age > 0.06 && r.stuck[last] === FREE;
      const pull = 420;
      for (let s = 0; s < SUB && h > 0; s++) {
        const keep = Math.exp(-(throwing ? POP.drag * 2.2 : POP.drag) * h);
        for (let j = 1; j <= last; j++) {
          if (r.stuck[j] !== FREE) {
            const tip = r.stuck[j] - ON_TIP;
            if (tip >= 0 && i.tips[tip]) {
              r.x[j] = i.tips[tip].x;
              r.y[j] = i.tips[tip].y;
            } else {
              r.x[j] = hp.x + f.x * r.lx[j] + nr.x * r.ly[j];
              r.y[j] = hp.y + f.y * r.lx[j] + nr.y * r.ly[j];
            }
            r.px[j] = r.x[j];
            r.py[j] = r.y[j];
            continue;
          }
          let vx = (r.x[j] - r.px[j]) * keep;
          let vy = (r.y[j] - r.py[j]) * keep + POP.gravity * h * h;
          if (throwing) {
            const u = j / last;
            vx += (m0.x + (tx - m0.x) * u - r.x[j]) * pull * u * h * h;
            vy += (m0.y + (ty - m0.y) * u - r.y[j]) * pull * u * h * h - POP.gravity * 0.8 * h * h;
          }
          r.px[j] = r.x[j];
          r.py[j] = r.y[j];
          r.x[j] += vx;
          r.y[j] += vy;
        }
        r.x[0] = r.px[0] = m0.x;
        r.y[0] = r.py[0] = m0.y;
        for (let it = 0; it < 4; it++) {
          for (let j = 0; j < last; j++) {
            const dx = r.x[j + 1] - r.x[j];
            const dy = r.y[j + 1] - r.y[j];
            const d = Math.hypot(dx, dy) || 1e-6;
            // A rope pulls and does not push — except while the gum itself
            // is shortening (the rim running back, the worm reeling in).
            if (d < rest && !reeling && r.ell <= r.left) continue;
            const a = j === 0 || r.stuck[j] !== FREE ? 0 : 1;
            const c = r.stuck[j + 1] !== FREE ? 0 : 1;
            if (a + c === 0) continue;
            const k2 = (d - rest) / d / (a + c);
            r.x[j] += dx * k2 * a;
            r.y[j] += dy * k2 * a;
            r.x[j + 1] -= dx * k2 * c;
            r.y[j + 1] -= dy * k2 * c;
          }
        }
      }
      if (!reeling && !r.sad && r.stuck[last] === FREE && r.age > 0.08) {
        // Gum sticks to what it lands on. Only the end catches; the rest of
        // the rope hangs from it, which is the drape.
        const miss = Math.hypot(r.x[last] - tx, r.y[last] - ty);
        if (miss < 2.6 || (r.age > 0.4 && miss < 9)) {
          if (r.aimTip >= 0 && i.tips[r.aimTip]) r.stuck[last] = ON_TIP + r.aimTip;
          else {
            const dx = r.x[last] - hp.x;
            const dy = r.y[last] - hp.y;
            r.stuck[last] = ON_HEAD;
            r.lx[last] = dx * f.x + dy * f.y;
            r.ly[last] = dx * nr.x + dy * nr.y;
          }
        }
      } else if (reeling && r.age > r.reelAt + 0.05) {
        // Peeled off as the worm pulls.
        r.stuck[last] = FREE;
      }
    }
  }

  // .. sugar, strands, foil ..

  /** A burst of sugar crystals, up and out, then gravity. */
  sugar(x: number, y: number, n: number, speed: number, spread: number) {
    for (let k = 0; k < n; k++) {
      if (this.crystals.length >= CRYSTAL_MAX) this.crystals.shift();
      const a = -Math.PI * (0.08 + 0.84 * this.rand());
      const v = speed * (0.45 + 0.75 * this.rand());
      this.crystals.push({
        x: x + (this.rand() - 0.5) * spread, y: y + (this.rand() - 0.5) * spread,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20,
        rot: this.rand() * 6.3, vr: (this.rand() - 0.5) * 18,
        age: 0, life: 0.5 + this.rand() * 0.4,
        c: k % JUICE.length, s: 0.9 + this.rand() * 0.9,
      });
    }
  }

  /** The worm stretched: draw threads out across the notches, tail first. */
  stretch(strength: number) {
    if (!this.live) return;
    this.strands.length = 0;
    for (let j = 0; j < 5; j++) {
      for (const side of [1, -1] as const) {
        if (this.strands.length >= STRAND.max || this.rand() > 0.55 + 0.45 * strength) continue;
        this.strands.push({ j, side, age: -j * 0.035 - this.rand() * 0.03, h0: (1.5 + 0.7 * this.rand()) * clamp(strength, 0.6, 1.1) });
      }
    }
  }

  glint(tip: number) {
    if (!this.live) return;
    if (this.sparks.length >= 4) this.sparks.shift();
    this.sparks.push({ tip, age: 0, life: 0.55, hue: Math.floor(this.rand() * FOIL.light.hues.length) });
  }

  /** A finger. If there is a bubble, that is the end of it. */
  pet(i: GumInput): boolean {
    if (!this.bubble || !this.live) return false;
    this.pop(i, "pet");
    return true;
  }

  step(i: GumInput) {
    const live = !i.reduced && i.budget > 0.02;
    this.live = live;
    const thinking = i.mood === "think" || !!i.pin;
    if (!thinking) this.spent = false;

    if (i.reduced) {
      // Still means still: the drawing shows a fixed bubble by itself.
      this.bubble = null;
    } else if (this.bubble) {
      if (!thinking) {
        if (!live) this.bubble = null;
        else if (i.mood === "oops") {
          if (this.bubble.sagFrom === 0) this.bubble.sagFrom = this.bubble.R;
        } else this.pop(i, "answer");
      }
    } else if (thinking && live && !this.spent && this.ropes.length === 0) {
      this.blow(i, i.pin ? 9 : 0);
    }

    const b = this.bubble;
    if (b) {
      if (live) {
        this.stepBubble(i);
        if (b.sagFrom > 0 && b.R < Math.max(5, b.sagFrom * 0.5)) this.pop(i, "sad");
      } else {
        // Out of budget with the thinking still going on: hold perfectly
        // still. A still bubble is fine; a wobbling one is a loop.
        for (let k = 0; k < BUBBLE.n; k++) {
          b.px[k] = b.x[k];
          b.py[k] = b.y[k];
        }
        b.speed = 0;
      }
    }

    if (i.mood !== this.lastMood) {
      if (i.mood === "cheer" && this.lastMood !== null) this.stretch(1);
      this.lastMood = i.mood;
    }

    this.stepRopes(i);

    for (let k = this.snaps.length - 1; k >= 0; k--) {
      this.snaps[k].age += i.dt;
      if (this.snaps[k].age > SNAP_SHOWS || !live) this.snaps.splice(k, 1);
    }
    for (let k = this.crystals.length - 1; k >= 0; k--) {
      const c = this.crystals[k];
      c.age += i.dt;
      if (c.age >= c.life || !live) {
        this.crystals.splice(k, 1);
        continue;
      }
      const drag = Math.exp(-2.4 * i.dt);
      c.vx *= drag;
      c.vy = c.vy * drag + 330 * i.dt;
      c.x += c.vx * i.dt;
      c.y += c.vy * i.dt;
      c.rot += c.vr * i.dt;
    }
    const end = strandBreakTime() + STRAND.recoil;
    for (let k = this.strands.length - 1; k >= 0; k--) {
      const s = this.strands[k];
      s.age += i.dt;
      if (s.age > end || !live) this.strands.splice(k, 1);
    }
    for (let k = this.sparks.length - 1; k >= 0; k--) {
      const s = this.sparks[k];
      s.age += i.dt;
      if (s.age > s.life || !live) this.sparks.splice(k, 1);
    }
  }

  moving(): boolean {
    return (
      (this.live && this.bubble !== null && (this.bubble.speed > 0.4 || this.bubble.sagFrom > 0)) ||
      this.ropes.length > 0 || this.snaps.length > 0 || this.crystals.length > 0 || this.strands.length > 0 || this.sparks.length > 0
    );
  }
}

/** Seconds the torn film and the pop ticks stay on screen. */
export const FILM_SHOWS = 0.34;
export const SNAP_SHOWS = 0.2;

// --- the drawing -----------------------------------------------------------------

/** A soft white disc, baked once: the bubble's second, diffuse highlight and
 *  its tinted shadow. (No canvas filter in Safari; stamping is free.) */
function softSprite(rgb: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 48;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(24, 24, 0, 24, 24, 24);
  grad.addColorStop(0, `rgba(${rgb},1)`);
  grad.addColorStop(0.45, `rgba(${rgb},0.5)`);
  grad.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, 48, 48);
  return c;
}

/** Bubble-gum pink: the worm's own body colour blown thin. Light where the
 *  film faces you, deeper at the rim where you look through it edge-on. */
const GUM = { light: "255,200,220", base: "246,134,172", rim: "214,78,126", deep: "#C4476F", chewed: "255,186,210" } as const;

/** A smooth closed outline through a ring of points (midpoint quadratics). */
function ringPath(ctx: CanvasRenderingContext2D, x: Float32Array, y: Float32Array, n: number) {
  ctx.beginPath();
  ctx.moveTo((x[n - 1] + x[0]) / 2, (y[n - 1] + y[0]) / 2);
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    ctx.quadraticCurveTo(x[k], y[k], (x[k] + x[j]) / 2, (y[k] + y[j]) / 2);
  }
  ctx.closePath();
}

const gumFx: WormFxFactory = (host) => {
  const sim = new GumSim(host.rng);
  const softWhite = softSprite("255,255,255");
  const softPink = softSprite("226,96,140");
  const pinned = fxOverride();
  const forceStill = pinned === "still";
  const bodyInk = inkOf(host.svg, "--worm-body", "#EA7596");
  const darkInk = inkOf(host.svg, "--worm-dark", "#D2567B");

  // --- the room's flavour: read, never written ---
  let room: HTMLElement | null = null;
  let watch: MutationObserver | null = null;
  let lookedAt = -Infinity;
  let fadingSince = 0;
  let lastPhase = "fresh";
  /** Freshness shown now, and the stripe colours for it. */
  let fresh = 1;
  let inks = stripeInks(1);
  let inksFor = 1;
  let nextTick = 0;

  const findRoom = () => {
    const now = performance.now();
    if ((room && room.isConnected) || now - lookedAt < 1500) return;
    lookedAt = now;
    watch?.disconnect();
    room = typeof document !== "undefined" ? document.querySelector<HTMLElement>(".fsr") : null;
    if (room && typeof MutationObserver !== "undefined") {
      // The phase changes while the worm is asleep in its corner: wake it for
      // the one frame that repaints the stripes.
      watch = new MutationObserver(() => host.wake());
      watch.observe(room, { attributes: true, attributeFilter: ["data-flavor"] });
    }
  };

  /** Where the flavour should be now, 1 → FLAVOR.floor. */
  const flavourNow = (): number => {
    if (pinned === "stale") return FLAVOR.floor;
    if (pinned === "fresh") return 1;
    findRoom();
    const phase = room?.dataset.flavor ?? "fresh";
    if (phase !== lastPhase) {
      if (phase === "fading") fadingSince = performance.now();
      lastPhase = phase;
    }
    if (phase === "gone") return FLAVOR.floor;
    if (phase === "fading") return freshnessAt(FLAVOR.hold + (performance.now() - fadingSince));
    return 1;
  };

  // Scratch for the reduced-motion bubble: a plain ring, never simulated.
  const stillX = new Float32Array(BUBBLE.n);
  const stillY = new Float32Array(BUBBLE.n);

  /** The bubble itself, from a ring of points. */
  const drawBubble = (ctx: CanvasRenderingContext2D, x: Float32Array, y: Float32Array, mouth: Vec, breathing: number) => {
    const n = BUBBLE.n;
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < n; k++) {
      cx += x[k];
      cy += y[k];
    }
    cx /= n;
    cy /= n;
    let R = 0;
    for (let k = 0; k < n; k++) R += Math.hypot(x[k] - cx, y[k] - cy);
    R /= n;
    const op = filmOpacity(R);
    const k1 = host.scale();
    const hair = 1 / k1;

    ctx.save();
    ringPath(ctx, x, y, n);
    // Face-on the film is at its thinnest; toward the outline you look
    // through more and more of it, so it deepens and closes up.
    const g = ctx.createRadialGradient(cx - R * 0.28, cy - R * 0.32, R * 0.05, cx, cy, R * 1.03);
    g.addColorStop(0, `rgba(${GUM.light},${(op * 0.62).toFixed(3)})`);
    g.addColorStop(0.5, `rgba(${GUM.base},${(op * 0.8).toFixed(3)})`);
    g.addColorStop(0.84, `rgba(${GUM.base},${Math.min(1, op * 1.05).toFixed(3)})`);
    g.addColorStop(1, `rgba(${GUM.rim},${Math.min(1, op * 1.3 + 0.22).toFixed(3)})`);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.clip();
    // The gum's stripes, stretched: lines of latitude round the axis the
    // bubble was blown along. They widen with the bubble and pale with it.
    if (R > 4) {
      let ax = cx - mouth.x;
      let ay = cy - mouth.y;
      const al = Math.hypot(ax, ay) || 1;
      ax /= al;
      ay /= al;
      const rot = Math.atan2(ax, -ay);
      // Blown gum is not an even film: it is thick where it leaves the wad
      // and thinnest at the far side, so the colour gathers toward the mouth.
      const lg = ctx.createLinearGradient(mouth.x, mouth.y, cx + ax * R * 0.45, cy + ay * R * 0.45);
      lg.addColorStop(0, `rgba(${GUM.rim},${(0.5 + 0.3 * op).toFixed(3)})`);
      lg.addColorStop(0.3, `rgba(${GUM.base},${(0.3 + 0.25 * op).toFixed(3)})`);
      lg.addColorStop(1, `rgba(${GUM.base},0)`);
      ctx.fillStyle = lg;
      ctx.fillRect(cx - R * 1.3, cy - R * 1.3, R * 2.6, R * 2.6);
      ctx.lineWidth = Math.max(hair, R * 0.085);
      for (let s = 0; s < 5; s++) {
        const th = 0.62 + s * 0.47;
        const half = R * Math.sin(th) * 1.02;
        const a = (0.1 + 0.5 * op * op) * clamp((fresh - FLAVOR.floor) / (1 - FLAVOR.floor) + 0.25, 0, 1);
        ctx.globalAlpha = a;
        ctx.strokeStyle = inks[s];
        ctx.beginPath();
        ctx.ellipse(cx - ax * R * Math.cos(th), cy - ay * R * Math.cos(th), half, half * 0.3, rot, 0, Math.PI);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }
    // Light pooled on the far wall, low and away from the lamp.
    if (R > 3) {
      ctx.globalAlpha = 0.2 + 0.25 * (1 - op);
      ctx.drawImage(softWhite, cx + R * 0.02, cy + R * 0.08, R * 0.9, R * 0.9);
      ctx.globalAlpha = 1;
    }
    // The rim: the film seen edge-on, drawn inside the clip so it is half
    // its nominal width and never spills.
    ringPath(ctx, x, y, n);
    ctx.strokeStyle = `rgba(${GUM.rim},${(0.5 + 0.4 * op).toFixed(3)})`;
    ctx.lineWidth = Math.max(hair * 2, 1.1 + R * 0.03);
    ctx.stroke();
    ctx.restore();

    // The lamp: a crisp crescent up and to the left, and its little echo.
    const lit = 0.9 * (1 + 0.06 * breathing);
    ctx.fillStyle = "#fff";
    if (R * k1 > 5) {
      const a0 = Math.PI * 1.06;
      const a1 = Math.PI * 1.44;
      const rr = R * 0.78;
      ctx.globalAlpha = lit;
      ctx.beginPath();
      ctx.arc(cx, cy, rr, a0, a1);
      ctx.arc(cx + R * 0.1, cy + R * 0.1, rr, a1 - 0.07, a0 + 0.07, true);
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = lit * 0.8;
      ctx.beginPath();
      ctx.arc(cx + R * 0.02, cy - R * 0.72, Math.max(hair * 0.6, R * 0.05), 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.globalAlpha = lit;
      ctx.beginPath();
      ctx.arc(cx - R * 0.35, cy - R * 0.38, Math.max(hair * 0.5, R * 0.22), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    return { cx, cy, R, op };
  };

  /** The wad at the lips that everything is attached to. */
  const drawWad = (ctx: CanvasRenderingContext2D, at: Vec, r: number) => {
    ctx.fillStyle = GUM.deep;
    ctx.beginPath();
    ctx.arc(at.x, at.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = `rgb(${GUM.base})`;
    ctx.beginPath();
    ctx.arc(at.x - r * 0.12, at.y - r * 0.14, r * 0.72, 0, Math.PI * 2);
    ctx.fill();
  };

  const ropePath = (ctx: CanvasRenderingContext2D, r: Rope) => {
    const m = POP.m;
    ctx.beginPath();
    ctx.moveTo(r.x[0], r.y[0]);
    for (let j = 1; j < m - 1; j++) ctx.quadraticCurveTo(r.x[j], r.y[j], (r.x[j] + r.x[j + 1]) / 2, (r.y[j] + r.y[j + 1]) / 2);
    ctx.lineTo(r.x[m - 1], r.y[m - 1]);
  };

  const drawPop = (ctx: CanvasRenderingContext2D, mouth: Vec) => {
    const hair = 1 / host.scale();
    // The torn film. It splits along tears that run in from the far side, so
    // each rope carries a petal of film that narrows onto it as the gum
    // gathers: the petals BECOME the ropes, in about a third of a second.
    const nr = sim.ropes.length;
    // (Let down instead of popped, it takes twice as long about it.)
    const shows = FILM_SHOWS * (sim.ropes[0]?.sad ? 2.2 : 1);
    if (sim.filmAge >= 0 && sim.filmAge < shows && nr > 1) {
      const u = sim.filmAge / shows;
      const open = smoothstep(u * 1.15);
      // Thicker as it shrinks, so more opaque — until it is rope.
      const a = clamp(sim.filmOp * 0.7 + 0.3 + 0.4 * u, 0, 0.96) * (1 - smoothstep((u - 0.7) / 0.3));
      ctx.fillStyle = `rgba(${GUM.base},${a.toFixed(3)})`;
      ctx.strokeStyle = `rgba(${GUM.rim},${a.toFixed(3)})`;
      ctx.lineWidth = Math.max(hair, 0.55);
      ctx.lineJoin = "round";
      const m = POP.m;
      for (let q = 0; q < nr; q++) {
        const r = sim.ropes[q];
        const l = sim.ropes[Math.max(0, q - 1)];
        const g = sim.ropes[Math.min(nr - 1, q + 1)];
        ctx.beginPath();
        ctx.moveTo(r.x[0], r.y[0]);
        for (let pass = 0; pass < 2; pass++) {
          const side = pass === 0 ? l : g;
          for (let w = 1; w < m; w++) {
            const j = pass === 0 ? w : m - 1 - w;
            if (j < 1) continue;
            // The tear is widest at the far end and has not reached the mouth.
            const t = j === m - 1 ? 1 : clamp(open * (0.25 + 1.5 * (j / (m - 1)) ** 1.3), 0, 1);
            const hx = (r.x[j] + side.x[j]) / 2;
            const hy = (r.y[j] + side.y[j]) / 2;
            ctx.lineTo(lerp(hx, r.x[j], t), lerp(hy, r.y[j], t));
          }
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    if (nr === 0) return;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    // At the size it ships seven ropes are a scribble: draw every other one.
    const skip = host.scale() < 0.85 && nr > 4 ? 2 : 1;
    for (let q = 0; q < nr; q += skip) {
      const r = sim.ropes[q];
      // Volume again: a rope that has shortened is a fatter rope.
      const w = Math.max(hair * 1.2, r.w / Math.sqrt(Math.max(r.ell, 0.12)));
      const fadeIn = smoothstep((r.age - 0.04) / 0.14);
      ropePath(ctx, r);
      ctx.globalAlpha = fadeIn;
      ctx.strokeStyle = GUM.deep;
      ctx.lineWidth = w + Math.max(hair, 0.5);
      ctx.stroke();
      ctx.strokeStyle = `rgb(${GUM.chewed})`;
      ctx.lineWidth = w * 0.66;
      ctx.stroke();
      // Where it caught, it is pressed flat into a little splat.
      for (let j = 2; j < POP.m; j++) {
        if (j !== POP.m - 1) continue;
        const pr = (r.stuck[j] === FREE ? 0.7 : 1.05) * w;
        ctx.fillStyle = GUM.deep;
        ctx.beginPath();
        ctx.arc(r.x[j], r.y[j], pr + Math.max(hair * 0.5, 0.25), 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = `rgb(${GUM.chewed})`;
        ctx.beginPath();
        ctx.arc(r.x[j] - pr * 0.1, r.y[j] - pr * 0.12, pr * 0.72, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    drawWad(ctx, mouth, 2.1);
  };

  /** The print on the beads. Each bead is clipped to the part of it you can
   *  see: beads are painted tail first, so each is hidden by the ones after
   *  it and by the head. */
  const drawStripes = (ctx: CanvasRenderingContext2D, f: WormFxFrame) => {
    const beads = beadsOf(f.pose);
    if (beads.length < 2) return;
    const k1 = host.scale();
    const hair = 1 / k1;
    // What can be read at this size: five stripes on the big worm, two bold
    // ones at the size it ships.
    const count = k1 >= 1.5 ? 5 : k1 >= 0.85 ? 3 : 2;
    const swell = [f.p.swell0, f.p.swell1, f.p.swell2, f.p.swell3, f.p.swell4, f.p.swell5];
    let head: Path2D | null = null;
    for (const s of f.pose.shapes) {
      if (s.key !== "head" || s.k !== "path") continue;
      head = new Path2D();
      head.rect(-200, -200, 500, 500);
      head.addPath(new Path2D(s.d));
    }
    const outside = beads.map((b) => {
      const p = new Path2D();
      p.rect(-200, -200, 500, 500);
      p.moveTo(b.x + b.r, b.y);
      p.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      return p;
    });
    const tilt = ((STRIPE.angle - 90) * Math.PI) / 180;
    const dull = clamp((fresh - FLAVOR.floor) / (1 - FLAVOR.floor), 0, 1);
    for (let j = 0; j < beads.length; j++) {
      const b = beads[j];
      const r = b.r - Math.max(0.55, hair * 0.8);
      if (r * k1 < 1.6) continue;
      const a0 = beads[Math.max(0, j - 1)];
      const a1 = beads[Math.min(beads.length - 1, j + 1)];
      const along = Math.atan2(a1.y - a0.y, a1.x - a0.x);
      const strength = stripeStrength(swell[j] ?? 0);
      ctx.save();
      ctx.beginPath();
      ctx.arc(b.x, b.y, r, 0, Math.PI * 2);
      ctx.clip();
      // Everything painted after this bead, cut away — one clip each, since
      // the occluders overlap one another and even-odd would un-cut the overlap.
      for (let q = j + 1; q < beads.length && q <= j + 3; q++) ctx.clip(outside[q], "evenodd");
      if (head) ctx.clip(head, "evenodd");

      // Stretched skin is thinner skin: the whole bead goes paler.
      if (strength < 0.98) {
        ctx.fillStyle = `rgba(255,236,242,${(0.42 * (1 - strength)).toFixed(3)})`;
        ctx.fillRect(b.x - b.r, b.y - b.r, b.r * 2, b.r * 2);
      }
      ctx.translate(b.x, b.y);
      ctx.rotate(along + tilt);
      const pitch = (2 * r) / (count + 0.35);
      ctx.lineWidth = Math.max(hair, pitch * (count === 5 ? 0.3 : 0.36) * (1 + 0.3 * (1 - strength)));
      ctx.lineCap = "butt";
      for (let s = 0; s < count; s++) {
        const y = (s - (count - 1) / 2) * pitch;
        ctx.globalAlpha = (0.42 + 0.3 * dull) * strength;
        ctx.strokeStyle = inks[(s + j * (count === 5 ? 2 : 1)) % inks.length];
        // Bowed, because it is printed round a ball and not on a card.
        ctx.beginPath();
        ctx.moveTo(-r - 1, y - pitch * 0.2);
        ctx.quadraticCurveTo(0, y + pitch * 0.42, r + 1, y - pitch * 0.2);
        ctx.stroke();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  };

  /** Threads of gum drawn across the notch between two beads. */
  const drawStrands = (ctx: CanvasRenderingContext2D, f: WormFxFrame) => {
    if (sim.strands.length === 0) return;
    const beads = beadsOf(f.pose);
    const hair = 1 / host.scale();
    const tb = strandBreakTime();
    ctx.fillStyle = darkInk;
    for (const s of sim.strands) {
      const A = beads[s.j];
      const B = beads[s.j + 1];
      if (!A || !B || s.age < 0) continue;
      const dx = B.x - A.x;
      const dy = B.y - A.y;
      const d = Math.hypot(dx, dy) || 1;
      const ux = dx / d;
      const uy = dy / d;
      const nx = -uy * s.side;
      const ny = ux * s.side;
      // Where the two outlines cross, and a point a little way round each
      // bead from there: the thread spans the notch between those points.
      const ca = clamp((d * d + A.r * A.r - B.r * B.r) / (2 * d * A.r), -1, 1);
      const cb = clamp((d * d + B.r * B.r - A.r * A.r) / (2 * d * B.r), -1, 1);
      const pa = Math.acos(ca) + 0.62;
      const pb = Math.acos(cb) + 0.62;
      // (Just inside each outline: this is drawn UNDER the worm, so the beads
      // themselves hide where the thread is rooted.)
      const ra = A.r * 0.96;
      const rb = B.r * 0.96;
      const p0x = A.x + ra * (Math.cos(pa) * ux + Math.sin(pa) * nx);
      const p0y = A.y + ra * (Math.cos(pa) * uy + Math.sin(pa) * ny);
      const p1x = B.x + rb * (-Math.cos(pb) * ux + Math.sin(pb) * nx);
      const p1y = B.y + rb * (-Math.cos(pb) * uy + Math.sin(pb) * ny);
      const xa = Math.acos(ca);
      const nxh = A.x + A.r * (Math.cos(xa) * ux + Math.sin(xa) * nx);
      const nyh = A.y + A.r * (Math.cos(xa) * uy + Math.sin(xa) * ny);
      // It starts lying in the notch and is pulled taut.
      const slack = Math.exp(-s.age / 0.05);
      const mx = lerp((p0x + p1x) / 2, nxh, slack);
      const my = lerp((p0y + p1y) / 2, nyh, slack);
      const hNow = Math.max(strandWidth(s), hair * 0.5);
      const broken = s.age > tb;
      const back = broken ? clamp((s.age - tb) / STRAND.recoil, 0, 1) : 0;
      const ends = 1.7 * s.h0;
      const STEPS = 9;
      // Two halves, each a tapering ribbon from its bead toward the middle;
      // once broken, each half shortens back to its bead.
      for (const half of [0, 1]) {
        const reach = 0.5 * (1 - back);
        if (reach <= 0.01) continue;
        ctx.beginPath();
        for (let pass = 0; pass < 2; pass++) {
          for (let q = 0; q <= STEPS; q++) {
            const w = (pass === 0 ? q : STEPS - q) / STEPS;
            const t = half === 0 ? w * reach : 1 - w * reach;
            const it = 1 - t;
            const x = it * it * p0x + 2 * it * t * mx + t * t * p1x;
            const y = it * it * p0y + 2 * it * t * my + t * t * p1y;
            const tgx = 2 * it * (mx - p0x) + 2 * t * (p1x - mx);
            const tgy = 2 * it * (my - p0y) + 2 * t * (p1y - my);
            const tl = Math.hypot(tgx, tgy) || 1;
            const wd = 0.5 * (hNow + (ends - hNow) * Math.pow(Math.abs(1 - 2 * t), 2.4)) * (broken ? 1 - 0.5 * back : 1);
            const sgn = pass === 0 ? 1 : -1;
            const X = x + (-tgy / tl) * wd * sgn;
            const Y = y + (tgx / tl) * wd * sgn;
            if (pass === 0 && q === 0) ctx.moveTo(X, Y);
            else ctx.lineTo(X, Y);
          }
        }
        ctx.closePath();
        ctx.fill();
        // Beads on a string: as the thread thins, surface tension gathers it
        // into drops; after the break each end carries one home.
        const beadAt = broken ? (half === 0 ? reach : 1 - reach) : half === 0 ? 0.34 : 0.66;
        const grown = broken ? 1 : smoothstep((s.age / tb - 0.35) / 0.4);
        if (grown > 0.02) {
          const it = 1 - beadAt;
          const x = it * it * p0x + 2 * it * beadAt * mx + beadAt * beadAt * p1x;
          const y = it * it * p0y + 2 * it * beadAt * my + beadAt * beadAt * p1y;
          ctx.beginPath();
          ctx.arc(x, y, Math.max(hair * 0.7, s.h0 * 0.62 * grown * (1 - 0.4 * back)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  };

  const drawBits = (ctx: CanvasRenderingContext2D, f: WormFxFrame, fade: number) => {
    const k1 = host.scale();
    const hair = 1 / k1;
    // Comic ticks round where the film tore.
    for (const s of sim.snaps) {
      const u = s.age / SNAP_SHOWS;
      ctx.strokeStyle = JUICE[0];
      ctx.lineCap = "round";
      ctx.lineWidth = Math.max(hair * 1.2, 0.9 * (1 - u));
      ctx.globalAlpha = (1 - u) * fade;
      const r0 = s.r * (0.3 + 0.75 * u);
      const r1 = r0 + s.r * 0.32 * (1 - u * 0.6);
      ctx.beginPath();
      for (let q = 0; q < 8; q++) {
        const a = (Math.PI * 2 * q) / 8 + 0.3;
        ctx.moveTo(s.x + Math.cos(a) * r0, s.y + Math.sin(a) * r0);
        ctx.lineTo(s.x + Math.cos(a) * r1, s.y + Math.sin(a) * r1);
      }
      ctx.stroke();
    }
    // Sugar: square crystals, one bright face.
    for (const c of sim.crystals) {
      const u = c.age / c.life;
      const s = Math.max(c.s * (1 - 0.45 * u * u), 0.9 * hair);
      ctx.globalAlpha = clamp((1 - u) * 3, 0, 1) * fade;
      ctx.save();
      ctx.translate(c.x, Math.min(c.y, BASE_Y + 6));
      ctx.rotate(c.rot);
      ctx.fillStyle = JUICE[c.c];
      ctx.fillRect(-s, -s, s * 2, s * 2);
      ctx.fillStyle = "rgba(255,255,255,0.7)";
      ctx.fillRect(-s, -s, s * 0.9, s * 0.9);
      ctx.restore();
    }
    // Foil: a four-point glint that turns through the foil's hues.
    const tips = tipsOf(f.pose);
    for (const s of sim.sparks) {
      const t = tips[s.tip];
      if (!t) continue;
      const u = s.age / s.life;
      const size = (2.2 + 4.2 * Math.sin(Math.PI * Math.sqrt(u))) * (k1 < 0.85 ? 1.4 : 1);
      const hue = FOIL.light.hues[(s.hue + Math.floor(u * 3)) % FOIL.light.hues.length];
      ctx.globalAlpha = Math.sin(Math.PI * u) * fade;
      const x = t.x - 2.5;
      const y = t.y - 3;
      for (const [col, sc] of [[`oklch(0.86 0.12 ${hue})`, 1], ["#fff", 0.55]] as const) {
        const z = size * sc;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(x, y - z);
        ctx.quadraticCurveTo(x, y, x + z, y);
        ctx.quadraticCurveTo(x, y, x, y + z);
        ctx.quadraticCurveTo(x, y, x - z, y);
        ctx.quadraticCurveTo(x, y, x, y - z);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  };

  let lastInput: GumInput | null = null;
  let lastBeads: { x: number; y: number; r: number }[] = [];
  let snapping = false;

  const fx: WormFx = {
    frame(f: WormFxFrame) {
      const reduced = f.reduced || forceStill;
      const speaking = f.mood === "speak";
      const budget = reduced ? 0 : Math.max(f.sig.alive, speaking && f.sig.voice > 0.01 ? 1 : 0);
      const mouth = mouthOf(f.pose);
      const input: GumInput = {
        dt: f.dt, mood: f.mood, budget, reduced, mouth,
        // mouthOf stands a little off the face, toward the open side.
        lips: { x: mouth.at.x + f.pose.head.r * 0.18, y: mouth.at.y },
        head: f.pose.head, tips: tipsOf(f.pose),
        breath: f.sig.breath, think: f.sig.think, neck: f.p.swell5,
        pin: pinned === "bubble",
      };
      lastInput = input;
      lastBeads = beadsOf(f.pose);

      // --- flavour ---
      const want = flavourNow();
      if (want > fresh + 0.001) {
        // A fresh stick. Under the burst threshold it is worth sugar, as in
        // the room; the colour comes back over a few frames, not ninety seconds.
        if (!snapping && fresh < FLAVOR.burstBelow && budget > 0.02) {
          for (let j = 1; j < lastBeads.length; j += 2) sim.sugar(lastBeads[j].x, lastBeads[j].y, 4, 95, lastBeads[j].r);
        }
        snapping = !reduced;
        fresh = reduced ? want : Math.min(want, fresh + f.dt * 3.2);
      } else {
        fresh = want;
      }
      if (fresh >= want - 0.001) snapping = false;
      if (Math.abs(fresh - inksFor) > 0.012 || (fresh === 1 && inksFor !== 1)) {
        inks = stripeInks(fresh);
        inksFor = fresh;
      }
      // The fade takes a minute and a half: one frame every few seconds.
      if (want < 1 && want > FLAVOR.floor + 0.001) {
        const now = performance.now();
        if (now >= nextTick) {
          nextTick = now + 3900;
          host.later(4000);
        }
      }

      sim.step(input);
      const fade = smoothstep(budget * 3);

      // --- under the worm: the bubble's pink shadow on the paper ---
      const o = host.over;
      const u = host.under;
      const b = sim.bubble;
      const stillBubble = reduced && f.mood === "think";
      let ring: { x: Float32Array; y: Float32Array } | null = b;
      if (stillBubble) {
        const R = 8.5;
        for (let k = 0; k < BUBBLE.n; k++) {
          const a = (Math.PI * 2 * k) / BUBBLE.n;
          stillX[k] = mouth.at.x + mouth.out.x * R * 0.92 - (mouth.out.x * Math.cos(a) - mouth.out.y * Math.sin(a)) * R;
          stillY[k] = mouth.at.y + mouth.out.y * R * 0.92 - (mouth.out.y * Math.cos(a) + mouth.out.x * Math.sin(a)) * R;
        }
        ring = { x: stillX, y: stillY };
      }

      // --- over the worm ---
      drawStripes(o, f);
      drawStrands(u, f);
      if (ring) {
        drawWad(o, mouth.at, 2.1);
        const d = drawBubble(o, ring.x, ring.y, mouth.at, f.sig.breath * budget);
        // A coloured thing that lets light through throws a coloured shadow.
        const floor = BASE_Y + 4;
        const near = clamp(1 - (floor - (d.cy + d.R)) / 60, 0.25, 1);
        u.globalAlpha = (0.1 + 0.2 * d.op) * near;
        u.drawImage(softPink, d.cx - d.R * 0.95 + 2, floor - d.R * 0.17, d.R * 1.9, d.R * 0.34);
        u.globalAlpha = 1;
      }
      drawPop(o, input.lips);
      drawBits(o, f, fade);
    },
    event(e, strength) {
      if (e === "pet") {
        if (lastInput) sim.pet(lastInput);
      } else if (e === "pop") {
        sim.stretch(clamp(strength, 0.4, 1.1));
      } else if (e === "glint") {
        sim.glint(host.rng() < 0.5 ? 0 : 1);
      }
    },
    settled: () => !sim.moving() && !snapping,
    dispose() {
      watch?.disconnect();
      watch = null;
      room = null;
    },
  };
  return fx;
};

export default gumFx;
