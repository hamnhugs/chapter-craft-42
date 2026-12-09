import { BASE_Y, CX, type Shape, type Vec } from "../wormGeometry";
import type { Mood } from "../wormAnimator";
import { beadsOf, clamp, curl2, fxOverride, mouthOf, silhouette, smoothstep, tipsOf, type WormFx, type WormFxFactory, type WormFxFrame } from "../wormFx";
import { DUST, MOTES, SETTLE, STRIKE_AFTER_MS, rng } from "@/components/themes/desolateLabRoom";

/**
 * DUST — nobody has been here, and you can tell for how long.
 *
 * The room's law is dust: a film of it on everything, wiped by the hand,
 * settling back over eighty seconds. The worm's whole life is events and then
 * stillness (it stops dead 4.8 s after the last thing that happened), and this
 * room makes both of those visible:
 *
 * 1. STILLNESS GATHERS DUST. Dust falls from above, so it lies only on what
 *    faces up (Hsu & Wong 1995, "Simulating dust accumulation": the amount is
 *    the surface's exposure to the sky, times noise). Left alone, a cap of it
 *    builds on the top of the head, on the shoulder of every bead, on the
 *    feeler tips and against the foot of the tail, in REAL time — the same
 *    eighty seconds the room takes. The still drawing is therefore a clock:
 *    it shows how long the worm has been left alone.
 *
 * 2. EVERYTHING THAT HAPPENS DISTURBS IT. Each part of the body sheds dust in
 *    proportion to how fast it is actually moving, so a nod drops a little off
 *    the head and a pop throws nearly all of it. A touch wipes it. And SPEECH
 *    blows it: the attack of each syllable in the voice envelope (the plosive)
 *    puffs dust off the floor in front of the mouth, until there is none left
 *    to blow — a worm that has been talking for a while is a clean worm in
 *    clean air.
 *
 * 3. WHAT IS SHAKEN OFF HANGS IN THE LIGHT. A tube off to the upper left
 *    throws a shaft across the worm. The shaft itself is nearly invisible; it
 *    is the motes crossing it that show where it is (the Tyndall effect).
 *    Visible motes do not fall — Stokes drag carries them on the room's air —
 *    so they are advected by curl noise with only a slow settle.
 *
 * 4. MOTION LEAVES AFTERGLOW. The annex's screens are long-persistence CRTs.
 *    A fast move leaves the last few silhouettes burning on the dark and
 *    decaying the way a phosphor does: a quick exponential flash, then a slow
 *    power-law tail. A still worm has no ghost.
 *
 * 5. THE TUBE. Asleep, the tube is off: the worm is a dim shape gathering dust
 *    three times as fast. Waking strikes it like a glow-starter fluorescent —
 *    the ends glow orange, one to three failed flashes, then it catches.
 *
 * Under reduced motion: the dust as it lies, and nothing else.
 */

// --- the dust ----------------------------------------------------------------

/** The parts of the worm dust is counted on: six beads tail to neck, the
 *  head, and the two feeler tips. Each keeps its own depth, because each is
 *  shaken by its own motion. */
export const HEAD = 6;
export const PARTS = 9;

export interface Part {
  x: number;
  y: number;
  r: number;
}

/** The clock. The room keeps a wipe clean for `hold`, then lets it settle
 *  until `done` (desolateLabRoom SETTLE); the worm keeps the same two numbers.
 *  Asleep the hold is short and the dust comes three times as fast: nothing
 *  moves in a sleeping body, and the eye should find it changed on waking. */
export const GATHER = {
  hold: SETTLE.hold / 1000,
  span: (SETTLE.done - SETTLE.hold) / 1000,
  sleepHold: 3,
  sleepRate: 3,
  tick: SETTLE.tick,
} as const;

/** Shedding. A part moving slower than `from` view units a second keeps its
 *  dust (idle sway is about 5–10); the loss rate climbs with the square of the
 *  excess, which is what makes a nod (≈50) cost a fifth of the head's dust and
 *  a pop (≈150) nearly all of it. */
export const SHAKE = { from: 18, span: 60, rate: 6 } as const;

/** Motes thrown per unit of dust lost, by part: the head holds most of it. */
const YIELD = [3, 4, 5, 5, 5, 4, 30, 2, 2] as const;

/** Speech. `attack` is how fast the voice envelope must be rising (per
 *  second) to count as a consonant bursting; each mote blown costs the floor
 *  drift (then the head) `cost` of its dust. */
export const PUFF = { attack: 2.2, rate: 1.5, cost: 0.01 } as const;

// --- the air -------------------------------------------------------------------

export interface Mote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  seed: number;
  /** Tumbling rate: how fast it glints. */
  spin: number;
  /** A clump shaken out of the fitting: it falls, and lands on the worm. */
  fall: boolean;
  /** Not one speck but the cloud of them too fine to see singly. */
  haze: boolean;
}

/** Room air. `tau` is how long a thrown mote takes to give up its own
 *  velocity and take the air's (for a real 10 µm mote that is a third of a
 *  millisecond; a third of a second reads as "thrown, then hanging").
 *  `settle` is the fall once it has: slow enough that most never land. */
export const AIR = { swirl: 9, tau: 0.34, settle: 1.6, ambient: 9, ambientRate: 4 } as const;

/** A mote's brightness over its life: it is there at once (it was thrown, not
 *  born) and then thins away. */
export function moteGlow(age: number, life: number): number {
  const t = age / life;
  if (t <= 0 || t >= 1) return 0;
  return Math.min(1, age / 0.06) * Math.min(1, (1 - t) / 0.7);
}

/** The shaft of light: from the tube, down across the worm to the floor.
 *  0..1 — how brightly a mote at (x, y) is lit. Widens as it falls, like any
 *  beam from a source that is not a point. */
