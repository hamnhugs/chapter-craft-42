import { SPINE_NODES, type Vec } from "../wormGeometry";
import type { Mood } from "../wormAnimator";
import { beadsOf, clamp, fxOverride, lerp, noise2, silhouette, smoothstep, tipsOf, type WormFx, type WormFxFactory, type WormFxFrame } from "../wormFx";
import { DL } from "@/components/themes/DextersLabSignal";

/**
 * SPECIMEN — the worm is on the bench, and the lab is measuring it.
 *
 * The room's law is measurement: a reticle that locks on to a control and reads
 * out what it locked. Applied to the worm, the lab does to it what it does to
 * everything else, live, and the result is A DRAWING THAT FINISHES ITSELF.
 * Every number on it is a real quantity of the rig this frame, so while the
 * springs are moving the numbers run, and when they come to rest the numbers
 * stop and what is left is a completed engineering drawing of one worm.
 *
 * 1. DIMENSIONS, drawn the way a drafting standard (ASME Y14.5) draws them:
 *    extension lines that start a gap off the object and overrun the dimension
 *    line, filled 3:1 arrowheads, a leader with a shoulder, long-short centre
 *    lines. Three callouts and no more:
 *      - the ARC LENGTH of the body: the sum of the fifteen spine segments, on
 *        a dimension line that runs parallel to the spine. It grows when the
 *        worm stretches and shrinks when it squashes;
 *      - the HEAD'S LEAN from vertical, on an arc between a plumb centre line
 *        and the head's own axis;
 *      - the DIAMETER of whichever bead the voice is swelling most right now.
 *        The leader walks down the body after each syllable, because the body
 *        is a delay line of the voice.
 *    The length carries a real tolerance (27.0 MIN against a nominal 30.0): a
 *    worm that slumps (`oops`) is out of tolerance and that one dimension goes
 *    pink. A cheer is stamped PASS.
 *
 * 2. A CURVATURE COMB while it thinks. This is how CAD shows curvature: a
 *    spine at every node, perpendicular to the curve, as long as the curve is
 *    bent there, tips joined; and the osculating circle (the circle that fits
 *    the curve best at one point) at the tightest bend, with its radius. The
 *    worm thinks by coiling, so thinking is literally its bend under analysis.
 *
 * 3. AN HONEST EEG. A strip chart where every squiggle traces to a signal the
 *    worm really has: asleep, slow delta with sleep spindles; eyes resting,
 *    alpha, which is blocked the moment the eyes open wide (Berger's effect,
 *    the first thing ever seen on an EEG); thinking, fast low beta, and the
 *    ink goes pink, which is the room's own rule for beta; every real blink is
 *    the big slow hump a blink leaves on a frontal electrode; every jump of
 *    the gaze is a step that sags back (the amplifier is AC-coupled); speech
 *    is broadband muscle fuzz as loud as the voice. The paper only moves while
 *    the motion budget is alive. When that is spent the strip is a strip.
 *
 * 4. A HOLOGRAM THAT BREAKS UP WHEN IT MOVES. Each part of the worm throws a
 *    red ghost ahead of itself and a blue one behind, as far apart as that
 *    part is moving fast. Only what moves fringes, and the split closes to
 *    nothing as the worm comes to rest.
 *
 * 5. AN X-RAY when a tool starts (`glint`) or it is petted: a scan line sweeps
 *    down the worm and, in a band around it, shows the actual rig: the sixteen
 *    spine nodes, the beads as wireframe, the head's own frame axes.
 *
 * 6. THE RETICLE. The room's corner brackets spring on to the worm's bounding
 *    box at every change of mood and read out what they locked.
 */

// --- the drawing's units -----------------------------------------------------

/** The worm is drawn twice life size: one view unit is half a millimetre. The
 *  body's spine is 60 units long at rest, so the nominal length is 30.0 mm,
 *  which is a fair caterpillar. */
export const MM = 0.5;
export const NOMINAL_MM = 30;
/** The one toleranced dimension: the body may stretch but may not slump below
 *  nine tenths of nominal. `oops` holds 0.88. */
export const MIN_MM = 27;

const TAU = Math.PI * 2;

/** Sum of the spine's segment lengths, in view units. */
export function spineLength(spine: readonly Vec[]): number {
  let len = 0;
  for (let i = 1; i < spine.length; i++) len += Math.hypot(spine[i].x - spine[i - 1].x, spine[i].y - spine[i - 1].y);
  return len;
}

/**
 * Signed discrete curvature at every node, smoothed over three.
 *
 * Through three points a, b, c there is one circle; its curvature is
 * 2·cross(b−a, c−b) / (|b−a|·|c−b|·|c−a|) (Menger). Positive means the curve
 * turns clockwise on screen, which for a worm standing up is a bend toward +x.
 * The end nodes have no neighbour on one side and borrow the value next door.
 */
export function curvatures(spine: readonly Vec[], out: Float32Array): Float32Array {
  const n = spine.length;
  for (let i = 1; i < n - 1; i++) {
    const a = spine[i - 1];
    const b = spine[i];
    const c = spine[i + 1];
    const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    const d = Math.hypot(b.x - a.x, b.y - a.y) * Math.hypot(c.x - b.x, c.y - b.y) * Math.hypot(c.x - a.x, c.y - a.y);
    out[i] = d > 1e-9 ? (2 * cross) / d : 0;
  }
  out[0] = out[1];
  out[n - 1] = out[n - 2];
  // A three-tap box, in place: carry the unsmoothed value of the node behind.
  let prev = out[0];
  for (let i = 0; i < n; i++) {
    const cur = out[i];
    const next = out[Math.min(n - 1, i + 1)];
    out[i] = (prev + cur + next) / 3;
    prev = cur;
  }
  return out;
}

/** Index of the tightest bend, ends excluded (their curvature is borrowed). */
export function tightest(k: Float32Array): number {
  let best = 1;
  for (let i = 2; i < k.length - 1; i++) if (Math.abs(k[i]) > Math.abs(k[best])) best = i;
  return best;
}

/** The head's lean from plumb, radians, clockwise positive, in (−π, π]. The
 *  head's `angle` is the screen angle of its axis; straight up is −π/2. */
export function headLean(angle: number): number {
  let a = angle + Math.PI / 2;
  while (a > Math.PI) a -= TAU;
  while (a <= -Math.PI) a += TAU;
  return a;
}

/** Which bead the voice is swelling most. Below `floor` nothing is swollen and
 *  the callout stays where it was, so a silent worm does not hunt. */
export function fattest(swell: readonly number[], prev: number, floor = 0.06): number {
  let best = -1;
  let top = floor;
  // Not the tail tip: it is too small to hang a leader on.
  for (let j = 1; j < swell.length; j++) {
    if (swell[j] > top) {
      top = swell[j];
      best = j;
    }
  }
  return best < 0 ? prev : best;
}

// --- the EEG -------------------------------------------------------------------

/**
 * Amplitudes are in view units and keep the order real traces have: delta and
 * the blink artefact are the big ones, alpha is middling, beta is small and
 * fast. `paper` is the clinical paper speed, 30 mm/s, with one view unit read
 * as a millimetre of chart. The amplifier's time constant is the long clinical
 * setting, 1 s, which is why a sideways glance shows as a step that sags back.
 */
