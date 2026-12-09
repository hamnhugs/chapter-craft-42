import { BASE_Y, CX, type Vec } from "../wormGeometry";
import type { Mood } from "../wormAnimator";
import { clamp, curl2, fxOverride, mouthOf, noise2, seeded, smoothstep, tipsOf, type WormFx, type WormFxFactory, type WormFxFrame } from "../wormFx";
import { auroraState, overrideDate } from "@/components/themes/auroraSky";

/**
 * AURORA — it is cold in here, and you can see the worm breathe.
 *
 * The room's law is the sky: an aurora over everything, the app frosted ice
 * beneath it. Applied to the worm, that is four things, and each one is driven
 * by a number the worm already had:
 *
 * 1. BREATH YOU CAN SEE. The animator has always breathed on a measured curve
 *    (inhale : hold : exhale = 1.2 : 0.5 : 1.0) and nobody could see it. Now the
 *    exhale leaves the mouth as vapour. And when it SPEAKS, the vapour is the
 *    voice: the same envelope that opens the jaw sets how much breath leaves and
 *    how fast, so every syllable is its own puff and a loud word carries
 *    further than a quiet one. No two sentences fog the same way.
 *
 * 2. THOUGHTS LEAVE AS LIGHT. While it thinks, pulses climb the body from tail
 *    to head (they always have). When a pulse reaches the neck it now leaves
 *    through the feelers as a fold of aurora — rays, green at the foot and
 *    violet above, the way oxygen and nitrogen actually sort themselves by
 *    altitude. Tonight's Kp (the same number the sky over the app is using)
 *    sets how tall it stands.
 *
 * 3. A CORONA WHEN IT IS PLEASED. Seen from directly underneath, an aurora's
 *    rays converge on one point overhead — a corona. A cheer throws one.
 *
 * 4. FROST WHEN IT IS LEFT ALONE. Leave the worm undisturbed and hoar frost
 *    creeps along the floor from where it sits, in the six-fold ferns ice
 *    makes. The first breath or touch melts it. It grows on a slow tick, never
 *    in the frame loop.
 */

// --- breath ----------------------------------------------------------------

export interface Puff {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Radius at birth, and how fast it entrains air and swells. */
  r0: number;
  grow: number;
  age: number;
  life: number;
  /** Peak opacity. */
  a: number;
  seed: number;
}

/** A turbulent jet slows by drag and widens as it entrains still air; warm,
 *  wet breath is lighter than the cold air round it and rises once the jet has
 *  spent itself. Constants tuned by eye on the lab's 260 px worm. */
export const BREATH = {
  drag: 2.6,
  buoyancy: -34,
  swirl: 15,
  /** Puffs per second at full voice, and on a resting exhale. */
  voiceRate: 150,
  restRate: 22,
  max: 150,
} as const;

/** How often a spent puff leaves an ice crystal behind, and the most at once. */
export const FREEZE_OUT = 0.16;
export const GLINT_MAX = 44;

/** Opacity over a puff's life: condenses within 90 ms, then thins as it mixes. */
export function puffAlpha(p: Puff): number {
  const u = p.age / p.life;
  if (u >= 1) return 0;
  return p.a * smoothstep(p.age / 0.09) * Math.pow(1 - u, 1.7);
}
export const puffRadius = (p: Puff): number => p.r0 + p.grow * Math.sqrt(p.age);

// --- aurora ----------------------------------------------------------------

export interface Ray {
  x: number;
  y: number;
  /** Which way the ray points; straight up is -PI/2. */
  ang: number;
  h: number;
  age: number;
  life: number;
  seed: number;
  /** 0 green fold, 1 teal, 2 the red crown of a storm. */
  hue: number;
}
export const RAY_MAX = 170;
export function rayAlpha(r: Ray): number {
  const u = r.age / r.life;
  return u >= 1 ? 0 : Math.sin(Math.PI * Math.pow(u, 0.6));
}

/** A point on a curtain's footline. The feelers lay these down and the cold
 *  air carries them off; the curtain is drawn hanging UP from the line. */