export const SHAFT = { ax: -26, ay: -70, bx: 77, by: 112, w0: 8, w1: 40 } as const;
const SHAFT_LEN = Math.hypot(SHAFT.bx - SHAFT.ax, SHAFT.by - SHAFT.ay);
const SHAFT_DX = (SHAFT.bx - SHAFT.ax) / SHAFT_LEN;
const SHAFT_DY = (SHAFT.by - SHAFT.ay) / SHAFT_LEN;
export function shaftAt(x: number, y: number): number {
  const px = x - SHAFT.ax;
  const py = y - SHAFT.ay;
  const u = (px * SHAFT_DX + py * SHAFT_DY) / SHAFT_LEN;
  if (u <= 0) return 0;
  const d = Math.abs(px * SHAFT_DY - py * SHAFT_DX);
  const w = SHAFT.w0 + (SHAFT.w1 - SHAFT.w0) * u;
  if (d >= w) return 0;
  const q = 1 - (d / w) * (d / w);
  return q * q * smoothstep(u / 0.2);
}

// --- afterglow -----------------------------------------------------------------

/** One stored silhouette. The sim keeps only its age; the drawing keeps the
 *  path under the same `id`. */
export interface Ghost {
  id: number;
  age: number;
  /** How fast the worm was going when it left this pose, 0..1. */
  gain: number;
}

/** A pose is kept only if the worm is moving faster than `speed` and has
 *  travelled `step` since the last one kept, so a swaying worm leaves nothing. */
export const GHOST = { max: 14, step: 2, speed: 26, fullSpeed: 90, every: 1 / 45, life: 1.3 } as const;

/**
 * Phosphor decay, stylised from P31 / P7: a fast exponential (the flash) plus
 * a slow inverse power law (the persistence), I = A·exp(−t/τ1) + B/(1+t/τ2)^n.
 * Returned as { flash, tail } so the drawing can colour the two differently;
 * the tail is windowed to exactly zero at GHOST.life, because a power law
 * never gets there and the frame loop has to stop.
 */
export const PHOSPHOR = { A: 0.9, t1: 0.04, B: 0.1, t2: 0.15, n: 1.2 } as const;
export function afterglow(age: number): { flash: number; tail: number } {
  if (age < 0 || age >= GHOST.life) return { flash: 0, tail: 0 };
  const window = 1 - smoothstep((age - GHOST.life * 0.55) / (GHOST.life * 0.45));
  return {
    flash: PHOSPHOR.A * Math.exp(-age / PHOSPHOR.t1),
    tail: (PHOSPHOR.B / Math.pow(1 + age / PHOSPHOR.t2, PHOSPHOR.n)) * window,
  };
}

// --- the tube --------------------------------------------------------------------

/**
 * A glow-starter fluorescent striking. The starter heats the cathodes first
 * (`glow`: the ends go orange), then tries the arc: it fails `n` times, a
 * short weak flash each, `gap` apart, and catches on the next. Once caught the
 * tube is at about 70 % and warms to full over `warm`.
 *
 * `gap` is 0.38 s, so nothing here flashes faster than 2.7 times a second
 * (WCAG 2.3.1 allows three), and what flashes is a hairline and a faint shaft.
 */
export const TUBE = { glow: 0.3, gap: 0.38, flash: 0.06, weak: 0.55, caught: 0.7, warm: 0.9, off: 0.22 } as const;
export function strikeLight(t: number, n: number): { light: number; ember: number; done: boolean } {
  const caught = TUBE.glow + n * TUBE.gap;
  if (t >= caught) {
    const w = (t - caught) / TUBE.warm;
    return { light: TUBE.caught + (1 - TUBE.caught) * smoothstep(w), ember: 1 - smoothstep((t - caught) / 0.5), done: w >= 1 };
  }
  const ember = smoothstep(t / TUBE.glow);
  if (t < TUBE.glow) return { light: 0, ember, done: false };
  const since = (t - TUBE.glow) % TUBE.gap;
  return { light: since < TUBE.flash ? TUBE.weak : 0, ember, done: false };
}

// --- the simulation ----------------------------------------------------------------

export interface DustInput {
  dt: number;
  mood: Mood;
  /** Motion budget: nothing travels once this is spent. */
  budget: number;
  /** PARTS of them: beads tail to neck, head, feeler tips. */
  parts: Part[];
  mouth: { at: Vec; out: Vec };
  voice: number;
  think: number;
}

export class DustSim {
  /** 0..1 per part: how deep the dust lies. */
  dust = new Float32Array(PARTS);
  /** 0..1: the drift against the foot of the tail. */
  floor = 0;
  motes: Mote[] = [];
  ghosts: Ghost[] = [];
  /** 0..1: how lit the tube is. 0..1: how orange its ends are. */
  light = 1;
  ember = 0;
  /** 0..1, decaying: a cheer's shaft is brighter for a moment. */
  boost = 0;
  /** Fastest any part is moving, view units a second. */
  speed = 0;

  private quiet = 0;
  private strikeT = -1;
  private strikeN = 1;
  private flickT = -1;
  private prev: { x: number; y: number; vx: number; vy: number; ok: boolean }[] = [];
  private owe = new Float32Array(PARTS);
  private owePuff = 0;
  private oweAir = 0;
  private oweThink = 0;
  private lastVoice = 0;
  private lastMood: Mood | null = null;
  private lastParts: Part[] = [];
  private travel = 0;
  private sinceGhost = 1;
  private ghostId = 0;
  private t = 0;

  constructor(private rand: () => number) {
    for (let k = 0; k < PARTS; k++) this.prev.push({ x: 0, y: 0, vx: 0, vy: 0, ok: false });
  }

  /** Pin every depth (the lab's `thick` and `clean`, and a remount). */
  fill(level: number) {
    this.dust.fill(clamp(level, 0, 1));
    this.floor = clamp(level, 0, 1);
  }