export const EEG = {
  fs: 120,
  paper: 30,
  seconds: 3.2,
  delta: 5.0,
  spindle: 2.7,
  alpha: 3.1,
  beta: 1.5,
  blink: 7.5,
  gaze: 3.4,
  emg: 4.2,
  floor: 0.2,
  clip: 9.5,
  tauGaze: 1,
  tauBlink: 0.05,
  alphaHz: 10,
  betaHz: 21,
  deltaHz: 1.4,
  sigmaHz: 13.5,
} as const;

export type EegBand = "delta" | "sigma" | "alpha" | "beta" | "emg" | "flat";

export interface EegInput {
  /** 0..1 asleep. */
  sleep: number;
  /** 0..1 thinking. */
  think: number;
  /** Lid closure: 0 open, 1 shut, below 0 opened wide. */
  lid: number;
  /** A blink in flight, 0..1. */
  blink: number;
  /** Where the eyes point sideways, −1..1. */
  lookX: number;
  /** The voice envelope, 0..1. */
  voice: number;
}

/**
 * How much alpha there is. Alpha is the rhythm of a brain awake and at rest:
 * strongest with the eyes shut, less with them open, gone when they open
 * wide to attend (alpha blocking), gone under mental effort, gone asleep, and
 * thinned by talking.
 */
export function alphaGain(i: EegInput): number {
  const shut = clamp(i.lid, 0, 1);
  const wide = clamp(-i.lid, 0, 1);
  return (1 - clamp(i.sleep, 0, 1)) * (1 - clamp(i.think, 0, 1)) * (0.6 + 0.4 * shut) * (1 - smoothstep(wide / 0.2)) * (1 - 0.6 * clamp(i.voice * 2, 0, 1));
}

/** A strip chart: a ring of samples written at a fixed rate, newest last. */
export class EegTrace {
  readonly buf: Float32Array;
  /** Samples held, and samples ever written (the time marks ride on this). */
  count = 0;
  total = 0;
  band: EegBand = "flat";
  hz = 0;
  private head = 0;
  private acc = 0;
  private t = 0;
  private phA = 0;
  private phB1 = 0;
  private phB2 = 0;
  private phD = 0;
  private phS = 0;
  private blinkLp = 0;
  private gazeHp = 0;
  private lastLook: number | null = null;
  private spinT = -1;
  private spinDur = 1;
  private spinIn = 0.9;

  constructor(private rand: () => number, seconds: number = EEG.seconds) {
    this.buf = new Float32Array(Math.round(seconds * EEG.fs));
  }

  /** The sample `back` steps before the newest. */
  at(back: number): number {
    const n = this.buf.length;
    return this.buf[(((this.head - 1 - back) % n) + n) % n];
  }

  private write(v: number) {
    this.buf[this.head] = v;
    this.head = (this.head + 1) % this.buf.length;
    if (this.count < this.buf.length) this.count++;
    this.total++;
  }

  private sample(i: EegInput): number {
    const h = 1 / EEG.fs;
    this.t += h;
    const sleep = clamp(i.sleep, 0, 1);
    const think = clamp(i.think, 0, 1);

    // Alpha is never one clean sine: its frequency drifts about a hertz and it
    // waxes and wanes over a second or so.
    const fa = EEG.alphaHz + 2.2 * (noise2(this.t * 0.45, 3.7) - 0.5);
    this.phA += TAU * fa * h;
    const aA = EEG.alpha * alphaGain(i);
    const alpha = aA * (0.25 + 1.1 * noise2(this.t * 1.7, 9.1)) * Math.sin(this.phA);

    // Beta: low, fast, irregular. Two incommensurate rates so it never loops.
    this.phB1 += TAU * EEG.betaHz * h;
    this.phB2 += TAU * 27.5 * h;
    const aB = EEG.beta * think;
    const beta = aB * (0.55 + 0.9 * noise2(this.t * 3.1, 5.3)) * (0.6 * Math.sin(this.phB1) + 0.4 * Math.sin(this.phB2));

    // Delta: the slow high swell of deep sleep.
    this.phD += TAU * EEG.deltaHz * h;
    const aD = EEG.delta * sleep;
    const delta = aD * (0.75 * Math.sin(this.phD) + 0.35 * Math.sin(this.phD * 2.3 + 1));

    // Sleep spindles: 11–16 Hz bursts lasting 0.5–2 s, swelling and dying
    // away, which is where the name comes from.
    let spindle = 0;
    if (sleep > 0.5) {
      if (this.spinT < 0) {
        this.spinIn -= h;
        if (this.spinIn <= 0) {
          this.spinT = 0;
          this.spinDur = 0.6 + this.rand() * 0.9;
        }
      }
    } else {
      this.spinIn = 0.9;
    }
    if (this.spinT >= 0) {
      this.phS += TAU * EEG.sigmaHz * h;
      spindle = EEG.spindle * sleep * Math.sin((Math.PI * this.spinT) / this.spinDur) * Math.sin(this.phS);
      this.spinT += h;
      if (this.spinT >= this.spinDur) {
        this.spinT = -1;
        this.spinIn = 1.1 + this.rand() * 1.6;
      }
    }

    // The eyeball is a battery (cornea positive). A blink rolls it up and a
    // frontal electrode sees a big slow hump; a glance sideways is a step,
    // which the amplifier's coupling capacitor then bleeds away.
    this.blinkLp += (clamp(i.blink, 0, 1) - this.blinkLp) * (1 - Math.exp(-h / EEG.tauBlink));
    if (this.lastLook === null) this.lastLook = i.lookX;
    this.gazeHp = (this.gazeHp + i.lookX - this.lastLook) * Math.exp(-h / EEG.tauGaze);
    this.lastLook = i.lookX;

    // Jaw and tongue muscle: broadband, and exactly as loud as the voice.
    const voice = clamp(i.voice, 0, 1);
    const emg = EEG.emg * voice * (this.rand() * 2 - 1);
    const floor = EEG.floor * (this.rand() * 2 - 1);

    // What the label says is whichever of those is biggest right now.
    const aS = this.spinT >= 0 ? EEG.spindle * sleep * 2.2 : 0;
    const aE = EEG.emg * voice * 0.9;
    let band: EegBand = "flat";
    let top = 0.3;
    let hz = 0;
    if (aA > top) { top = aA; band = "alpha"; hz = fa; }
    if (aB * 1.6 > top) { top = aB * 1.6; band = "beta"; hz = EEG.betaHz; }
    if (aD > top) { top = aD; band = "delta"; hz = EEG.deltaHz; }
    if (aS > top) { top = aS; band = "sigma"; hz = EEG.sigmaHz; }
    if (aE > top) { band = "emg"; hz = 0; }
    this.band = band;
    this.hz = hz;

    return clamp(alpha + beta + delta + spindle + EEG.blink * this.blinkLp + EEG.gaze * this.gazeHp + emg + floor, -EEG.clip, EEG.clip);
  }