export interface Foot {
  x: number;
  y: number;
  age: number;
  life: number;
  gain: number;
  /** A new fold starts here: do not join it to the node before. */
  cut: boolean;
}
export const FOOT_MAX = 150;

/** Diamond dust: ice crystals small enough to hang in still air, seen only as
 *  glints. */
export interface Glint {
  x: number;
  y: number;
  vy: number;
  age: number;
  life: number;
  seed: number;
}

// --- frost -----------------------------------------------------------------

export interface FrostSeg {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** 0..1 — when in the growth this segment appears. */
  birth: number;
  w: number;
}

/**
 * Hoar-frost ferns along the floor, growing away from the worm.
 *
 * Ice is hexagonal, so every side branch leaves its stem at 60 degrees, and
 * branches near the tip are younger and so shorter: that pair of facts is the
 * whole look of a frost fern, and it is all this draws. Generated once per
 * mount from a seed; `birth` orders the segments so growth is a reveal.
 */
export function frostFerns(rand: () => number, floorY = BASE_Y + 6): FrostSeg[] {
  const segs: FrostSeg[] = [];
  const HEX = Math.PI / 3;
  const stem = (x: number, y: number, ang: number, len: number, t0: number, t1: number, depth: number, w: number) => {
    const steps = Math.max(3, Math.round(len / 2.4));
    let px = x;
    let py = y;
    let a = ang;
    for (let i = 0; i < steps; i++) {
      const u = (i + 1) / steps;
      a += (rand() - 0.5) * 0.1;
      const nx = px + (Math.cos(a) * len) / steps;
      const ny = Math.min(floorY, py + (Math.sin(a) * len) / steps);
      const born = t0 + (t1 - t0) * u;
      segs.push({ x0: px, y0: py, x1: nx, y1: ny, birth: born, w: w * (1 - 0.6 * u) });
      // A pair of barbs at every node, both sides, shorter toward the tip:
      // the symmetry is what the eye reads as "ice" and not "twig".
      if (depth > 0 && i < steps - 1) {
        const bl = len * 0.42 * (1 - u) * (0.8 + rand() * 0.4);
        if (bl > 1.4) {
          const until = Math.min(1, born + (t1 - t0) * 0.45);
          stem(nx, ny, a + HEX, bl, born, until, depth - 1, w * 0.7);
          stem(nx, ny, a - HEX, bl, born, until, depth - 1, w * 0.7);
        }
      }
      px = nx;
      py = ny;
    }
  };
  // Seeds sit along the floor; the nearer the worm, the earlier they start
  // and the taller they get.
  const N = 15;
  for (let i = 0; i < N; i++) {
    const d = i / (N - 1);
    const x = CX - 16 - d * 96 + (rand() - 0.5) * 5;
    const ang = -Math.PI / 2 + (rand() - 0.5) * 1.5;
    const len = (23 - 13 * d) * (0.6 + rand() * 0.7);
    stem(x, floorY, ang, len, d * 0.6, Math.min(1, d * 0.6 + 0.4), 2, 1.0);
  }
  return segs;
}

/** Seconds of being left alone before frost starts, and how long it takes. */
export const FROST = { after: 7, span: 50, tick: 1400, melt: 1.1 } as const;

// --- the simulation ----------------------------------------------------------

export interface AuroraInput {
  dt: number;
  mood: Mood;
  /** Motion budget: nothing travels once this is spent. */
  budget: number;
  mouth: { at: Vec; out: Vec };
  tips: Vec[];
  head: Vec;
  voice: number;
  breath: number;
  /** The thought pulse at the neck, 0..1. */
  neck: number;
  /** Tonight, 0..1: how tall the worm's aurora stands. */
  sky: number;
  crown: number;
}

export class AuroraSim {
  puffs: Puff[] = [];
  rays: Ray[] = [];
  /** One footline per feeler. */
  feet: Foot[][] = [[], []];
  private laying = [false, false];
  glints: Glint[] = [];
  /** 0..1 grown, and 0..1 visible (melting takes it to 0). */
  frost = 0;
  frostA = 0;
  private melting = false;
  private emitV = 0;
  private emitB = 0;
  private emitR = 0;
  private lastVoice = 0;
  private lastBreath = 0;
  private lastTips: Vec[] = [];
  private lastMood: Mood | null = null;
  private t = 0;