  /** `sec` of real time has passed: the dust that fell in it. */
  gather(sec: number, asleep: boolean) {
    if (!(sec > 0)) return;
    const hold = asleep ? GATHER.sleepHold : GATHER.hold;
    const before = this.quiet;
    this.quiet += sec;
    const counted = this.quiet - Math.max(before, hold);
    if (counted <= 0) return;
    const add = (counted / GATHER.span) * (asleep ? GATHER.sleepRate : 1);
    for (let k = 0; k < PARTS; k++) this.dust[k] = Math.min(1, this.dust[k] + add);
    this.floor = Math.min(1, this.floor + add * 0.8);
  }

  /** True once there is no more dust to fall: the slow tick can stop. */
  full(): boolean {
    if (this.floor < 1) return false;
    for (let k = 0; k < PARTS; k++) if (this.dust[k] < 1) return false;
    return true;
  }

  private mote(x: number, y: number, vx: number, vy: number, life = 0, fall = false) {
    if (this.motes.length >= MOTES.max) this.motes.shift();
    const r = this.rand;
    this.motes.push({
      x,
      y,
      vx,
      vy,
      age: 0,
      life: life || (MOTES.life[0] + r() * (MOTES.life[1] - MOTES.life[0])) / 1000,
      seed: r() * 100,
      spin: 3 + r() * 7,
      fall,
      haze: false,
    });
  }

  /** The fine part of a cloud, round one part: `n` soft puffs of it. */
  private cloud(p: Part, n: number) {
    for (let i = 0; i < n; i++) {
      const r = this.rand;
      const a = -Math.PI * r();
      this.mote(p.x + Math.cos(a) * p.r * 0.8, p.y + Math.sin(a) * p.r * 0.8, Math.cos(a) * (10 + r() * 22), Math.sin(a) * (8 + r() * 18), 0.9 + r() * 0.9);
      this.motes[this.motes.length - 1].haze = true;
    }
  }

  /** Dust leaving the upward face of one part. */
  private throwFrom(p: Part, vx: number, vy: number, burst: number) {
    const r = this.rand;
    const u = r() * 2 - 1;
    const up = Math.sqrt(1 - u * u);
    const s = Math.hypot(vx, vy);
    const k = s > 80 ? 80 / s : 1;
    // Off the surface along its normal, plus some of the part's own motion.
    const out = burst * (0.35 + r() * 1.1);
    this.mote(p.x + u * p.r * 0.95, p.y - p.r * up * (0.8 + r() * 0.3), vx * k * 0.45 + (u + (u < 0 ? -0.35 : 0.35)) * out + (r() - 0.5) * 6, vy * k * 0.45 - up * out * 0.8 - r() * 5);
  }

  /** Knock `frac` of the dust off every part at once (a pop, a cheer). */
  shake(frac: number, air: boolean) {
    const f = clamp(frac, 0, 1);
    const hp = this.lastParts[HEAD];
    if (air && hp && f > 0.4 && this.dust[HEAD] > 0.15) {
      this.cloud(hp, Math.round(7 * f * this.dust[HEAD]));
      if (this.lastParts[3]) this.cloud(this.lastParts[3], Math.round(4 * f * this.dust[3]));
    }
    for (let k = 0; k < PARTS; k++) {
      const lost = this.dust[k] * f;
      if (lost <= 0) continue;
      this.dust[k] -= lost;
      this.quiet = 0;
      const p = this.lastParts[k];
      if (!air || !p) continue;
      this.owe[k] += lost * YIELD[k];
      while (this.owe[k] >= 1) {
        this.owe[k] -= 1;
        this.throwFrom(p, 0, 0, 30 + 60 * f);
      }
    }
  }

  /** A hand: everything goes, in one cloud. */
  wipe(air: boolean) {
    this.shake(1, air);
    this.floor *= 0.3;
    this.quiet = 0;
  }

  /** The fitting is knocked: a little of what lay on it comes down. */
  private sift(head: Part) {
    for (let i = 0; i < 12; i++) {
      const r = this.rand;
      this.mote(head.x + (r() - 0.5) * head.r * 1.7, head.y - head.r - 16 - r() * 50, (r() - 0.5) * 3, 30 + r() * 18, 3, true);
    }
  }

  /** Start the tube striking (waking, or the first mount after a long time). */
  strike() {
    this.strikeT = 0;
    this.strikeN = 1 + Math.floor(this.rand() * 3);
    this.light = 0;
    this.ember = 0;
  }