  /** Run the paper for `dt`. Returns how many samples were written. */
  step(dt: number, i: EegInput): number {
    this.acc += dt;
    let n = 0;
    // Never more than a tenth of a second at once: a stalled tab must not
    // come back and print a wall of trace.
    const h = 1 / EEG.fs;
    if (this.acc > 0.1) this.acc = 0.1;
    while (this.acc >= h) {
      this.acc -= h;
      this.write(this.sample(i));
      n++;
    }
    return n;
  }

  /** Print a whole strip at once, for the still state: no paper moves. */
  fill(i: EegInput) {
    this.lastLook = i.lookX;
    this.gazeHp = 0;
    for (let k = 0; k < this.buf.length; k++) this.write(this.sample(i));
  }
}

// --- the simulation ------------------------------------------------------------

/** The reticle: fades in, holds, lets go. `closeHz` and `closeDamp` shape the
 *  brackets closing on the target with one overshoot, like the room's spring. */
export const LOCK = { fadeIn: 0.12, hold: 1.7, fadeOut: 0.45, spread: 7, closeDamp: 9, closeHz: 14 } as const;
export const LOCK_TOTAL = LOCK.hold + LOCK.fadeOut;
/** The x-ray: seconds to sweep the worm, and half the height of the band in
 *  which the rig shows. */
export const SCAN = { seconds: 1.15, band: 15 } as const;
/** The hologram: seconds of travel shown as separation, the most it may open
 *  (view units), and the least worth drawing. */
export const SPLIT = { gain: 0.024, max: 3, min: 0.12 } as const;
/** Which spine node carries each bead (beads sit at s = 0.035 + j·0.172). */
const BEAD_NODE = [1, 3, 6, 8, 11, 13];

/** Move `x` toward `to` at `rate` per second and ARRIVE: an exponential ease
 *  never quite gets there, and the frame loop waits on these. */
const toward = (x: number, to: number, rate: number, dt: number) => x + clamp(to - x, -rate * dt, rate * dt);

export interface SpecimenInput {
  dt: number;
  mood: Mood;
  /** Motion budget: nothing travels once this is spent. */
  budget: number;
  reduced: boolean;
  spine: readonly Vec[];
  head: { p: Vec; r: number; angle: number };
  beads: readonly { x: number; y: number; r: number }[];
  tips: readonly Vec[];
  /** Per-bead voice swell, tail to neck. */
  swell: readonly number[];
  lid: number;
  blink: number;
  lookX: number;
  voice: number;
  think: number;
  /** The header monitor reads beta: the room's instruments run pink. */
  roomBeta: boolean;
}

export class SpecimenSim {
  readonly eeg: EegTrace;
  // The measurements, as of this frame.
  lengthMm = NOMINAL_MM;
  lean = 0;
  readonly kappa = new Float32Array(SPINE_NODES);
  tight = 1;
  bead = 3;
  diaMm = 0;
  /** Where the diameter leader points (eased bead centre and radius) and
   *  which way it leaves. */
  readonly dia = { x: 0, y: 0, r: 0, dx: -1, dy: -1 };
  /** The worm's bounding box. */
  readonly box = { l: 0, t: 0, r: 0, b: 0 };
  // The drawing's own states, all 0..1.
  sleep = 0;
  /** Cyan to pink. */
  hot = 0;
  /** The length is out of tolerance. */
  tol = 0;
  stamp = 0;
  stampAge = 9;
  /** Seconds since the reticle locked; past LOCK_TOTAL it has let go. */
  lockAge = 9;
  /** −1 idle, else 0..1 down the worm. */
  scan = -1;
  private pinned = false;
  /** Colour separation per part: six beads then the head, x then y. */
  readonly split = new Float32Array(14);
  splitMax = 0;
  private readonly vel = new Float32Array(14);
  private readonly last = new Float32Array(14);
  private seen = false;
  private room = 0;
  private lastMood: Mood | null = null;

  constructor(rand: () => number) {
    this.eeg = new EegTrace(rand);
  }

  /** A tool starting, or a hand on it: look inside. */
  xray() {
    if (!this.pinned) this.scan = 0;
  }

  /** Hold the scan part-way down, for a still. */
  pinScan(u: number) {
    this.pinned = true;
    this.scan = u;
  }

  /** The reticle's alpha, and how far its brackets still stand off. */
  lockAlpha(): number {
    const t = this.lockAge;
    if (t >= LOCK_TOTAL) return 0;
    return smoothstep(t / LOCK.fadeIn) * (1 - smoothstep((t - LOCK.hold) / LOCK.fadeOut));
  }
  lockSpread(): number {
    const t = this.lockAge;
    return t >= LOCK_TOTAL ? 0 : LOCK.spread * Math.exp(-LOCK.closeDamp * t) * Math.cos(LOCK.closeHz * t);
  }