  constructor(private rand: () => number) {}

  private puff(m: { at: Vec; out: Vec }, speed: number, a: number, spread: number) {
    if (this.puffs.length >= BREATH.max) this.puffs.shift();
    const r = this.rand;
    const ang = Math.atan2(m.out.y, m.out.x) + (r() - 0.5) * spread;
    const s = speed * (0.7 + r() * 0.6);
    this.puffs.push({
      x: m.at.x + (r() - 0.5) * 2,
      y: m.at.y + (r() - 0.5) * 2,
      vx: Math.cos(ang) * s,
      vy: Math.sin(ang) * s,
      r0: 2.6 + r() * 2.2,
      grow: 11 + r() * 8,
      age: 0,
      life: 1.1 + r() * 1.2,
      a,
      seed: r() * 100,
    });
  }

  private ray(x: number, y: number, h: number, hue: number, ang = -Math.PI / 2, life = 1.2) {
    if (this.rays.length >= RAY_MAX) this.rays.shift();
    this.rays.push({ x, y, ang, h, age: 0, life: life * (0.7 + this.rand() * 0.6), seed: this.rand() * 100, hue });
  }

  /** Rays converging on a point above the head: an aurora seen from below. */
  corona(head: Vec, sky: number, crown: number) {
    const cx = head.x - 6;
    const cy = head.y - 46;
    const n = 46;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (1.04 + (0.92 * i) / (n - 1)) + (this.rand() - 0.5) * 0.08;
      const d = 9 + this.rand() * 7;
      const hue = crown > 0.2 && i % 4 === 0 ? 2 : i % 3 === 1 ? 1 : 0;
      this.ray(cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8, (26 + this.rand() * 26) * (0.7 + 0.5 * sky), hue, a, 1.5);
    }
  }

  dust(head: Vec, n: number) {
    for (let i = 0; i < n && this.glints.length < GLINT_MAX; i++) {
      this.glints.push({
        x: head.x - 62 + this.rand() * 96,
        y: head.y - 44 + this.rand() * 40,
        vy: 7 + this.rand() * 9,
        age: -this.rand() * 0.5,
        life: 1.5 + this.rand() * 1.2,
        seed: this.rand() * 100,
      });
    }
  }

  /** A touch, or anything warm: the frost goes, and it huffs. */
  warm(m?: { at: Vec; out: Vec }) {
    if (this.frostA > 0) this.melting = true;
    if (m) for (let i = 0; i < 12; i++) this.puff(m, 90, 0.4, 1.3);
  }

  /** Grow the frost by `sec` of being left alone. */
  chill(sec: number) {
    if (this.melting) return;
    this.frost = clamp(this.frost + sec / FROST.span, 0, 1);
    this.frostA = 1;
  }

  step(i: AuroraInput) {
    const { dt } = i;
    this.t += dt;
    const live = i.budget > 0.02;

    // --- breath: the voice, or the exhale ---
    if (live) {
      const speaking = i.mood === "speak";
      if (speaking && i.voice > 0.04) {
        // A consonant bursting open throws a wider, faster puff than a vowel
        // held: the envelope's attack is the plosive.
        const attack = Math.max(0, i.voice - this.lastVoice) / Math.max(dt, 1e-3);
        this.emitV += dt * BREATH.voiceRate * i.voice * (1 + Math.min(attack * 0.12, 1.5));
        while (this.emitV >= 1) {
          this.emitV -= 1;
          this.puff(i.mouth, 60 + 190 * i.voice, 0.15 + 0.2 * i.voice, 0.36 + Math.min(attack * 0.03, 0.5));
        }
      }
      // Lungs emptying, mouth shut: a thin stream down and away. Asleep it is
      // slower and fuller, which is what sleep does to breathing.
      const out = this.lastBreath - i.breath;
      if (!speaking && out > 0 && i.mood !== "cheer") {
        this.emitB += (out / Math.max(dt, 1e-3)) * dt * BREATH.restRate * 2.1 * i.budget;
        while (this.emitB >= 1) {
          this.emitB -= 1;
          this.puff(i.mouth, i.mood === "sleep" ? 26 : 44, i.mood === "sleep" ? 0.1 : 0.13, 0.42);
        }
      }
      if (speaking && i.voice > 0.04) this.warmFrost(dt, 1);
    }
    this.lastVoice = i.voice;
    this.lastBreath = i.breath;

    for (let k = this.puffs.length - 1; k >= 0; k--) {
      const p = this.puffs[k];
      p.age += dt;
      if (p.age >= p.life || !live) {
        // In air this cold the last of a breath does not just vanish: it
        // freezes, and a crystal or two is left hanging where the vapour was.
        if (live && this.glints.length < GLINT_MAX && this.rand() < FREEZE_OUT) {
          this.glints.push({ x: p.x, y: p.y, vy: 5 + this.rand() * 7, age: 0, life: 1.1 + this.rand() * 0.9, seed: this.rand() * 100 });
        }
        this.puffs.splice(k, 1);
        continue;
      }
      const c = curl2(p.x * 0.045 + p.seed, p.y * 0.045 - this.t * 0.35);
      const drag = Math.exp(-BREATH.drag * dt);
      p.vx = p.vx * drag + c.x * BREATH.swirl * dt * 6;
      p.vy = p.vy * drag + (c.y * BREATH.swirl * 6 + BREATH.buoyancy * smoothstep(p.age / 0.5)) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }

    // --- aurora: thought leaving through the feelers ---
    if (live && i.tips.length === 2) {
      let moved = 0;
      if (this.lastTips.length === 2 && dt > 0) {
        moved = (Math.hypot(i.tips[0].x - this.lastTips[0].x, i.tips[0].y - this.lastTips[0].y) + Math.hypot(i.tips[1].x - this.lastTips[1].x, i.tips[1].y - this.lastTips[1].y)) / (2 * dt);
      }
      // A thought arriving at the neck, or the feelers whipping through cold air.
      const drive = clamp(i.neck * 2.6, 0, 1) + clamp((moved - 30) / 140, 0, 0.8);
      this.emitR += dt * 34;
      const due = this.emitR >= 1;
      if (due) this.emitR = 0;
      for (let k = 0; k < 2; k++) {
        if (drive * i.budget < 0.06) {
          this.laying[k] = false;
          continue;
        }
        if (!due) continue;
        const line = this.feet[k];
        if (line.length >= FOOT_MAX) line.shift();
        line.push({ x: i.tips[k].x, y: i.tips[k].y - 1, age: 0, life: 1.9 + this.rand() * 0.5, gain: clamp(drive, 0, 1) * i.budget, cut: !this.laying[k] });
        this.laying[k] = true;
      }
    }
    this.lastTips = i.tips.map((p) => ({ x: p.x, y: p.y }));

    if (i.mood !== this.lastMood) {
      if (i.mood === "cheer" && this.lastMood !== null && live) {
        this.corona(i.head, i.sky, i.crown);
        this.dust(i.head, 16);
      }
      this.lastMood = i.mood;
    }

    for (let k = this.rays.length - 1; k >= 0; k--) {
      const r = this.rays[k];
      r.age += dt;
      if (r.age >= r.life || !live) {
        this.rays.splice(k, 1);
        continue;
      }
      // A curtain drifts sideways as a whole and ripples along its length.
      r.x += (noise2(r.seed, this.t * 0.6) - 0.5) * 7 * dt - 2 * dt;
      r.y -= 2.5 * dt;
    }

    for (const line of this.feet) {
      for (let k = line.length - 1; k >= 0; k--) {
        const n = line[k];
        n.age += dt;
        if (n.age >= n.life || !live) {
          // Whoever follows a dead node starts a fold of its own.
          if (line[k + 1]) line[k + 1].cut = true;
          line.splice(k, 1);
          continue;
        }
        // Carried off on the air, slowing, with a slow fold put into it.
        const c = curl2(n.x * 0.03 + 9, n.y * 0.03 + this.t * 0.2);
        n.x += (-30 * Math.exp(-n.age * 0.7) + c.x * 9) * dt;
        n.y += (-4 + c.y * 9) * dt;
      }
    }

    for (let k = this.glints.length - 1; k >= 0; k--) {
      const g = this.glints[k];
      g.age += dt;
      if (g.age >= g.life || !live) {
        this.glints.splice(k, 1);
        continue;
      }
      if (g.age > 0) {
        g.y += g.vy * dt;
        g.x += Math.sin(this.t * 1.7 + g.seed) * 3 * dt;
      }
    }

    if (this.melting) {
      this.frostA -= dt / FROST.melt;
      if (this.frostA <= 0) {
        this.frostA = 0;
        this.frost = 0;
        this.melting = false;
      }
    }
  }

  private warmFrost(dt: number, heat: number) {
    if (this.frostA > 0 && heat * dt > 0) this.melting = true;
  }

  moving(): boolean {
    return this.puffs.length > 0 || this.rays.length > 0 || this.feet[0].length > 0 || this.feet[1].length > 0 || this.glints.length > 0 || this.melting;
  }
}