  step(i: DustInput) {
    const { dt } = i;
    this.t += dt;
    const live = i.budget > 0.02;
    const head = i.parts[HEAD];

    // --- what just changed ---
    if (i.mood !== this.lastMood) {
      const from = this.lastMood;
      this.lastParts = i.parts;
      if (from === null) {
        if (i.mood === "sleep") this.light = 0;
      } else {
        if (from === "sleep" && live) this.strike();
        if (i.mood === "cheer") {
          this.shake(0.92, live);
          if (live) this.boost = 1;
        }
        if (i.mood === "oops" && live && head) {
          this.flickT = 0;
          this.sift(head);
        }
      }
      this.lastMood = i.mood;
    }
    this.lastParts = i.parts;

    // --- the tube ---
    if (i.mood === "sleep") {
      this.strikeT = -1;
      this.ember = 0;
      this.light = live ? Math.max(0, this.light - dt / TUBE.off) : 0;
    } else if (this.strikeT >= 0 && live) {
      this.strikeT += dt;
      const s = strikeLight(this.strikeT, this.strikeN);
      this.light = s.light;
      this.ember = s.ember;
      if (s.done) this.strikeT = -1;
    } else {
      this.strikeT = -1;
      this.light = 1;
      this.ember = 0;
    }
    if (this.flickT >= 0) {
      // One dip, 90 ms: a ballast hiccup, not a strobe.
      this.flickT += dt;
      if (this.flickT > 0.1 && this.flickT < 0.19) this.light *= 0.35;
      if (this.flickT > 0.3 || !live) this.flickT = -1;
    }
    this.boost = live ? Math.max(0, this.boost - dt / 1.8) : 0;

    // --- shaking: each part sheds by its own speed ---
    let fastest = 0;
    let moved = 0;
    for (let k = 0; k < PARTS && k < i.parts.length; k++) {
      const p = i.parts[k];
      const q = this.prev[k];
      if (q.ok && dt > 0) {
        q.vx = (p.x - q.x) / dt;
        q.vy = (p.y - q.y) / dt;
        const sp = Math.hypot(q.vx, q.vy);
        if (sp > fastest) fastest = sp;
        if (k === HEAD || k === 3) moved += sp * dt * 0.5;
        const ex = (sp - SHAKE.from) / SHAKE.span;
        if (ex > 0 && this.dust[k] > 0) {
          const lost = this.dust[k] * (1 - Math.exp(-ex * ex * SHAKE.rate * dt));
          this.dust[k] -= lost;
          if (this.dust[k] < 0.004) this.dust[k] = 0;
          if (lost > 0.002) this.quiet = 0;
          if (live) {
            this.owe[k] += lost * YIELD[k];
            while (this.owe[k] >= 1) {
              this.owe[k] -= 1;
              this.throwFrom(p, q.vx, q.vy, 22);
            }
          }
        }
      }
      q.x = p.x;
      q.y = p.y;
      q.ok = true;
    }
    this.speed = fastest;

    // --- speech blows it ---
    if (live && i.mood === "speak" && i.voice > 0.04 && dt > 0) {
      const attack = (i.voice - this.lastVoice) / dt;
      if (attack > PUFF.attack) this.owePuff += (attack - PUFF.attack) * dt * PUFF.rate * 6;
      while (this.owePuff >= 1) {
        this.owePuff -= 1;
        // The drift on the floor in front of it goes first, then its own head.
        if (this.floor >= PUFF.cost) this.floor -= PUFF.cost;
        else if (head && this.dust[HEAD] >= PUFF.cost) this.dust[HEAD] -= PUFF.cost;
        else {
          this.owePuff = 0;
          break;
        }
        this.quiet = 0;
        const r = this.rand;
        const ang = Math.atan2(i.mouth.out.y, i.mouth.out.x) + (r() - 0.5) * 0.9;
        const s = (26 + 70 * i.voice) * (0.5 + r());
        const low = r() < 0.55;
        this.mote(i.mouth.at.x + i.mouth.out.x * 4 + (r() - 0.5) * 4, low ? BASE_Y + 4 - r() * 5 : i.mouth.at.y + (r() - 0.5) * 5, Math.cos(ang) * s, Math.sin(ang) * s - (low ? 10 + r() * 16 : 0));
      }
    }
    this.lastVoice = i.voice;

    // --- the room's own air: a few motes are always crossing the shaft ---
    if (live && this.light > 0.5 && this.motes.length < AIR.ambient) {
      this.oweAir += dt * AIR.ambientRate * i.budget;
      while (this.oweAir >= 1) {
        this.oweAir -= 1;
        const r = this.rand;
        const u = 0.3 + r() * 0.62;
        const w = (SHAFT.w0 + (SHAFT.w1 - SHAFT.w0) * u) * (r() * 2 - 1) * 1.1;
        this.mote(SHAFT.ax + SHAFT_DX * SHAFT_LEN * u + SHAFT_DY * w, SHAFT.ay + SHAFT_DY * SHAFT_LEN * u - SHAFT_DX * w, (r() - 0.5) * 3, (r() - 0.5) * 3);
      }
    }

    // --- thinking stirs a slow vortex over the head ---
    const stir = live && head ? clamp(i.think, 0, 1) : 0;
    const cx = head ? head.x - 1 : 0;
    const cy = head ? head.y - head.r - 13 : 0;
    if (stir > 0.05) {
      this.oweThink += dt * 15 * stir;
      while (this.oweThink >= 1) {
        this.oweThink -= 1;
        const r = this.rand;
        const a = r() * Math.PI * 2;
        const d = 6 + r() * 17;
        // Lifted off the head if there is any there to lift.
        if (this.dust[HEAD] > 0.01) this.dust[HEAD] = Math.max(0, this.dust[HEAD] - 0.006);
        this.mote(cx + Math.cos(a) * d * 1.5, cy + Math.sin(a) * d * 0.55, -Math.sin(a) * 14, Math.cos(a) * 5, 2.2 + r() * 1.4);
      }
    }

    for (let k = this.motes.length - 1; k >= 0; k--) {
      const m = this.motes[k];
      m.age += dt;
      if (m.age >= m.life || !live || m.y > BASE_Y + 8) {
        this.motes.splice(k, 1);
        continue;
      }
      if (m.fall) {
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        if (head && m.y >= head.y - head.r * 0.92 && Math.abs(m.x - head.x) < head.r) {
          // Landed: it is dust on the worm again.
          this.dust[HEAD] = Math.min(1, this.dust[HEAD] + 0.035);
          this.motes.splice(k, 1);
        }
        continue;
      }
      const c = curl2(m.x * 0.035 + m.seed, m.y * 0.035 + this.t * 0.12);
      let ux = c.x * AIR.swirl;
      let uy = c.y * AIR.swirl + AIR.settle;
      if (stir > 0.02) {
        // A flattened ring seen from the side: round the centre, and held to it.
        const rx = (m.x - cx) / 1.5;
        const ry = (m.y - cy) / 0.55;
        const d = Math.hypot(rx, ry);
        const near = stir * (1 - smoothstep((d - 22) / 16));
        if (near > 0) {
          const w = 1.5;
          ux += (-ry * w * 1.5 - rx * 0.25 * (d > 14 ? 1 : -0.4)) * near;
          uy += (rx * w * 0.55 - ry * 0.5 * 0.55 - AIR.settle) * near;
        }
      }
      const e = Math.min(1, dt / AIR.tau);
      m.vx += (ux - m.vx) * e;
      m.vy += (uy - m.vy) * e;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
    }

    // --- afterglow: keep this pose if the worm is leaving it fast ---
    this.sinceGhost += dt;
    this.travel += moved;
    if (live && fastest > GHOST.speed && this.travel >= GHOST.step && this.sinceGhost >= GHOST.every) {
      if (this.ghosts.length >= GHOST.max) this.ghosts.shift();
      this.ghosts.push({ id: ++this.ghostId, age: 0, gain: smoothstep((fastest - GHOST.speed) / (GHOST.fullSpeed - GHOST.speed)) });
      this.travel = 0;
      this.sinceGhost = 0;
    }
    if (fastest <= GHOST.speed) this.travel = 0;
    for (let k = this.ghosts.length - 1; k >= 0; k--) {
      const g = this.ghosts[k];
      g.age += dt;
      if (g.age >= GHOST.life || !live) this.ghosts.splice(k, 1);
    }
  }