  step(i: SpecimenInput) {
    const { dt } = i;
    const live = !i.reduced && i.budget > 0.02;
    const first = this.lastMood === null;
    const changed = i.mood !== this.lastMood;
    // Nothing eases when nothing may move: the still drawing swaps states.
    const snap = !live || first;

    // --- measure ---
    this.lengthMm = spineLength(i.spine) * MM;
    this.lean = headLean(i.head.angle);
    curvatures(i.spine, this.kappa);
    this.tight = tightest(this.kappa);

    const b = this.box;
    b.l = i.head.p.x - i.head.r;
    b.r = i.head.p.x + i.head.r;
    b.t = i.head.p.y - i.head.r;
    b.b = i.head.p.y + i.head.r;
    for (const q of i.beads) {
      b.l = Math.min(b.l, q.x - q.r);
      b.r = Math.max(b.r, q.x + q.r);
      b.t = Math.min(b.t, q.y - q.r);
      b.b = Math.max(b.b, q.y + q.r);
    }
    for (const q of i.tips) {
      b.l = Math.min(b.l, q.x - 2);
      b.r = Math.max(b.r, q.x + 2);
      b.t = Math.min(b.t, q.y - 2);
      b.b = Math.max(b.b, q.y + 2);
    }

    // --- the diameter leader walks to the fattest bead ---
    if (i.beads.length > 0) {
      this.bead = Math.min(fattest(i.swell, this.bead), i.beads.length - 1);
      const q = i.beads[this.bead];
      this.diaMm = 2 * q.r * MM;
      // The leader leaves at 45 degrees to the body there, outward, and away
      // from the nearer end, so its figure never lands on an extension line.
      const node = BEAD_NODE[this.bead];
      const a = i.spine[node - 1];
      const c = i.spine[node + 1];
      const tm = Math.hypot(c.x - a.x, c.y - a.y) || 1;
      const tx = (c.x - a.x) / tm;
      const ty = (c.y - a.y) / tm;
      const way = this.bead >= 3 ? -1 : 1;
      const k = snap ? 1 : 1 - Math.exp(-dt * 16);
      this.dia.x += (q.x - this.dia.x) * k;
      this.dia.y += (q.y - this.dia.y) * k;
      this.dia.r += (q.r - this.dia.r) * k;
      this.dia.dx += (ty + way * tx - this.dia.dx) * k;
      this.dia.dy += (-tx + way * ty - this.dia.dy) * k;
    }

    // --- states ---
    if (changed) {
      if (live) {
        this.lockAge = 0;
        if (i.mood === "cheer" && !first) this.stampAge = 0;
      }
      this.lastMood = i.mood;
    }
    this.lockAge = live ? this.lockAge + dt : 9;
    this.stampAge = live ? this.stampAge + dt : 9;
    const asleep = i.mood === "sleep" ? 1 : 0;
    this.sleep = snap ? asleep : toward(this.sleep, asleep, 2.5, dt);
    const beta = i.roomBeta ? 1 : 0;
    this.room = snap ? beta : toward(this.room, beta, 2, dt);
    this.hot = Math.max(clamp(i.think, 0, 1), this.room);
    const out = this.lengthMm < MIN_MM ? 1 : 0;
    this.tol = snap ? out : toward(this.tol, out, 6, dt);
    const pass = i.mood === "cheer" ? 1 : 0;
    this.stamp = snap ? pass : toward(this.stamp, pass, pass ? 16 : 3, dt);

    // --- the scan ---
    if (!this.pinned && this.scan >= 0) {
      this.scan += dt / SCAN.seconds;
      if (this.scan >= 1 || !live) this.scan = -1;
    }

    // --- colour break-up: how fast is each part moving? ---
    let max = 0;
    for (let j = 0; j < 7; j++) {
      const p = j < 6 ? i.spine[BEAD_NODE[j]] : i.head.p;
      if (this.seen && live && dt > 0) {
        const k = 1 - Math.exp(-dt * 24);
        this.vel[j * 2] += ((p.x - this.last[j * 2]) / dt - this.vel[j * 2]) * k;
        this.vel[j * 2 + 1] += ((p.y - this.last[j * 2 + 1]) / dt - this.vel[j * 2 + 1]) * k;
      } else if (!live) {
        this.vel[j * 2] = 0;
        this.vel[j * 2 + 1] = 0;
      }
      this.last[j * 2] = p.x;
      this.last[j * 2 + 1] = p.y;
      let sx = this.vel[j * 2] * SPLIT.gain;
      let sy = this.vel[j * 2 + 1] * SPLIT.gain;
      const m = Math.hypot(sx, sy);
      if (m < SPLIT.min) {
        sx = 0;
        sy = 0;
        // Below what can be seen the tracker is let go too, or the tail of
        // its own smoothing would hold the frame loop open.
        if (m < SPLIT.min * 0.25) {
          this.vel[j * 2] = 0;
          this.vel[j * 2 + 1] = 0;
        }
      } else if (m > SPLIT.max) {
        sx *= SPLIT.max / m;
        sy *= SPLIT.max / m;
      }
      this.split[j * 2] = sx;
      this.split[j * 2 + 1] = sy;
      max = Math.max(max, Math.min(m, SPLIT.max));
    }
    this.splitMax = max < SPLIT.min ? 0 : max;
    this.seen = true;

    // --- the EEG: paper moves only while there is budget ---
    const e = this.eegIn;
    e.sleep = this.sleep;
    e.think = i.think;
    e.lid = i.lid;
    e.blink = i.blink;
    e.lookX = i.lookX;
    e.voice = i.voice;
    if (live) this.eeg.step(dt, e);
    else if (i.reduced && changed) this.eeg.fill(e);
  }
  private readonly eegIn: EegInput = { sleep: 0, think: 0, lid: 0, blink: 0, lookX: 0, voice: 0 };

  /** Anything of the effect's own still travelling. (The EEG paper is not
   *  listed: it runs exactly as long as the worm's own budget does.) */
  moving(): boolean {
    if (!this.pinned && this.scan >= 0) return true;
    if (this.lockAge < LOCK_TOTAL) return true;
    if (this.stampAge < 0.6) return true;
    if (this.splitMax > 0) return true;
    for (let j = 0; j < 14; j++) if (this.vel[j] !== 0) return true;
    return false;
  }
}

// --- the drawing ---------------------------------------------------------------

const hex = (h: string): [number, number, number] => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

/** The room's two inks and the steps between, so going pink allocates nothing. */
const INK_STEPS = 16;
const INKS: string[] = (() => {
  const a = hex(DL.cyan);
  const b = hex(DL.pink);
  const out: string[] = [];
  for (let i = 0; i <= INK_STEPS; i++) {
    const t = i / INK_STEPS;
    out.push(`rgb(${Math.round(lerp(a[0], b[0], t))},${Math.round(lerp(a[1], b[1], t))},${Math.round(lerp(a[2], b[2], t))})`);
  }
  return out;
})();

/** Text height in view units, and the smallest it may be on screen (CSS px). */
const TEXT = 4.8;
const TEXT_MIN_PX = 7;
const FONT = `500 ${TEXT}px "JetBrains Mono", ui-monospace, monospace`;
/** A monospace glyph advances 0.6 em. */
const ADV = 0.6 * TEXT;

/** Points along the dense dimension curve: 4 per spine segment. */
const SUB = 4;
const DENSE = (SPINE_NODES - 1) * SUB + 1;

/** The scan line's glow, drawn once. */
function scanSprite(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 4;
  c.height = 32;
  const g = c.getContext("2d")!;
  const v = g.createLinearGradient(0, 0, 0, 32);
  v.addColorStop(0, "rgba(0,238,252,0)");
  v.addColorStop(0.5, "rgba(95,243,255,0.75)");
  v.addColorStop(1, "rgba(0,238,252,0)");
  g.fillStyle = v;
  g.fillRect(0, 0, 4, 32);
  return c;
}

const BAND_NAME: Record<EegBand, string> = { delta: "DELTA", sigma: "SPINDLE", alpha: "ALPHA", beta: "BETA", emg: "EMG", flat: "" };