// --- the drawing -------------------------------------------------------------

/**
 * Vapour, drawn once. A soft disc with turbulence baked INTO it, so a plume
 * built from a hundred of these has curls and thin places instead of reading
 * as a string of round blobs. Blurring live is the expensive way to make fog
 * (and Safari's canvas has no `filter` at all); stamping a sprite is free.
 * `rgb` tints it: cold white for fresh breath, the aurora's green for vapour
 * that has drifted up into its light.
 */
function puffSprite(variant: number, rgb: [number, number, number]): HTMLCanvasElement {
  const N = 64;
  const c = document.createElement("canvas");
  c.width = c.height = N;
  const g = c.getContext("2d")!;
  const img = g.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = (x - N / 2 + 0.5) / (N / 2);
      const dy = (y - N / 2 + 0.5) / (N / 2);
      const r = Math.hypot(dx, dy);
      const o = variant * 17.3;
      // Two octaves, and the radius itself is pushed about by a third so the
      // edge is ragged rather than circular.
      const warp = (noise2(x * 0.07 + o, y * 0.07 - o) - 0.5) * 0.5;
      const body = Math.pow(clamp(1 - (r + warp), 0, 1), 1.6);
      const wisp = 0.35 + 0.9 * noise2(x * 0.11 + o * 2, y * 0.11 + o) * (0.6 + 0.4 * noise2(x * 0.27 - o, y * 0.27));
      const a = clamp(body * wisp * 1.5, 0, 1);
      const k = (y * N + x) * 4;
      img.data[k] = rgb[0];
      img.data[k + 1] = rgb[1];
      img.data[k + 2] = rgb[2];
      img.data[k + 3] = Math.round(a * 255);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}