  /** The id of the newest ghost, so the drawing knows to keep a path for it. */
  newest(): number {
    return this.ghostId;
  }

  moving(): boolean {
    return this.motes.length > 0 || this.ghosts.length > 0 || this.strikeT >= 0 || this.flickT >= 0 || this.boost > 0 || (this.lastMood === "sleep" && this.light > 0);
  }
}

// --- the drawing -----------------------------------------------------------------

const [DR, DG, DB] = DUST.color;
/** Dust in the tube's light is paler than dust on a dark screen. */
const DUST_LIT = `rgb(${Math.min(255, DR + 44)},${Math.min(255, DG + 44)},${Math.min(255, DB + 42)})`;
/** The lip of a layer of dust throws a hair of shadow on what it lies on. */
const DUST_LIP = "rgba(40,38,36,0.34)";
const VOID = "rgb(11,11,11)";
/** The facility's one hue, for the phosphor's tail (an orange long-persistence
 *  radar phosphor, P19, rather than P7's green: the annex has one colour). */
const SIGNAL: [number, number, number] = [221, 118, 96];
const FLASH: [number, number, number] = [214, 232, 255];

/** How deep the dust can get on each kind of shape, as a share of its radius
 *  (the head's cap is the thing that reads at 64 px). */
const DEPTH = { head: 0.4, bead: 0.44, tip: 0.7, body: 2.6 } as const;

/** Room round the worm's own box on the scratch canvas, view units. */
const PAD = 12;
const BOX_W = 120 + PAD + 8;
const BOX_H = 130 + PAD;

/** A soft disc, drawn once (no canvas filter on Safari, and blur is slow). */
function glowSprite(r: number, g: number, b: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 48;
  const x = c.getContext("2d")!;
  const grad = x.createRadialGradient(24, 24, 0, 24, 24, 24);
  grad.addColorStop(0, `rgba(${r},${g},${b},1)`);
  grad.addColorStop(0.3, `rgba(${r},${g},${b},0.5)`);
  grad.addColorStop(0.65, `rgba(${r},${g},${b},0.13)`);
  grad.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = grad;
  x.fillRect(0, 0, 48, 48);
  return c;
}

/** The shaft, baked over the whole canvas at half a pixel per view unit:
 *  `shaftAt` as alpha, faintly streaked along its length the way a beam
 *  through dirty air is. */