const specimenFx: WormFxFactory = (host) => {
  const sim = new SpecimenSim(host.rng);
  const pin = fxOverride();
  if (pin === "xray") sim.pinScan(0.52);
  const glow = scanSprite();
  const swell = [0, 0, 0, 0, 0, 0];
  const ctrl = new Float32Array(SPINE_NODES * 2);
  const norm = new Float32Array(SPINE_NODES * 2);
  const dense = new Float32Array(DENSE * 2);
  const cum = new Float32Array(DENSE);
  const at = { x: 0, y: 0, tx: 0, ty: -1 };

  // The header's brainwave monitor: when it reads beta the room runs pink,
  // and so does the bench. It flips a few times a minute at most.
  let art: HTMLElement | null = null;
  let watch: MutationObserver | null = null;
  let lookAt = 0;
  const findArt = (t: number) => {
    if (art?.isConnected || t < lookAt) return;
    lookAt = t + 1.5;
    watch?.disconnect();
    art = typeof document !== "undefined" ? document.querySelector<HTMLElement>("[data-dexters-lab-art]") : null;
    if (art && typeof MutationObserver !== "undefined") {
      watch = new MutationObserver(() => host.wake());
      watch.observe(art, { attributes: true, attributeFilter: ["data-band"] });
    }
  };

  // Numbers are re-set only when the digit shown changes.
  const memo = (fmt: (v: number) => string, q: number) => {
    let key = NaN;
    let text = "";
    return (v: number) => {
      const k = Math.round(v * q);
      if (k !== key) {
        key = k;
        text = fmt(k / q);
      }
      return text;
    };
  };
  const fLen = memo((v) => v.toFixed(1), 10);
  const fDia = memo((v) => v.toFixed(1), 10);
  const fAng = memo((v) => `${Math.abs(v).toFixed(1)}°`, 10);
  const fRad = memo((v) => `R${v.toFixed(1)}`, 10);
  const fHz = memo((v) => `${v.toFixed(0)}HZ`, 1);
  const fBoxW = memo((v) => v.toFixed(0), 1);
  const fBoxH = memo((v) => v.toFixed(0), 1);

  /** A filled 3:1 arrowhead with its tip at (x, y), pointing along (dx, dy). */
  const arrow = (ctx: CanvasRenderingContext2D, x: number, y: number, dx: number, dy: number, len: number) => {
    const w = len / 6;
    const bx = x - dx * len;
    const by = y - dy * len;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(bx - dy * w, by + dx * w);
    ctx.lineTo(bx + dy * w, by - dx * w);
    ctx.closePath();
    ctx.fill();
  };

  /**
   * The spine pushed `d` out along its left normal and resampled smooth
   * (Catmull-Rom), with running length: a dimension line parallel to a curve.
   */
  const offsetCurve = (spine: readonly Vec[], d: number): number => {
    const n = spine.length;
    for (let i = 0; i < n; i++) {
      const a = spine[Math.max(0, i - 1)];
      const b = spine[Math.min(n - 1, i + 1)];
      const tx = b.x - a.x;
      const ty = b.y - a.y;
      const m = Math.hypot(tx, ty) || 1;
      // Left of the direction of travel: for a worm standing up, toward −x.
      norm[i * 2] = ty / m;
      norm[i * 2 + 1] = -tx / m;
      ctrl[i * 2] = spine[i].x + norm[i * 2] * d;
      ctrl[i * 2 + 1] = spine[i].y + norm[i * 2 + 1] * d;
    }
    let k = 0;
    for (let i = 0; i < n - 1; i++) {
      const i0 = Math.max(0, i - 1) * 2;
      const i1 = i * 2;
      const i2 = (i + 1) * 2;
      const i3 = Math.min(n - 1, i + 2) * 2;
      for (let s = 0; s < SUB; s++) {
        const u = s / SUB;
        const u2 = u * u;
        const u3 = u2 * u;
        for (let c = 0; c < 2; c++) {
          dense[k * 2 + c] = 0.5 * (2 * ctrl[i1 + c] + (-ctrl[i0 + c] + ctrl[i2 + c]) * u + (2 * ctrl[i0 + c] - 5 * ctrl[i1 + c] + 4 * ctrl[i2 + c] - ctrl[i3 + c]) * u2 + (-ctrl[i0 + c] + 3 * ctrl[i1 + c] - 3 * ctrl[i2 + c] + ctrl[i3 + c]) * u3);
        }
        k++;
      }
    }
    dense[k * 2] = ctrl[(n - 1) * 2];
    dense[k * 2 + 1] = ctrl[(n - 1) * 2 + 1];
    cum[0] = 0;
    for (let j = 1; j < DENSE; j++) cum[j] = cum[j - 1] + Math.hypot(dense[j * 2] - dense[j * 2 - 2], dense[j * 2 + 1] - dense[j * 2 - 1]);
    return cum[DENSE - 1];
  };
  /** The point `s` along the dense curve, and its tangent, into `at`. */
  const along = (s: number) => {
    let j = 1;
    while (j < DENSE - 1 && cum[j] < s) j++;
    const seg = cum[j] - cum[j - 1] || 1;
    const u = clamp((s - cum[j - 1]) / seg, 0, 1);
    const x0 = dense[j * 2 - 2];
    const y0 = dense[j * 2 - 1];
    const x1 = dense[j * 2];
    const y1 = dense[j * 2 + 1];
    at.x = x0 + (x1 - x0) * u;
    at.y = y0 + (y1 - y0) * u;
    at.tx = (x1 - x0) / seg;
    at.ty = (y1 - y0) / seg;
  };
  /** Stroke the dense curve between two lengths along it. */
  const strokeAlong = (ctx: CanvasRenderingContext2D, s0: number, s1: number) => {
    if (s1 <= s0) return;
    ctx.beginPath();
    along(s0);
    ctx.moveTo(at.x, at.y);
    for (let j = 1; j < DENSE - 1; j++) if (cum[j] > s0 && cum[j] < s1) ctx.lineTo(dense[j * 2], dense[j * 2 + 1]);
    along(s1);
    ctx.lineTo(at.x, at.y);
    ctx.stroke();
  };

  const fx: WormFx = {
    frame(f: WormFxFrame) {
      const speaking = f.mood === "speak";
      const budget = f.reduced ? 0 : Math.max(f.sig.alive, speaking && f.sig.voice > 0.01 ? 1 : 0);
      const { pose, p } = f;
      const beads = beadsOf(pose);
      const tips = tipsOf(pose);
      swell[0] = p.swell0;
      swell[1] = p.swell1;
      swell[2] = p.swell2;
      swell[3] = p.swell3;
      swell[4] = p.swell4;
      swell[5] = p.swell5;
      findArt(f.t);

      sim.step({
        dt: f.dt,
        mood: f.mood,
        budget,
        reduced: f.reduced,
        spine: pose.spine,
        head: pose.head,
        beads,
        tips,
        swell,
        lid: p.lidL,
        blink: f.sig.blink,
        lookX: p.lookX,
        voice: speaking ? f.sig.voice : 0,
        think: f.sig.think,
        roomBeta: art?.dataset.band === "beta",
      });

      // --- how much can be read at this size ---
      const scale = host.scale();
      const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      const css = scale / dpr;
      const text = TEXT * css >= TEXT_MIN_PX;
      const hair = Math.max(1 / scale, 0.42);
      const AL = text ? 3.9 : Math.max(4.4, 4.2 / scale);
      const ink = INKS[Math.round(sim.hot * INK_STEPS)];
      const comb = pin === "comb" ? 1 : smoothstep(f.sig.think);
      // Analysis replaces the dimensions; asleep, the bench lights are off
      // and only the sleep study runs.
      const dims = (1 - sim.sleep) * (1 - comb);
      const spine = pose.spine;
      const head = pose.head;

      const u = host.under;
      const o = host.over;

      // =====================================================================
      // UNDER THE WORM
      // =====================================================================

      // --- hologram: red ahead, blue behind, by each part's own speed ---
      if (sim.splitMax > 0) {
        let headPath: Path2D | null = null;
        for (const s of pose.shapes) {
          if (s.key === "head" && s.k === "path") headPath = new Path2D(s.d);
        }
        u.save();
        u.globalCompositeOperation = "lighter";
        for (let side = 0; side < 2; side++) {
          const sgn = side === 0 ? 1 : -1;
          u.fillStyle = side === 0 ? "rgb(255,40,96)" : "rgb(64,84,255)";
          for (let j = 0; j < 7; j++) {
            const sx = sim.split[j * 2] * sgn;
            const sy = sim.split[j * 2 + 1] * sgn;
            const m = Math.hypot(sx, sy);
            if (m <= 0) continue;
            u.globalAlpha = clamp(m / 1.1, 0, 1) * 0.9;
            if (j < 6) {
              const q = beads[j];
              if (!q) continue;
              u.beginPath();
              u.arc(q.x + sx, q.y + sy, q.r, 0, TAU);
              u.fill();
            } else if (headPath) {
              u.translate(sx, sy);
              u.fill(headPath);
              u.translate(-sx, -sy);
            }
          }
        }
        u.restore();
      }

      u.save();
      u.lineCap = "butt";
      u.lineJoin = "round";
      u.font = FONT;
      u.textBaseline = "middle";

      // --- the dimensions ---
      if (dims > 0.01) {
        const D = text ? 38 : 19;
        const total = offsetCurve(spine, D);
        const flash = Math.exp(-3.2 * sim.stampAge);
        const lenInk = sim.tol > 0.5 ? DL.pink : ink;

        // 1. Arc length, on a line parallel to the spine.
        u.strokeStyle = lenInk;
        u.fillStyle = lenInk;
        u.lineWidth = hair;
        u.globalAlpha = dims * 0.85;
        const label = fLen(sim.lengthMm);
        along(total / 2);
        const mx = at.x;
        const my = at.y;
        // The figure stands outside the line, clear of it by its own box:
        // the space between the line and the body belongs to the leader.
        const tw = (label.length + 1.5) * ADV;
        const off = Math.abs(at.ty) * (tw / 2) + Math.abs(at.tx) * (TEXT / 2) + 2.2;
        const fx0 = mx + at.ty * off - tw / 2;
        const fy = my - at.tx * off;
        strokeAlong(u, AL * 0.8, total - AL * 0.8);
        along(0);
        arrow(u, at.x, at.y, -at.tx, -at.ty, AL);
        along(total);
        arrow(u, at.x, at.y, at.tx, at.ty, AL);
        // Extension lines: a gap off the object, an overrun past the line.
        const ext = (i: number, r: number) => {
          const nx = norm[i * 2];
          const ny = norm[i * 2 + 1];
          u.beginPath();
          u.moveTo(spine[i].x + nx * (r + 1.5), spine[i].y + ny * (r + 1.5));
          u.lineTo(spine[i].x + nx * (D + 3), spine[i].y + ny * (D + 3));
          u.stroke();
        };
        ext(0, beads[0]?.r ?? 4);
        ext(SPINE_NODES - 1, beads[5]?.r ?? 7);
        if (text) {
          // The arc-length mark, then the figure.
          u.beginPath();
          u.arc(fx0 + ADV * 0.55, fy + TEXT * 0.42, ADV * 0.62, Math.PI * 1.2, Math.PI * 1.8);
          u.stroke();
          u.textAlign = "left";
          u.globalAlpha = dims;
          u.fillText(label, fx0 + ADV * 1.5, fy + 0.2);
          if (sim.tol > 0.01) {
            // Out of tolerance: the figure is flagged and the limit quoted.
            u.globalAlpha = dims * sim.tol * 0.9;
            u.strokeRect(fx0 - 1.2, fy - TEXT * 0.72, tw + 2.4, TEXT * 1.44);
            u.fillText(`MIN ${MIN_MM.toFixed(1)}`, fx0 - 1.2, fy + TEXT * 1.6);
          }
          if (flash > 0.02) {
            u.fillStyle = "#ffffff";
            u.globalAlpha = dims * flash;
            u.fillText(label, fx0 + ADV * 1.5, fy + 0.2);
          }
        }

        // 2. The head's lean, between a plumb centre line and its own axis.
        // (Not at the size it ships: there it is a crown of scratches.)
        u.strokeStyle = ink;
        u.fillStyle = ink;
        u.globalAlpha = dims * 0.85;
        const th = text ? sim.lean : 0;
        if (text) {
        const cx = head.p.x;
        const cy = head.p.y;
        let Ra = head.r + 13;
        if (th > 0) {
          // Nothing may be drawn right of the canvas: pull the arc in.
          const reach = th >= Math.PI / 2 ? 1 : Math.sin(th);
          Ra = Math.max(head.r + 4, Math.min(Ra, (125 - cx) / Math.max(reach, 0.05)));
        }
        const fwx = Math.cos(head.angle);
        const fwy = Math.sin(head.angle);
        // Centre lines: long, short, long.
        u.setLineDash([5.5, 1.3, 1.3, 1.3]);
        u.beginPath();
        u.moveTo(cx, cy);
        u.lineTo(cx, cy - Ra - 4.5);
        u.moveTo(cx, cy);
        u.lineTo(cx + fwx * (Ra + 4.5), cy + fwy * (Ra + 4.5));
        u.stroke();
        u.setLineDash([]);
        const a0 = -Math.PI / 2;
        const a1 = a0 + th;
        const sgn = th >= 0 ? 1 : -1;
        const inside = Ra * Math.abs(th) > AL * 2.5;
        u.beginPath();
        if (inside) u.arc(cx, cy, Ra, a0, a1, th < 0);
        else {
          // Too narrow for arrows between the lines: they stand outside and
          // point in, as the standard has it.
          const over = (AL + 2.5) / Ra;
          u.arc(cx, cy, Ra, a0 - sgn * over, a1 + sgn * over, th < 0);
        }
        u.stroke();
        // Tangent to the arc, in the direction of increasing lean.
        const k = inside ? 1 : -1;
        arrow(u, cx + Math.cos(a0) * Ra, cy + Math.sin(a0) * Ra, sgn * k * Math.sin(a0), -sgn * k * Math.cos(a0), AL);
        arrow(u, cx + Math.cos(a1) * Ra, cy + Math.sin(a1) * Ra, -sgn * k * Math.sin(a1), sgn * k * Math.cos(a1), AL);
        if (text) {
          // The figure stands on the far side of the plumb line from the arc.
          u.textAlign = sgn > 0 ? "right" : "left";
          u.globalAlpha = dims;
          const lab = fAng((th * 180) / Math.PI);
          const lx = cx - sgn * (inside ? 2.2 : AL + 5);
          u.fillText(lab, lx, cy - Ra - 1);
          if (flash > 0.02) {
            u.fillStyle = "#ffffff";
            u.globalAlpha = dims * flash;
            u.fillText(lab, lx, cy - Ra - 1);
            u.fillStyle = ink;
          }
        }
        }

        // 3. The diameter of the bead the voice is in, on a leader.
        if (text) {
          const dm = Math.hypot(sim.dia.dx, sim.dia.dy) || 1;
          const dx = sim.dia.dx / dm;
          const dy = sim.dia.dy / dm;
          const tipX = sim.dia.x + dx * sim.dia.r;
          const tipY = sim.dia.y + dy * sim.dia.r;
          const ex = tipX + dx * 7.5;
          const ey = tipY + dy * 7.5;
          u.globalAlpha = dims * 0.85;
          u.beginPath();
          u.moveTo(tipX + dx * AL * 0.8, tipY + dy * AL * 0.8);
          u.lineTo(ex, ey);
          u.lineTo(ex - 3, ey);
          u.stroke();
          arrow(u, tipX, tipY, -dx, -dy, AL);
          const lab = fDia(sim.diaMm);
          const right = ex - 4.2;
          const left = right - lab.length * ADV;
          // The diameter sign, drawn: not every monospace carries U+2300.
          const sr = TEXT * 0.3;
          const sx = left - ADV * 0.75;
          u.beginPath();
          u.arc(sx, ey, sr, 0, TAU);
          u.moveTo(sx - sr * 1.25, ey + sr * 1.45);
          u.lineTo(sx + sr * 1.25, ey - sr * 1.45);
          u.stroke();
          u.textAlign = "left";
          u.globalAlpha = dims;
          u.fillText(lab, left, ey + 0.2);
          if (flash > 0.02) {
            u.fillStyle = "#ffffff";
            u.globalAlpha = dims * flash;
            u.fillText(lab, left, ey + 0.2);
          }
        }
      }

      // --- the EEG strip ---
      {
        // Big, it is a strip chart on the bench to the left. At the size it
        // ships there is no bench: a short length rides just over the worm.
        const bx = clamp((sim.box.l + sim.box.r) / 2, 44, 92);
        const x1 = text ? 1 : bx + 34;
        const x0 = text ? -83 : bx - 34;
        const mid = text ? 109 : sim.box.t - 9;
        const xs = text ? 1 : 1.6;
        const gain = text ? 1 : 1.15;
        const eeg = sim.eeg;
        const dx = (EEG.paper / EEG.fs) * xs;
        const n = Math.min(eeg.count, Math.floor((x1 - x0) / dx));
        u.strokeStyle = ink;
        u.fillStyle = ink;
        u.lineJoin = "round";
        if (n > 1) {
          // The newest sample is at the pen; older paper thins out leftward.
          const parts = 4;
          for (let part = 0; part < parts; part++) {
            const k0 = Math.floor((n * part) / parts);
            const k1 = Math.min(n - 1, Math.floor((n * (part + 1)) / parts));
            if (k1 <= k0) continue;
            const far = (k0 * dx) / (x1 - x0);
            u.globalAlpha = 0.92 * (1 - 0.75 * far * far);
            u.lineWidth = text ? hair * 1.15 : hair;
            u.beginPath();
            u.moveTo(x1 - k0 * dx, mid - eeg.at(k0) * gain);
            for (let k = k0 + 1; k <= k1; k++) u.lineTo(x1 - k * dx, mid - eeg.at(k) * gain);
            u.stroke();
          }
          u.globalAlpha = 1;
          u.beginPath();
          u.arc(x1, mid - eeg.at(0) * gain, text ? 0.95 : Math.max(1, 1.3 / scale), 0, TAU);
          u.fill();
        }
        if (text) {
          // Time marks ride on the paper: every 0.2 s (6 mm, as EEG paper is
          // ruled) and a longer one each second.
          u.lineWidth = hair;
          u.globalAlpha = 0.45;
          const minor = EEG.fs / 5;
          const yb = mid + EEG.clip + 2.4;
          u.beginPath();
          for (let k = eeg.total % minor; k < n; k += minor) {
            const major = (eeg.total - k) % EEG.fs === 0;
            const x = x1 - k * dx;
            u.moveTo(x, yb);
            u.lineTo(x, yb - (major ? 2.6 : 1.1));
          }
          u.moveTo(x0, yb);
          u.lineTo(x1, yb);
          u.stroke();
          const name = BAND_NAME[eeg.band];
          u.textAlign = "left";
          u.globalAlpha = 0.5;
          u.fillText("EEG", x0, mid - EEG.clip - 3.2);
          if (name) {
            u.globalAlpha = 0.95;
            u.fillText(eeg.hz > 0 ? `${name} ${fHz(eeg.hz)}` : name, x0 + 4 * ADV, mid - EEG.clip - 3.2);
          }
        }
      }
      u.restore();

      // =====================================================================
      // OVER THE WORM
      // =====================================================================
      o.save();
      o.lineCap = "butt";
      o.lineJoin = "round";
      o.font = FONT;
      o.textBaseline = "middle";

      // --- curvature comb and osculating circle ---
      if (comb > 0.01) {
        const S = 620;
        const kap = sim.kappa;
        offsetCurve(spine, 0);
        o.strokeStyle = ink;
        o.fillStyle = ink;
        o.lineWidth = hair;
        const step = text ? 1 : 2;
        // The spines.
        o.globalAlpha = comb * 0.6;
        o.beginPath();
        for (let i = 0; i < SPINE_NODES; i += step) {
          o.moveTo(spine[i].x, spine[i].y);
          o.lineTo(spine[i].x + norm[i * 2] * S * kap[i], spine[i].y + norm[i * 2 + 1] * S * kap[i]);
        }
        o.stroke();
        // Their tips, joined.
        o.globalAlpha = comb * 0.95;
        o.lineWidth = hair * 1.2;
        o.beginPath();
        for (let i = 0; i < SPINE_NODES; i++) {
          const x = spine[i].x + norm[i * 2] * S * kap[i];
          const y = spine[i].y + norm[i * 2 + 1] * S * kap[i];
          if (i === 0) o.moveTo(x, y);
          else o.lineTo(x, y);
        }
        o.stroke();
        // The circle that fits the tightest bend.
        const ti = sim.tight;
        const kt = kap[ti];
        if (Math.abs(kt) > 1e-4) {
          const R = 1 / Math.abs(kt);
          const sg = kt > 0 ? 1 : -1;
          const nx = norm[ti * 2];
          const ny = norm[ti * 2 + 1];
          const ccx = spine[ti].x - nx * sg * R;
          const ccy = spine[ti].y - ny * sg * R;
          o.lineWidth = hair;
          if (R < 70) {
            o.globalAlpha = comb * 0.55;
            o.setLineDash([2.2, 1.6]);
            o.beginPath();
            o.arc(ccx, ccy, R, 0, TAU);
            o.stroke();
            o.setLineDash([]);
            o.globalAlpha = comb * 0.8;
            o.beginPath();
            o.moveTo(ccx, ccy);
            o.lineTo(spine[ti].x, spine[ti].y);
            o.moveTo(ccx - 1.8, ccy);
            o.lineTo(ccx + 1.8, ccy);
            o.moveTo(ccx, ccy - 1.8);
            o.lineTo(ccx, ccy + 1.8);
            o.stroke();
          }
          if (text) {
            const tx = spine[ti].x + nx * (S * kt + sg * 3.5);
            const ty = spine[ti].y + ny * (S * kt + sg * 3.5);
            o.textAlign = nx * sg < 0 ? "right" : "left";
            o.globalAlpha = comb;
            o.fillText(fRad(R * MM), tx, ty);
          }
        }
      }

      // --- x-ray: the rig, in a band round the scan line ---
      if (sim.scan >= 0) {
        const sc = sim.scan;
        const top = sim.box.t - 8;
        const bot = Math.min(sim.box.b + 8, 130);
        const ys = lerp(top, bot, sc);
        const gate = smoothstep(sc / 0.08) * (1 - smoothstep((sc - 0.9) / 0.1));
        const B = SCAN.band;
        const w = (y: number) => smoothstep(1 - Math.abs(y - ys) / B) * gate;
        // The flesh goes dark where the beam is.
        const g = o.createLinearGradient(0, ys - B, 0, ys + B);
        g.addColorStop(0, "rgba(21,6,41,0)");
        g.addColorStop(0.5, `rgba(21,6,41,${(0.86 * gate).toFixed(3)})`);
        g.addColorStop(1, "rgba(21,6,41,0)");
        o.fillStyle = g;
        o.fill(silhouette(pose));
        o.strokeStyle = DL.cyanSoft;
        o.fillStyle = "#eaffff";
        o.lineWidth = hair;
        // Beads, as wire.
        for (const q of beads) {
          const a = w(q.y);
          if (a < 0.02) continue;
          o.globalAlpha = a * 0.9;
          o.beginPath();
          o.arc(q.x, q.y, q.r, 0, TAU);
          o.stroke();
        }
        // The spine and its sixteen nodes.
        for (let i = 0; i < SPINE_NODES; i++) {
          const a = w(spine[i].y);
          if (a < 0.02) continue;
          if (i > 0) {
            o.globalAlpha = a * 0.8;
            o.beginPath();
            o.moveTo(spine[i - 1].x, spine[i - 1].y);
            o.lineTo(spine[i].x, spine[i].y);
            o.stroke();
          }
          o.globalAlpha = a;
          const s = Math.max(0.8, 1.1 / scale);
          o.fillRect(spine[i].x - s, spine[i].y - s, s * 2, s * 2);
        }
        // The head's own frame: forward and across.
        const ha = Math.max(w(head.p.y), w(head.p.y - head.r * 0.6), w(head.p.y + head.r * 0.6));
        if (ha > 0.02) {
          o.globalAlpha = ha;
          o.fillStyle = DL.cyanSoft;
          const fl = head.r * 0.95;
          const nl = head.r * 0.8;
          o.beginPath();
          o.moveTo(head.p.x, head.p.y);
          o.lineTo(head.p.x + head.forward.x * (fl - AL * 0.7), head.p.y + head.forward.y * (fl - AL * 0.7));
          o.moveTo(head.p.x, head.p.y);
          o.lineTo(head.p.x + head.normal.x * (nl - AL * 0.7), head.p.y + head.normal.y * (nl - AL * 0.7));
          o.stroke();
          arrow(o, head.p.x + head.forward.x * fl, head.p.y + head.forward.y * fl, head.forward.x, head.forward.y, AL);
          arrow(o, head.p.x + head.normal.x * nl, head.p.y + head.normal.y * nl, head.normal.x, head.normal.y, AL);
          o.beginPath();
          o.arc(head.p.x, head.p.y, 1.3, 0, TAU);
          o.stroke();
        }
        // The beam.
        const lx0 = sim.box.l - 9;
        const lx1 = Math.min(sim.box.r + 9, 127);
        o.globalCompositeOperation = "lighter";
        o.globalAlpha = gate * 0.9;
        o.drawImage(glow, lx0, ys - 3.2, lx1 - lx0, 6.4);
        o.globalAlpha = gate;
        o.fillStyle = "#eaffff";
        o.fillRect(lx0, ys - hair * 0.6, lx1 - lx0, hair * 1.2);
        o.globalCompositeOperation = "source-over";
      }

      // --- the reticle: brackets on the bounding box, and what they locked ---
      {
        const a = Math.max(sim.lockAlpha(), text ? smoothstep(f.sig.think) * 0.85 : 0);
        if (a > 0.01) {
          const sp = sim.lockSpread();
          const pad = 4 + sp;
          const l = sim.box.l - pad;
          const t = sim.box.t - pad;
          const r = Math.min(sim.box.r + pad, 127.3);
          const b = Math.min(sim.box.b + pad, 129.3);
          const len = clamp(Math.min(r - l, b - t) * 0.16, 5, 9);
          o.strokeStyle = ink;
          o.lineWidth = Math.max(hair * 1.5, 0.75);
          o.globalAlpha = a;
          o.beginPath();
          o.moveTo(l, t + len); o.lineTo(l, t); o.lineTo(l + len, t);
          o.moveTo(r - len, t); o.lineTo(r, t); o.lineTo(r, t + len);
          o.moveTo(r, b - len); o.lineTo(r, b); o.lineTo(r - len, b);
          o.moveTo(l + len, b); o.lineTo(l, b); o.lineTo(l, b - len);
          o.stroke();
          if (text && sim.lockAlpha() > 0.01) {
            // The readout plate, as the room prints it: part and measured size.
            const w = fBoxW((sim.box.r - sim.box.l) * MM);
            const h = fBoxH((sim.box.b - sim.box.t) * MM);
            const chars = 5 + w.length + 1 + h.length;
            const cw = chars * ADV + 4.4;
            const ch = TEXT + 2.6;
            // Beside the foot of the box, clear of everything drawn above
            // the head: on the right if there is room, else on the left.
            const px = r + 2.4 + cw <= 127.5 ? r + 2.4 : l - 2.4 - cw;
            const py = b - ch;
            o.globalAlpha = sim.lockAlpha() * 0.92;
            o.fillStyle = DL.well;
            o.fillRect(px, py, cw, ch);
            o.lineWidth = hair * 0.6;
            o.globalAlpha = sim.lockAlpha() * 0.45;
            o.strokeRect(px, py, cw, ch);
            o.globalAlpha = sim.lockAlpha();
            o.fillStyle = ink;
            o.textAlign = "left";
            o.fillText(`WORM ${w}×${h}`, px + 2.2, py + ch / 2 + 0.2);
          }
        }
      }

      // --- PASS ---
      if (sim.stamp > 0.01) {
        const t = sim.stampAge;
        // A stamp comes down big and lands: one overshoot, then it is ink.
        const s = 1 + 0.9 * Math.exp(-15 * t) * Math.cos(11 * t);
        const cx = sim.box.l - (text ? 24 : 8);
        const cy = sim.box.t + (text ? -3 : 2);
        o.translate(cx, cy);
        o.rotate(-0.2);
        o.scale(s, s);
        o.globalAlpha = sim.stamp * 0.95;
        o.strokeStyle = DL.lemon;
        o.fillStyle = DL.lemon;
        o.lineCap = "round";
        if (text) {
          const w = 31;
          const h = 10.5;
          o.lineWidth = hair * 2.2;
          o.strokeRect(-w / 2, -h / 2, w, h);
          o.lineWidth = hair;
          o.strokeRect(-w / 2 + 1.3, -h / 2 + 1.3, w - 2.6, h - 2.6);
          o.lineWidth = hair * 2.6;
          o.beginPath();
          o.moveTo(-w / 2 + 3.6, 0.2);
          o.lineTo(-w / 2 + 5.8, 2.4);
          o.lineTo(-w / 2 + 9.6, -2.6);
          o.stroke();
          o.font = `700 ${TEXT * 1.5}px "JetBrains Mono", ui-monospace, monospace`;
          o.textAlign = "left";
          o.fillText("PASS", -w / 2 + 11.6, 0.4);
        } else {
          // Too small for a word: the tick alone.
          o.lineWidth = Math.max(2 / scale, 1.4);
          o.beginPath();
          o.moveTo(-5, 0);
          o.lineTo(-1.5, 4);
          o.lineTo(6, -6);
          o.stroke();
        }
      }
      o.restore();
    },
    event(e) {
      if (e === "glint" || e === "pet") sim.xray();
    },
    settled: () => !sim.moving(),
    dispose() {
      watch?.disconnect();
      watch = null;
      art = null;
    },
  };
  return fx;
};

export default specimenFx;