const PUFF_VARIANTS = 4;

const HUES: [string, string, string][] = [
  ["rgba(79,240,168,", "rgba(120,220,220,", "rgba(169,139,255,"],
  ["rgba(63,216,224,", "rgba(120,190,250,", "rgba(190,150,255,"],
  ["rgba(110,240,170,", "rgba(255,120,140,", "rgba(255,93,122,"],
];

/** One ray: bright at the foot, where the curtain's lower edge is sharpest,
 *  fading up through violet. Soft across its width so neighbours fuse into a
 *  fold instead of reading as a comb. */
function raySprite(hue: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = 24;
  c.height = 96;
  const g = c.getContext("2d")!;
  const [foot, mid, top] = HUES[hue];
  const v = g.createLinearGradient(0, 96, 0, 0);
  v.addColorStop(0, foot + "0)");
  v.addColorStop(0.06, foot + "1)");
  v.addColorStop(0.3, mid + "0.55)");
  v.addColorStop(0.65, top + "0.26)");
  v.addColorStop(1, top + "0)");
  g.fillStyle = v;
  g.fillRect(0, 0, 24, 96);
  g.globalCompositeOperation = "destination-in";
  const h = g.createLinearGradient(0, 0, 24, 0);
  h.addColorStop(0, "rgba(0,0,0,0)");
  h.addColorStop(0.5, "rgba(0,0,0,1)");
  h.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = h;
  g.fillRect(0, 0, 24, 96);
  return c;
}