function shaftSprite(x0: number, y0: number, w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w / 2);
  c.height = Math.ceil(h / 2);
  const g = c.getContext("2d")!;
  const img = g.createImageData(c.width, c.height);
  const rand = rng(31);
  const streak = Float32Array.from({ length: 64 }, () => 0.72 + 0.28 * rand());
  for (let j = 0; j < c.height; j++) {
    for (let i = 0; i < c.width; i++) {
      const x = x0 + i * 2 + 1;
      const y = y0 + j * 2 + 1;
      const a = shaftAt(x, y);
      if (a <= 0) continue;
      // Streaks fan out from the tube: index them by angle off the axis.
      const px = x - SHAFT.ax;
      const py = y - SHAFT.ay;
      const along = px * SHAFT_DX + py * SHAFT_DY;
      const across = px * SHAFT_DY - py * SHAFT_DX;
      const s = streak[Math.floor(32 + (across / Math.max(along, 1)) * 70) & 63];
      const o = (j * c.width + i) * 4;
      img.data[o] = 226;
      img.data[o + 1] = 232;
      img.data[o + 2] = 230;
      img.data[o + 3] = Math.round(255 * a * s);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** A tile of grain to cut the dust with, so it is specks and not paint.
 *  `cover` is the share of pixels that keep any dust at all. */
function grainTile(seed: number, cover: number, lo: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const g = c.getContext("2d")!;
  const img = g.createImageData(96, 96);
  const rand = rng(seed);
  for (let i = 0; i < 96 * 96; i++) {
    const keep = rand() < cover;
    const a = keep ? lo + (1 - lo) * rand() : 0;
    img.data[i * 4 + 3] = Math.round(255 * a);
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** Scanlines for the afterglow: two lit rows, one dark. */
function scanTile(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 1;
  c.height = 3;
  const g = c.getContext("2d")!;
  g.fillStyle = "rgba(0,0,0,0.6)";
  g.fillRect(0, 2, 1, 1);
  return c;
}

/** What the session remembers between mounts, so the clock survives the chat
 *  being closed and opened again. */
let memory: { dust: Float32Array; floor: number; at: number } | null = null;

const dustFx: WormFxFactory = (host) => {
  const sim = new DustSim(host.rng);
  const white = glowSprite(232, 238, 240);
  const orange = glowSprite(255, 150, 70);
  const shaftX = -118;
  const shaftY = -96;
  const shaft = shaftSprite(shaftX, shaftY, 246, 226);
  const tiles = [grainTile(7, 1, 0.82), grainTile(8, 0.62, 0.4), grainTile(9, 0.24, 0.5)];
  const scratch = document.createElement("canvas");
  const sx = scratch.getContext("2d");
  const grains = sx ? tiles.map((t) => sx.createPattern(t, "repeat")) : [];
  const scan = host.under.createPattern(scanTile(), "repeat");
  const paths = new Map<number, Path2D>();
  const flecks = (() => {
    const r = rng(5);
    return Array.from({ length: 22 }, () => {
      const side = r() < 0.72 ? -1 : 1;
      const d = Math.pow(r(), 1.6);
      return { x: CX + side * (5 + d * (side < 0 ? 78 : 44)), y: BASE_Y + 5.2 + r() * 2.6, a: 0.35 + 0.65 * r(), near: 1 - d };
    });
  })();

  // Where the clock starts. A worm nobody has looked at this session has been
  // alone a while already; one that was looked at a minute ago has a minute's
  // more dust than it had then.
  const pin = fxOverride();
  const now0 = performance.now();
  let wantStrike = pin === "strike";
  if (pin === "thick") sim.fill(1);
  else if (pin === "clean") sim.fill(0);
  else if (memory) {
    sim.dust.set(memory.dust);
    sim.floor = memory.floor;
    sim.gather(GATHER.hold + (now0 - memory.at) / 1000, false);
    if (now0 - memory.at >= STRIKE_AFTER_MS) wantStrike = true;
  } else sim.fill(0.5);
  let lastReal = now0;
  let clock = 0;
  let tickDue = 0;
  let lastNewest = sim.newest();
  const parts: Part[] = [];

  /** Trace one of the worm's shapes on a context (no Path2D for circles). */
  const trace = (ctx: CanvasRenderingContext2D, s: Shape, p: Path2D | null, clip: boolean) => {
    if (p) {
      if (clip) ctx.clip(p);
      else ctx.fill(p);
      return;
    }
    if (s.k !== "circle") return;
    ctx.beginPath();
    ctx.arc(s.cx, s.cy, s.r, 0, Math.PI * 2);
    if (clip) ctx.clip();
    else ctx.fill();
  };

  const depthOf = (s: Shape): number => {
    if (s.key === "head") return sim.dust[HEAD] * 16.2 * DEPTH.head;
    if (s.key === "body") return ((sim.dust[1] + sim.dust[4]) / 2) * DEPTH.body;
    if (s.k !== "circle") return 0;
    if (s.key === "antennaTipL") return sim.dust[7] * s.r * DEPTH.tip;
    if (s.key === "antennaTipR") return sim.dust[8] * s.r * DEPTH.tip;
    return sim.dust[Number(s.key.slice(4))] * s.r * DEPTH.bead;
  };

  /**
   * The cap. For each solid shape, in the order the worm is painted: whatever
   * dust lay under it is hidden by it; then the shape is filled with dust and
   * the SAME shape, moved down by the depth, is cut back out. What is left is
   * a sliver along every edge that faces up and nothing on an edge that faces
   * sideways or down — exposure to the sky, for the price of two fills.
   * Three passes at three depths, each cut with coarser grain, thin it out
   * downward the way real dust thins on a curve.
   */
  const drawDust = (o: CanvasRenderingContext2D, f: WormFxFrame, dim: number) => {
    if (!sx) return;
    const k = host.scale();
    const w = Math.max(1, Math.round(BOX_W * k));
    const h = Math.max(1, Math.round(BOX_H * k));
    if (scratch.width !== w || scratch.height !== h) {
      scratch.width = w;
      scratch.height = h;
    }
    const solid: { s: Shape; p: Path2D | null; d: number }[] = [];
    let any = false;
    for (const s of f.pose.shapes) {
      const isTip = s.key.startsWith("antennaTip");
      if (!(s.key === "body" || s.key === "head" || s.key.startsWith("bead") || isTip)) continue;
      const d = depthOf(s);
      if (d > 0.05) any = true;
      solid.push({ s, p: s.k === "path" ? new Path2D(s.d) : null, d });
    }
    if (any) {
      // Small, a device pixel is half a view unit or more: fewer, denser passes.
      const small = k < 1.4;
      const passes = small
        ? [
            { mul: 0.8, tile: 0, a: 1, lip: 0.9, up: 1 },
            { mul: 1.3, tile: 1, a: 0.9, lip: 0, up: 0 },
          ]
        : [
            { mul: 0.55, tile: 0, a: 1, lip: 0.6, up: 1 },
            { mul: 1, tile: 1, a: 0.9, lip: 0, up: 0.6 },
            { mul: 1.75, tile: 2, a: 0.8, lip: 0, up: 0 },
          ];
      // Dust has thickness: it also stands a little PROUD of the outline, and
      // against the dark that is the line the eye finds first. Never thinner
      // than a device pixel.
      const proud = clamp(1 / k, 1, 1.9);
      // The grain rides the head, so it does not crawl as the worm sways.
      const gx = Math.round(f.pose.head.p.x * k);
      const gy = Math.round(f.pose.head.p.y * k);
      for (const pass of passes) {
        sx.setTransform(1, 0, 0, 1, 0, 0);
        sx.globalCompositeOperation = "source-over";
        sx.clearRect(0, 0, w, h);
        sx.setTransform(k, 0, 0, k, PAD * k, PAD * k);
        sx.fillStyle = DUST_LIT;
        for (const it of solid) {
          const d = it.d * pass.mul;
          if (d >= 0.12 && pass.up > 0) {
            sx.save();
            sx.translate(0, -proud * pass.up * Math.min(1, it.d / 1.5));
            trace(sx, it.s, it.p, false);
            sx.restore();
          }
          if (d < 0.12) {
            sx.globalCompositeOperation = "destination-out";
            trace(sx, it.s, it.p, false);
            sx.globalCompositeOperation = "source-over";
            continue;
          }
          sx.save();
          trace(sx, it.s, it.p, true);
          sx.globalCompositeOperation = "destination-out";
          sx.fillRect(-PAD, -PAD, BOX_W, BOX_H);
          sx.globalCompositeOperation = "source-over";
          sx.fillRect(-PAD, -PAD, BOX_W, BOX_H);
          sx.globalCompositeOperation = "destination-out";
          sx.translate(0, d);
          trace(sx, it.s, it.p, false);
          if (pass.lip > 0) {
            // The lip's shadow: a hair of dark just below where the dust ends.
            sx.globalCompositeOperation = "destination-over";
            sx.fillStyle = DUST_LIP;
            sx.fillRect(-PAD, -PAD - d, BOX_W, BOX_H);
            sx.globalCompositeOperation = "destination-out";
            sx.translate(0, pass.lip);
            trace(sx, it.s, it.p, false);
            sx.fillStyle = DUST_LIT;
          }
          sx.restore();
          sx.globalCompositeOperation = "source-over";
        }
        const pat = grains[pass.tile];
        if (pat) {
          sx.setTransform(1, 0, 0, 1, gx % 96, gy % 96);
          sx.globalCompositeOperation = "destination-in";
          sx.fillStyle = pat;
          sx.fillRect(-96, -96, w + 192, h + 192);
        }
        o.globalAlpha = pass.a * dim;
        o.drawImage(scratch, -PAD, -PAD, BOX_W, BOX_H);
      }
    }

    // The drift against the foot of the tail, and flecks out along the floor.
    if (sim.floor > 0.02) {
      const base = BASE_Y + 8;
      const top = 3.6 * sim.floor;
      o.fillStyle = DUST_LIT;
      o.globalAlpha = 0.5 * dim;
      o.beginPath();
      o.moveTo(CX - 30, base);
      o.bezierCurveTo(CX - 16, base - 0.4, CX - 12, base - top, CX - 5, base - top * 0.9);
      o.bezierCurveTo(CX - 2, base - top * 0.5, CX + 2, base - top * 0.5, CX + 5, base - top * 0.8);
      o.bezierCurveTo(CX + 11, base - top * 0.8, CX + 14, base - 0.4, CX + 22, base);
      o.closePath();
      o.fill();
      const px = Math.max(1, Math.round(k * 0.55)) / k;
      for (const fl of flecks) {
        const a = fl.a * clamp(sim.floor * 1.6 - (1 - fl.near) * 0.6, 0, 1);
        if (a < 0.03) continue;
        o.globalAlpha = a * 0.55 * dim;
        o.fillRect(fl.x, fl.y, px, px);
      }
    }
    o.globalAlpha = 1;
  };

  const fx: WormFx = {
    frame(f: WormFxFrame) {
      const speaking = f.mood === "speak";
      const budget = f.reduced ? 0 : Math.max(f.sig.alive, speaking && f.sig.voice > 0.01 ? 1 : 0);
      const k = host.scale();

      // Real time, even across a stopped loop: a frame the slow tick asked for
      // arrives with dt = 0 and seconds of wall clock behind it. (The lab runs
      // frames faster than the wall clock, so take whichever is longer.)
      const real = performance.now();
      const passed = Math.max(f.dt, (real - lastReal) / 1000);
      lastReal = real;
      clock += passed;
      if (pin !== "clean" && pin !== "thick") sim.gather(passed, f.mood === "sleep");
      if (!sim.full() && pin !== "clean" && clock >= tickDue) {
        tickDue = clock + GATHER.tick / 1000 - 0.05;
        host.later(GATHER.tick);
      }

      if (wantStrike) {
        wantStrike = false;
        if (budget > 0.02 && f.mood !== "sleep") sim.strike();
      }

      const beads = beadsOf(f.pose);
      const tips = tipsOf(f.pose);
      const hp = f.pose.head;
      parts.length = 0;
      for (let i = 0; i < 6; i++) parts.push(beads[i] ?? { x: hp.p.x, y: hp.p.y, r: 1 });
      parts.push({ x: hp.p.x, y: hp.p.y, r: hp.r });
      for (let i = 0; i < 2; i++) parts.push(tips[i] ? { x: tips[i].x, y: tips[i].y, r: 2.7 } : { x: hp.p.x, y: hp.p.y, r: 1 });

      sim.step({ dt: f.dt, mood: f.mood, budget, parts, mouth: mouthOf(f.pose), voice: f.sig.voice, think: f.sig.think });

      // A new ghost: keep the silhouette it is the ghost of.
      if (sim.newest() !== lastNewest) {
        lastNewest = sim.newest();
        paths.set(lastNewest, silhouette(f.pose));
      }
      if (paths.size > sim.ghosts.length) {
        for (const id of paths.keys()) if (!sim.ghosts.some((g) => g.id === id)) paths.delete(id);
      }

      const o = host.over;
      if (f.reduced) {
        drawDust(o, f, 1);
        return;
      }
      const fade = smoothstep(budget * 3);
      const light = sim.light;

      // --- under the worm: afterglow, the shaft, the tube ---
      const u = host.under;
      if (sim.ghosts.length > 0) {
        u.save();
        u.globalCompositeOperation = "lighter";
        for (const g of sim.ghosts) {
          const p = paths.get(g.id);
          if (!p) continue;
          const { flash, tail } = afterglow(g.age);
          // The eye (and the tube face) is not linear: a phosphor at 2 % of
          // its peak is still plainly there. Gamma 2.2 on the way out.
          const a = Math.pow(flash + tail, 0.45) * g.gain * fade * 0.44;
          if (a < 0.004) continue;
          const mix = flash / (flash + tail + 1e-6);
          u.fillStyle = `rgb(${Math.round(SIGNAL[0] + (FLASH[0] - SIGNAL[0]) * mix)},${Math.round(SIGNAL[1] + (FLASH[1] - SIGNAL[1]) * mix)},${Math.round(SIGNAL[2] + (FLASH[2] - SIGNAL[2]) * mix)})`;
          u.globalAlpha = Math.min(1, a);
          u.fill(p);
        }
        if (scan) {
          u.globalCompositeOperation = "destination-out";
          u.globalAlpha = 1;
          const t = u.getTransform();
          u.setTransform(1, 0, 0, 1, 0, 0);
          u.fillStyle = scan;
          u.fillRect(0, 0, u.canvas.width, u.canvas.height);
          u.setTransform(t);
        }
        u.restore();
      }
      if (light > 0.01) {
        u.save();
        u.globalCompositeOperation = "lighter";
        u.globalAlpha = Math.min(1, 0.06 * light * (1 + 1.5 * sim.boost));
        u.drawImage(shaft, shaftX, shaftY, 246, 226);
        u.restore();
      }
      if (light > 0.01 || sim.ember > 0.01) {
        // The fitting: a hairline, seen at all only while it is doing something.
        const half = 15;
        const tilt = -0.14;
        const striking = sim.ember > 0.01 || sim.boost > 0;
        const tubeA = light * (striking ? 0.95 : 0.08 + 0.2 * fade);
        u.save();
        u.translate(SHAFT.ax, SHAFT.ay);
        u.rotate(tilt);
        u.globalCompositeOperation = "lighter";
        if (tubeA > 0.01) {
          u.globalAlpha = tubeA * 0.55;
          u.drawImage(white, -half * 1.35, -6, half * 2.7, 12);
          u.globalAlpha = tubeA;
          u.strokeStyle = "rgb(232,238,240)";
          u.lineWidth = Math.max(1.1, 1.3 / k);
          u.lineCap = "round";
          u.beginPath();
          u.moveTo(-half, 0);
          u.lineTo(half, 0);
          u.stroke();
        }
        if (sim.ember > 0.01) {
          u.globalAlpha = sim.ember * 0.9;
          const e = Math.max(7, 5 / k);
          u.drawImage(orange, -half - e / 2, -e / 2, e, e);
          u.drawImage(orange, half - e / 2, -e / 2, e, e);
        }
        u.restore();
      }

      // --- over the worm: the dust, the dark, the motes ---
      drawDust(o, f, 0.42 + 0.58 * light);
      if (light < 0.99 && sx) {
        // Tube off: the worm is a shape in the dark. Painted shape by shape
        // onto the scratch canvas and laid over in one go, so that where two
        // beads overlap the dark is not doubled.
        sx.setTransform(1, 0, 0, 1, 0, 0);
        sx.globalCompositeOperation = "source-over";
        sx.clearRect(0, 0, scratch.width, scratch.height);
        sx.setTransform(k, 0, 0, k, PAD * k, PAD * k);
        sx.fillStyle = VOID;
        sx.strokeStyle = VOID;
        sx.lineCap = "round";
        for (const s of f.pose.shapes) {
          if (s.k === "path" && (s.key === "antennaL" || s.key === "antennaR")) {
            sx.lineWidth = s.sw ?? 2;
            sx.stroke(new Path2D(s.d));
          } else if (s.key === "body" || s.key === "head" || s.key.startsWith("bead") || s.key.startsWith("antennaTip")) {
            trace(sx, s, s.k === "path" ? new Path2D(s.d) : null, false);
          }
        }
        o.globalAlpha = (1 - light) * 0.62;
        o.drawImage(scratch, -PAD, -PAD, BOX_W, BOX_H);
        o.globalAlpha = 1;
      }
      if (sim.motes.length > 0 && fade > 0) {
        o.fillStyle = "rgb(240,236,226)";
        const lit = light * (1 + 0.8 * sim.boost);
        for (const m of sim.motes) {
          if (m.haze) {
            const r = 5 + 13 * Math.sqrt(m.age);
            o.globalAlpha = 0.13 * moteGlow(m.age, m.life) * fade * (0.5 + 0.5 * light);
            o.drawImage(white, m.x - r, m.y - r, r * 2, r * 2);
            continue;
          }
          const tw = Math.pow(Math.abs(Math.sin(m.age * m.spin + m.seed)), 3);
          const inShaft = shaftAt(m.x, m.y) * lit;
          const a = moteGlow(m.age, m.life) * fade * (0.42 + 0.58 * Math.min(1, inShaft * 1.5)) * (0.45 + 0.55 * tw) * (m.fall ? 1.5 : 1);
          if (a < 0.02) continue;
          // One device pixel, two for a flake caught flat-on in the shaft.
          const px = (tw > 0.6 && inShaft > 0.3 ? 1.6 : 1) * Math.max(1, Math.round(k * 0.8));
          o.globalAlpha = Math.min(1, a * 1.25);
          o.fillRect(Math.round(m.x * k) / k, Math.round(m.y * k) / k, px / k, px / k);
        }
        o.globalAlpha = 1;
      }
    },
    event(e, strength) {
      if (e === "pet") sim.wipe(true);
      else if (e === "pop") sim.shake(0.5 * clamp(strength, 0, 1), true);
      else if (e === "nod") sim.shake(0.08 * clamp(strength, 0, 1), true);
    },
    settled: () => !sim.moving(),
    dispose() {
      if (pin === null) memory = { dust: Float32Array.from(sim.dust), floor: sim.floor, at: performance.now() };
      paths.clear();
    },
  };
  return fx;
};

export default dustFx;