const auroraFx: WormFxFactory = (host) => {
  const sim = new AuroraSim(host.rng);
  const cold = Array.from({ length: PUFF_VARIANTS }, (_, i) => puffSprite(i, [228, 242, 255]));
  const lit = Array.from({ length: PUFF_VARIANTS }, (_, i) => puffSprite(i, [150, 246, 204]));
  const rays = [0, 1, 2].map(raySprite);
  const ferns = frostFerns(seeded(7 + Math.floor(host.rng() * 1000)));
  const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  const kp = Number(q?.get("auroraKp"));
  const sky = auroraState(overrideDate(q?.get("auroraSky") ?? null) ?? new Date(), "north", kp >= 1 && kp <= 9 ? kp : undefined);
  const tall = clamp(0.25 + 0.75 * ((sky.kp - 1) / 7), 0, 1);

  let quietSince = performance.now();
  let waiting = false;
  let lastMouth: { at: Vec; out: Vec } | null = null;
  if (fxOverride() === "frost") sim.chill(FROST.span);

  const drawFrost = (ctx: CanvasRenderingContext2D) => {
    if (sim.frostA <= 0 || sim.frost <= 0) return;
    const hair = 1.15 / host.scale();
    ctx.save();
    ctx.lineCap = "round";
    ctx.globalCompositeOperation = "lighter";
    for (const s of ferns) {
      if (s.birth > sim.frost) continue;
      // The newest ice is the thinnest: it comes in faint and thickens.
      const young = smoothstep((sim.frost - s.birth) / 0.12);
      // At the size it ships the ferns overlap into a drift; keep that soft.
      ctx.globalAlpha = 0.34 * clamp(host.scale() / 2.4, 0.4, 1) * sim.frostA * young;
      ctx.strokeStyle = "rgb(214,238,255)";
      ctx.lineWidth = Math.max(hair, s.w * 0.8);
      ctx.beginPath();
      ctx.moveTo(s.x0, s.y0);
      ctx.lineTo(s.x1, s.y1);
      ctx.stroke();
    }
    ctx.restore();
  };

  const fx: WormFx = {
    frame(f: WormFxFrame) {
      const speaking = f.mood === "speak";
      const budget = f.reduced ? 0 : Math.max(f.sig.alive, speaking && f.sig.voice > 0.01 ? 1 : 0);
      const mouth = mouthOf(f.pose);
      lastMouth = mouth;

      // Left alone: the frost creeps, one tick at a time.
      if (budget > 0.02) quietSince = performance.now();
      else if (!f.reduced) {
        const quiet = (performance.now() - quietSince) / 1000;
        if (quiet > FROST.after && sim.frost < 1) sim.chill(FROST.tick / 1000);
        if (sim.frost < 1 && !waiting) {
          waiting = true;
          host.later(FROST.tick);
        }
      }
      waiting = waiting && budget <= 0.02 ? false : waiting;

      sim.step({
        dt: f.dt,
        mood: f.mood,
        budget,
        mouth,
        tips: tipsOf(f.pose),
        head: f.pose.head.p,
        voice: f.sig.voice,
        breath: f.sig.breath,
        neck: f.p.swell5 * f.sig.think,
        sky: tall,
        crown: sky.crown,
      });

      // --- under the worm: its aurora ---
      const u = host.under;
      u.save();
      u.globalCompositeOperation = "lighter";
      for (const r of sim.rays) {
        const a = rayAlpha(r) * smoothstep(budget * 3) * 0.42;
        if (a <= 0.003) continue;
        const ripple = 0.75 + 0.5 * noise2(r.seed * 3.1, r.age * 2.2);
        u.globalAlpha = a * ripple;
        u.setTransform(u.getTransform().translate(r.x, r.y).rotate(r.ang + Math.PI / 2));
        u.drawImage(rays[r.hue], -1.7, -r.h, 3.4, r.h);
        u.setTransform(u.getTransform().rotate(-(r.ang + Math.PI / 2)).translate(-r.x, -r.y));
      }
      // The curtains: thin rays hung from each footline, close enough to fuse.
      // Height is a slow fold along the line; brightness is fast and x-only,
      // which is what makes an aurora read as RAYS and not as a gradient.
      const fade = smoothstep(budget * 3);
      for (let k = 0; k < 2; k++) {
        const line = sim.feet[k];
        for (let j = 1; j < line.length; j++) {
          const a0 = line[j - 1];
          const b0 = line[j];
          if (b0.cut) continue;
          const len = Math.hypot(b0.x - a0.x, b0.y - a0.y);
          const steps = Math.max(1, Math.min(8, Math.ceil(len / 1.15)));
          for (let q2 = 0; q2 < steps; q2++) {
            const w = q2 / steps;
            const x = a0.x + (b0.x - a0.x) * w;
            const y = a0.y + (b0.y - a0.y) * w;
            const age = a0.age + (b0.age - a0.age) * w;
            const life = a0.life + (b0.life - a0.life) * w;
            const env = Math.sin(Math.PI * Math.pow(clamp(age / life, 0, 1), 0.55));
            const streak = 0.3 + 0.7 * Math.pow(noise2(x * 1.15 + k * 40, f.t * 0.8), 1.6);
            const alpha = env * streak * (a0.gain + (b0.gain - a0.gain) * w) * fade * 0.5;
            if (alpha < 0.004) continue;
            const hgt = (17 + 34 * noise2(x * 0.09 + k * 13, f.t * 0.35)) * (0.55 + 0.75 * tall) * (0.5 + 0.5 * env);
            const hue = sky.crown > 0.2 && noise2(x * 0.05, 7) > 0.62 ? 2 : noise2(x * 0.07 + 3, f.t * 0.1) > 0.56 ? 1 : 0;
            u.globalAlpha = alpha;
            u.drawImage(rays[hue], x - 1.5, y - hgt, 3, hgt);
          }
        }
      }
      u.restore();

      // --- over the worm: frost on the glass, breath in front of the face ---
      const o = host.over;
      drawFrost(o);
      for (const p of sim.puffs) {
        // Small, the plume is a few pixels of pile-up next to someone's text:
        // thinner there.
        const a = puffAlpha(p) * smoothstep(budget * 3) * clamp(host.scale() / 2, 0.55, 0.85);
        if (a <= 0.003) continue;
        const r = puffRadius(p) * 1.25;
        const v = Math.floor(p.seed) % PUFF_VARIANTS;
        // Each puff turns slowly as it goes, its own way: that and the baked
        // turbulence are the whole of the curl you see.
        const spin = p.seed * 6.3 + p.age * (p.seed % 2 < 1 ? 0.7 : -0.7);
        // Vapour that has risen into the aurora's light takes its colour.
        const glow = smoothstep((p.age / p.life) * 1.5) * (0.25 + 0.45 * sky.strength);
        const m = o.getTransform();
        o.translate(p.x, p.y);
        o.rotate(spin);
        o.globalAlpha = a * (1 - glow);
        o.drawImage(cold[v], -r, -r, r * 2, r * 2);
        o.globalAlpha = a * glow * 1.15;
        o.drawImage(lit[v], -r, -r, r * 2, r * 2);
        o.setTransform(m);
      }
      o.globalAlpha = 1;
      o.fillStyle = "#f2fbff";
      for (const g of sim.glints) {
        if (g.age <= 0) continue;
        const tw = Math.pow(Math.abs(Math.sin(g.age * 7 + g.seed)), 10);
        const a = tw * Math.sin((Math.PI * g.age) / g.life) * smoothstep(budget * 3);
        if (a < 0.02) continue;
        const s = 0.5 + 1.9 * tw;
        o.globalAlpha = a;
        o.fillRect(g.x - s, g.y - 0.22, s * 2, 0.44);
        o.fillRect(g.x - 0.22, g.y - s, 0.44, s * 2);
      }
      o.globalAlpha = 1;
    },
    event(e) {
      if (e === "pet") {
        sim.warm(lastMouth ?? undefined);
        if (lastMouth) sim.dust(lastMouth.at, 8);
      } else if (e === "glint" && lastMouth) {
        sim.dust(lastMouth.at, 6);
      }
    },
    settled: () => !sim.moving(),
    dispose() {},
  };
  return fx;
};

export default auroraFx;
