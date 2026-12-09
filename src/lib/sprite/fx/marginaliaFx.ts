import { BASE_Y, CX, type Vec, type WormPose } from "../wormGeometry";
import type { Mood } from "../wormAnimator";
import { beadsOf, clamp, FX_H, FX_PAD, FX_W, fxOverride, HeadTracker, lerp, noise2, seeded, smoothstep, tipsOf, type WormFx, type WormFxFactory, type WormFxFrame } from "../wormFx";
import { hoursAt, hoursNow, type Face, type HoursState } from "@/components/themes/scriptoriumHours";

/**
 * MARGINALIA — the worm is a living illumination in the margin of the page.
 *
 * The room's law is LIGHT: sun through a lancet window by day, one candle by
 * night. Medieval scribes drew small creatures in their margins (drolleries),
 * gilded them, and let their pens wander into the empty end of a line. Applied
 * to the worm that is three things, each driven by a number it already had:
 *
 * 1. A SHADOW THAT BELONGS TO THE ROOM'S LIGHT. The worm's own silhouette is
 *    thrown across the vellum. By day its length and bearing come from the
 *    same clock the window uses (`hoursAt`): short at noon, long toward
 *    evening. By night it is a candle shadow, cut out of a pool of candlelight,
 *    and the candle is a real one: a flame in still air stands STILL. It only
 *    moves when the air is disturbed, and then it rings like the lightly damped
 *    oscillator it is (about 10 Hz) and stands still again. What disturbs it is
 *    the worm: the attack of each syllable (a plosive is a puff of air), a pat,
 *    a pop, a fast head. Its speech shakes the light it is seen by.
 *
 * 2. GOLD LEAF. Alternate beads and the feeler tips are gilded. Burnished leaf
 *    is a mirror in tiny facets: dull brown from most angles, a white flash
 *    from exactly one. Each bead carries a handful of flakes with fixed facet
 *    angles; a flake lights only when its facet lines up with the light. The
 *    tilt of a bead is its spine angle plus its `swell` — the voice delay line
 *    that already travels down the body — so a spoken syllable sends a glint
 *    down the worm, and any movement makes the gold shimmer the way leaf does
 *    when a page is tilted.
 *
 * 3. IT WRITES. While it speaks, a broad-nib pen fills the lines beside it
 *    with a scribe's line-filler whose undulation IS the voice envelope: a loud
 *    syllable is a tall loop, a pause lifts the pen and leaves a word space, a
 *    sentence ending drops a punctus. Iron-gall ink goes down pale and darkens
 *    as it oxidises, so the newest stroke is always the palest. A new speech
 *    scrapes the old lines off with a knife and leaves their ghost, as vellum
 *    does. Thinking rules the page first; a mistake is expuncted (a row of dots
 *    under the wrong word) and blots; a cheer grows a gilded ivy border from
 *    the worm's tail.
 *
 * Everything written stays as a still drawing. Only the writing, the drying
 * and the flame move, and all of them stop.
 */

// --- the room's light ---------------------------------------------------------

/**
 * Where the light is, as the worm needs it. The shadow is the silhouette
 * sheared along the page: a point `h` above the floor lands `kx*h` sideways and
 * `ky*h` up the page from the foot.
 */
export interface RoomLight {
  kx: number;
  ky: number;
  /** Penumbra, view units: how soft the shadow's edge is. */
  soft: number;
  /** 0..1, how dark the shadow is. */
  dark: number;
  /** Which side of a rounded thing the highlight sits on, radians (screen). */
  from: number;
  /** 0..1 amber. */
  warm: number;
}

const DEG = Math.PI / 180;

/**
 * Daylight. `sun` is 0 at sunrise and 1 at sunset; `altitude` is the height of
 * the sun on its arc, 0..1 (both from `hoursAt`).
 *
 * A shadow's length is the cotangent of the sun's elevation: at a mid-latitude
 * noon (about 60 degrees up) a thing throws 0.6 of its height, at 15 degrees
 * nearly four times it. The cotangent is compressed here because the worm only
 * has 118 view units of page beside it. The bearing swings like a sundial's,
 * also compressed, into the quarter of the page that is not clipped: steeply
 * up the page in the morning, flat along the foot of it by evening.
 */
export function sunLight(sun: number, altitude: number, golden: number): RoomLight {
  const s = clamp(sun, 0, 1);
  const alt = clamp(altitude, 0, 1);
  const elevation = (8 + 52 * alt) * DEG;
  const len = clamp(0.3 / Math.tan(elevation) + 0.25, 0.4, 1.3);
  const bearing = lerp(64, 20, s) * DEG;
  return {
    kx: -len * Math.cos(bearing),
    ky: Math.max(0.22, len * Math.sin(bearing) * 0.62),
    soft: 1.6 + 2.2 * (1 - alt),
    dark: 0.4 - 0.06 * (1 - alt),
    from: Math.atan2(-(0.4 + alt), 0.3 + 0.6 * (1 - alt)),
    warm: clamp(golden, 0, 1),
  };
}

/**
 * Candlelight. `disp` is the flame's sideways displacement (about -1..1),
 * `low` is how far it has guttered (0 standing, 1 nearly out), `candle` is how
 * much of it is left tonight (1 at dusk, 0 at dawn).
 *
 * A shorter flame sits lower, so its shadows are longer; a flame that has moved
 * is, over the eye's integration time, a wider source, so the penumbra opens.
 */
export function candleLight(disp: number, low: number, candle = 1): RoomLight {
  const reach = 0.74 + 0.42 * low + 0.14 * (1 - clamp(candle, 0, 1));
  return {
    kx: -reach + 0.2 * disp,
    ky: 0.5 - 0.16 * low + 0.05 * disp,
    soft: 3.2 + 5 * Math.abs(disp) + 3.5 * low,
    dark: 0.9 - 0.25 * low,
    from: Math.atan2(-0.62, 0.78) + 0.45 * disp,
    warm: 1,
  };
}

// --- the flame ----------------------------------------------------------------

/**
 * A candle flame's sideways motion.
 *
 * Measured candle flicker sits at 8-12 Hz (the buoyant plume's own puffing
 * frequency, f ~ 1.5 / sqrt(d) for a flame of diameter d metres; ~1 cm gives
 * ~12 Hz). In still air that mode is damped: a single candle burns steadily,
 * and only disturbed air sets it going. So: an oscillator at `hz` with damping
 * ratio `zeta`, plus the slow wander of stirred air (white noise through a
 * low-pass at `noiseHz`) whose strength `stir` itself dies away in `calm` s.
 */
export const FLAME = { hz: 9.5, zeta: 0.1, noiseHz: 2.5, calm: 0.55, rest: 0.004, gutter: 0.6 } as const;

export class Flame {
  x = 0;
  v = 0;
  /** The low-passed wander, and how stirred the air still is. */
  n = 0;
  stir = 0;
  /** 0 standing .. 1 guttering. */
  low = 0;
  private lowTo = 0;

  constructor(private rand: () => number) {}

  /** A puff of air. 1 is a firm pat. */
  kick(strength: number) {
    const s = clamp(strength, 0, 2);
    // Always the same way first: the worm is on one side of its candle.
    this.v += s * 2 * Math.PI * FLAME.hz * 0.5;
    this.stir = Math.min(1, this.stir + s * 0.7);
  }

  step(dt: number, lowTo = 0) {
    this.lowTo = lowTo;
    const w = 2 * Math.PI * FLAME.hz;
    // Semi-implicit Euler on a 60 rad/s spring is only stable under ~33 ms,
    // and a late frame is longer than that: step in 4 ms slices.
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    const k = 1 - Math.exp(-2 * Math.PI * FLAME.noiseHz * h);
    for (let i = 0; i < n; i++) {
      this.v += (-w * w * this.x - 2 * FLAME.zeta * w * this.v) * h;
      this.x += this.v * h;
      this.n += ((this.rand() * 2 - 1) * this.stir * 2.4 - this.n) * k;
      this.stir *= Math.exp(-h / FLAME.calm);
    }
    const d = lowTo - this.low;
    const step = FLAME.gutter * dt;
    this.low = Math.abs(d) <= step ? lowTo : this.low + Math.sign(d) * step;
  }

  get disp(): number {
    return clamp(this.x + this.n, -1.4, 1.4);
  }

  /** Stand still, now: the motion budget is spent. */
  still(lowTo = this.lowTo) {
    this.x = this.v = this.n = this.stir = 0;
    this.low = this.lowTo = lowTo;
  }

  moving(): boolean {
    const w = 2 * Math.PI * FLAME.hz;
    return Math.abs(this.x) > FLAME.rest || Math.abs(this.v) / w > FLAME.rest || Math.abs(this.n) > FLAME.rest || this.stir > 0.02 || this.low !== this.lowTo;
  }
}

// --- gold leaf ------------------------------------------------------------------

/** Leaf burnished with a dog's tooth is close to a mirror: its highlight lobe
 *  is a few degrees wide. `lobe` is the exponent on the cosine (200 is ~5
 *  degrees to half brightness); `spread` is how far the facets of one bead
 *  differ, radians either way; `swell` is how far full voice tips a bead. */
export const GOLD = { flakes: 16, lobe: 200, spread: 0.8, swell: 0.62, beads: [1, 3, 5] as readonly number[] } as const;

export interface Flake {
  /** Where on the bead, polar, 0..1 of the gilded radius. */
  rho: number;
  ang: number;
  /** The facet's own angle off the bead's face. */
  facet: number;
}

export function leafFlakes(rand: () => number, n: number = GOLD.flakes): Flake[] {
  const out: Flake[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ rho: Math.sqrt(0.06 + 0.9 * rand()), ang: rand() * Math.PI * 2, facet: (rand() * 2 - 1) * GOLD.spread });
  }
  return out;
}

/** How brightly one flake answers: 1 when its facet, tilted with its bead,
 *  sits on the half-angle between the light and the eye; next to nothing a
 *  tenth of a radian either side. */
export function flakeGlint(facet: number, tilt: number, half: number): number {
  const c = Math.cos(facet + tilt - half);
  return c <= 0 ? 0 : Math.pow(c, GOLD.lobe);
}

// --- penwork ------------------------------------------------------------------

/** The ruled block beside the worm, and the pen that fills it. View units. */
export interface PageLayout {
  left: number;
  right: number;
  /** Baseline of the bottom line, and the distance between lines. */
  base: number;
  lead: number;
  lines: number;
  /** Height of a full-voice loop, pen travel per second, nib width. */
  height: number;
  speed: number;
  nib: number;
  /** Letters a second: the hand's own cadence. */
  hz: number;
}

/** At the size the worm is judged, and at the size it ships: fewer, larger
 *  lines, because a 6 px loop is a smudge. */
export const PAGE_LARGE: PageLayout = { left: -99, right: 27, base: 116.5, lead: 14.5, lines: 3, height: 12, speed: 30, nib: 1.3, hz: 6.4 };
export const PAGE_SMALL: PageLayout = { left: -86, right: 27, base: 115.5, lead: 21, lines: 2, height: 16.5, speed: 36, nib: 1.9, hz: 5.2 };

export const PEN = {
  /** A broad nib is held at a constant angle; 35 degrees is the foundational
   *  hand's. Screen space is y-down, so it reads negative here. */
  angle: -35 * DEG,
  hair: 0.3,
  /** A letter's body (the x-height) as a share of a full-voice ascender, and
   *  the script's slant. */
  xHeight: 0.44,
  slant: 0.2,
  /** The voice envelope rarely passes 0.7; this is the pen's gain on it. */
  gain: 1.45,
  /** Pen ticks a second, the least distance worth a new point, the silence
   *  that lifts the pen, the word space it then leaves. */
  rate: 180,
  grain: 0.5,
  lift: 0.3,
  gap: 5.5,
  /** Seconds for iron-gall ink to go from pale to black. (On a real page it is
   *  hours to days: ferrous gallate is nearly colourless and the black ferric
   *  complex forms as air reaches it. The order of events is the true part.) */
  dry: 3,
  /** Seconds to scrape a line, and how much of it the vellum keeps. */
  scrape: 0.55,
  ghost: 0.08,
  maxLine: 760,
  maxMarks: 48,
} as const;

/** The broad-nib rule: a stroke is as wide as the nib's edge seen from the
 *  direction of travel. Along the edge it is a hairline; across it, the full nib. */
export function nibWidth(strokeAngle: number, nib: number, press = 1): number {
  return nib * press * Math.abs(Math.sin(strokeAngle - PEN.angle)) + PEN.hair;
}

/** 0 just written (pale) .. 1 oxidised (black). */
export const inkAge = (age: number): number => smoothstep(age / PEN.dry);

export interface Pt {
  x: number;
  y: number;
  /** Half the nib's edge at this point, after pressure. */
  w: number;
  /** When it was written, on the scribe's clock. */
  t: number;
  /** The pen came down here: do not join to the point before. */
  up: boolean;
}

export interface Mark {
  kind: "punctus" | "capitulum" | "dot" | "blot";
  x: number;
  y: number;
  t: number;
  seed: number;
  line: number;
}

export interface Line {
  pts: Pt[];
  /** What the knife left of the line before. */
  ghost: Pt[];
  ghostA: number;
  /** The scraped patch: its extent and how far the scraping has got, 0..1. */
  patch: { x0: number; x1: number; a: number } | null;
}

/** Ruling takes this long while thinking; a scribe about to write is quicker. */
export const RULING = { think: 2.4, speak: 0.45 } as const;
/** Seconds for the border to unfurl, and to be scraped at the next topic. */
export const BORDER = { grow: 0.9, fade: 0.5 } as const;

/** The lab's stand-in for speech, for pinning a finished page. */
function chant(t: number): number {
  const phrase = t % 1.9 < 1.45 ? 1 : 0;
  const syl = Math.pow(Math.max(0, Math.sin(t * Math.PI * 4.5)), 1.6);
  const loud = 0.55 + 0.45 * Math.sin(t * 7.3 + 1) * Math.sin(t * 2.1);
  return phrase * syl * loud * 0.8;
}

export interface ScribeInput {
  dt: number;
  mood: Mood;
  /** Motion budget: nothing is written or dries once it is spent. */
  budget: number;
  voice: number;
  think: number;
}

export class Scribe {
  lines: Line[];
  marks: Mark[] = [];
  /** 0..1: pricking, then the frame, then each baseline. */
  ruling = 0;
  /** The border: 0..1 grown, 0..1 visible. -1 grown means there is none. */
  border = -1;
  borderA = 0;
  private borderFading = false;
  /** The scribe's clock. It only runs while there is budget. */
  now = 0;
  /** When ink last touched the page. */
  wet = -100;
  cur = 0;
  penX: number;
  down = false;
  private quiet = 0;
  private phase = 0;
  private size = 0;
  private acc = 0;
  private lastMood: Mood | null = null;
  private needCap = true;

  constructor(private rand: () => number, readonly page: PageLayout = PAGE_LARGE) {
    this.lines = [];
    for (let i = 0; i < page.lines; i++) this.lines.push({ pts: [], ghost: [], ghostA: 0, patch: null });
    this.penX = page.left;
  }

  /** Lines are written top to bottom; line 0 is the top one. */
  lineY(i: number): number {
    return this.page.base - (this.page.lines - 1 - i) * this.page.lead;
  }

  count(): number {
    let n = 0;
    for (const l of this.lines) n += l.pts.length;
    return n;
  }

  private mark(kind: Mark["kind"], x: number, y: number, t: number, line: number) {
    if (this.marks.length >= PEN.maxMarks) this.marks.shift();
    this.marks.push({ kind, x, y, t, seed: this.rand() * 1000, line });
    this.wet = Math.max(this.wet, t);
  }

  /** The knife: the line goes, its ghost stays. */
  private scrapeLine(i: number) {
    const l = this.lines[i];
    this.marks = this.marks.filter((m) => m.line !== i);
    if (l.pts.length === 0) return;
    let x0 = Infinity;
    let x1 = -Infinity;
    for (const p of l.pts) {
      if (p.x < x0) x0 = p.x;
      if (p.x > x1) x1 = p.x;
    }
    l.ghost = l.pts;
    l.pts = [];
    l.ghostA = 1;
    l.patch = { x0: x0 - 2, x1: x1 + 2, a: 0 };
  }

  /** A new speech: everything written before is scraped, the pen goes home. */
  private begin() {
    for (let i = 0; i < this.lines.length; i++) this.scrapeLine(i);
    this.cur = 0;
    this.down = false;
    this.quiet = 0;
    this.size = 0;
    this.penX = this.page.left;
    if (this.needCap) {
      // A new subject opens with a capitulum, in red, as a rubricator would.
      this.mark("capitulum", this.page.left + this.page.nib * 1.1, this.lineY(0), this.now, 0);
      this.penX += this.page.nib * 3.2;
      this.needCap = false;
    }
  }

  private newline() {
    this.cur = (this.cur + 1) % this.lines.length;
    this.scrapeLine(this.cur);
    this.penX = this.page.left;
    this.down = false;
  }

  /**
   * One tick of the pen, `1 / PEN.rate` long.
   *
   * The hand has a cadence of its own (`hz` letters a second) and writes the
   * chain of loops every child fills a copybook line with: a point on a wheel
   * rolling along the baseline, x = vt - a sin(wt), y = -r (1 - cos(wt)), which
   * loops back on itself wherever a*w > v. The VOICE is the size of the wheel:
   * any sound writes a letter body (an "e"), a loud syllable throws an ascender
   * (an "l"), the gap between syllables is the hairline that joins two
   * letters, and a real pause lifts the pen and leaves a word space.
   */
  private write(voice: number) {
    const { page } = this;
    const h = 1 / PEN.rate;
    const g = clamp(voice * PEN.gain, 0, 1);
    let start = false;
    if (g > 0.05) {
      this.quiet = 0;
      if (!this.down) {
        this.down = true;
        this.phase = 0;
        start = true;
      }
    } else {
      this.quiet += h;
      if (this.down && this.quiet > PEN.lift) {
        this.down = false;
        this.penX += PEN.gap;
      }
    }
    // Break the line at a foot, never half-way up a loop — unless it has run
    // clean out of vellum.
    if ((this.penX > page.right - 6 && Math.cos(this.phase) > 0.9) || this.penX > page.right - 1) {
      this.newline();
      return;
    }
    if (!this.down) return;
    // How big the wheel is. It follows the voice quickly up and slowly down,
    // so a loop that has begun is finished.
    const body = smoothstep(g * 5);
    const to = page.height * (PEN.xHeight * body + (1 - PEN.xHeight) * smoothstep((g - 0.4) / 0.5));
    this.size += (to - this.size) * (to > this.size ? 0.12 : 0.05);
    // Between syllables the wheel stops at the foot of the letter and the pen
    // only slides: that is the join.
    const atFoot = Math.cos(this.phase) > 0.96;
    if (g > 0.05 || !atFoot) this.phase += 2 * Math.PI * page.hz * h * (0.8 + 0.35 * g);
    this.penX += page.speed * h * (g > 0.05 ? 0.6 + 0.4 * g : 0.5);
    const r = this.size / 2;
    const a = (0.5 + 0.1 * this.size) * (page.speed / 30);
    const rise = r * (1 - Math.cos(this.phase));
    const x = this.penX - a * Math.sin(this.phase) + PEN.slant * rise;
    const y = this.lineY(this.cur) - rise + (noise2(this.penX * 0.3, this.cur * 7.3) - 0.5) * 0.5;
    const line = this.lines[this.cur];
    const last = line.pts[line.pts.length - 1];
    if (!start && last && Math.hypot(x - last.x, y - last.y) < PEN.grain) return;
    // Pressure: a quill opens under the hand, and the hand follows the voice.
    const w = 0.5 * page.nib * (0.42 + 0.58 * body);
    line.pts.push({ x, y, w: start || !last ? w : lerp(last.w, w, 0.4), t: this.now, up: start || !last });
    this.wet = this.now;
    if (line.pts.length >= PEN.maxLine) this.newline();
  }

  /** A sentence ended: a punctus, at mid-height, and the pen moves on. */
  clause() {
    if (this.lastMood !== "speak" || this.lines[this.cur].pts.length === 0) return;
    this.mark("punctus", this.penX + this.page.nib * 0.9, this.lineY(this.cur) - this.page.height * 0.3, this.now, this.cur);
    this.penX += this.page.nib * 1.6 + PEN.gap * 0.6;
    this.down = false;
  }

  /** A new subject: the border comes off, and the next line opens in red. */
  topic() {
    this.needCap = true;
    if (this.border >= 0) this.borderFading = true;
  }

  /** Expunction: a row of dots under the last word, and the blot that caused it. */
  expunge() {
    const { page } = this;
    let li = -1;
    for (let k = 0; k < this.lines.length; k++) {
      const i = (this.cur - k + this.lines.length) % this.lines.length;
      if (this.lines[i].pts.length > 0) {
        li = i;
        break;
      }
    }
    if (li < 0) {
      this.mark("blot", page.right - 22, page.base - page.height * 0.3, this.now, this.cur);
      return;
    }
    const pts = this.lines[li].pts;
    let from = pts.length - 1;
    while (from > 0 && !pts[from].up) from--;
    let x0 = Infinity;
    let x1 = -Infinity;
    for (let i = from; i < pts.length; i++) {
      if (pts[i].x < x0) x0 = pts[i].x;
      if (pts[i].x > x1) x1 = pts[i].x;
    }
    const pitch = page.nib * 1.15;
    const n = clamp(Math.round((x1 - x0) / pitch) + 1, 3, 12);
    const mid = (x0 + x1) / 2;
    for (let i = 0; i < n; i++) {
      this.mark("dot", mid + (i - (n - 1) / 2) * pitch, this.lineY(li) + page.nib * 1.05, this.now + i * 0.07, li);
    }
    this.mark("blot", Math.min(page.right - 4, x1 + page.nib * 2.2), this.lineY(li) - page.height * 0.42, this.now, li);
  }

  /** The border grows. */
  flourish() {
    this.border = 0;
    this.borderA = 1;
    this.borderFading = false;
  }

  /** Write `sec` of speech and let it dry: a finished page, for a still. */
  rehearse(sec: number) {
    const dt = 1 / 60;
    for (let t = 0; t < sec; t += dt) this.step({ dt, mood: "speak", budget: 1, voice: chant(t), think: 0 });
    this.step({ dt, mood: "idle", budget: 1, voice: 0, think: 0 });
    this.ruling = 1;
    this.finish();
  }

  /** The budget is spent: whatever was drying is dry, whatever was being
   *  scraped is gone. Nothing is left half-way. */
  finish() {
    this.now = Math.max(this.now, this.wet + PEN.dry + 1);
    this.acc = 0;
    this.down = false;
    for (const l of this.lines) {
      if (l.ghost.length) l.ghostA = PEN.ghost;
      if (l.patch) l.patch.a = 1;
    }
    if (this.border >= 0) {
      if (this.borderFading) {
        this.border = -1;
        this.borderA = 0;
        this.borderFading = false;
      } else this.border = 1;
    }
  }

  step(i: ScribeInput) {
    const changed = i.mood !== this.lastMood;
    const first = this.lastMood === null;
    this.lastMood = i.mood;
    if (i.budget <= 0.02) {
      this.finish();
      return;
    }
    const { dt } = i;
    this.now += dt;

    if (changed && !first) {
      if (i.mood === "speak") this.begin();
      else if (i.mood === "oops") this.expunge();
      else if (i.mood === "cheer") this.flourish();
    } else if (changed && i.mood === "speak") this.begin();

    if (i.mood === "speak") {
      this.ruling = Math.min(1, this.ruling + dt / RULING.speak);
      this.acc += dt;
      const h = 1 / PEN.rate;
      // At most a few ticks a frame: a stalled tab must not write a page at once.
      let guard = 18;
      while (this.acc >= h - 1e-9 && guard-- > 0) {
        this.acc -= h;
        this.write(i.voice);
      }
      if (guard <= 0) this.acc = 0;
    } else {
      this.down = false;
      if (i.mood === "think") this.ruling = Math.min(1, this.ruling + (dt * clamp(i.think * 1.6, 0, 1)) / RULING.think);
    }

    for (const l of this.lines) {
      if (l.ghost.length && l.ghostA > PEN.ghost) l.ghostA = Math.max(PEN.ghost, l.ghostA - (dt / PEN.scrape) * (1 - PEN.ghost));
      if (l.patch && l.patch.a < 1) l.patch.a = Math.min(1, l.patch.a + dt / PEN.scrape);
    }

    if (this.border >= 0) {
      if (this.border < 1) this.border = Math.min(1, this.border + dt / BORDER.grow);
      if (this.borderFading) {
        this.borderA -= dt / BORDER.fade;
        if (this.borderA <= 0) {
          this.border = -1;
          this.borderA = 0;
          this.borderFading = false;
        }
      }
    }
  }

  moving(): boolean {
    if (this.now - this.wet < PEN.dry) return true;
    for (const l of this.lines) {
      if (l.ghost.length && l.ghostA > PEN.ghost) return true;
      if (l.patch && l.patch.a < 1) return true;
    }
    return (this.border >= 0 && this.border < 1) || this.borderFading;
  }
}

// --- the border -----------------------------------------------------------------

export interface Sprig {
  /** Where along the stem it leaves, 0..1, and where it ends up. */
  u: number;
  x0: number;
  y0: number;
  x: number;
  y: number;
  ang: number;
  kind: "ivy" | "ball" | "bloom";
  facet: number;
}

export interface Rinceau {
  pts: Vec[];
  /** Cumulative length along `pts`, 0..1. */
  u: number[];
  sprigs: Sprig[];
  bud: Vec;
}

/**
 * The border: one hairline stem from under the worm's tail, along the foot of
 * the text block, up its far side, ending in a curl with a gilded bud; small
 * gold ivy leaves, gold besants and flowers on stalks either side. This is the
 * rinceaux border of a fifteenth-century French book of hours, which is exactly
 * that: pen hairlines and burnished gold on bare vellum.
 */
export function rinceau(rand: () => number, page: PageLayout = PAGE_LARGE): Rinceau {
  const pts: Vec[] = [];
  const xL = page.left - 7;
  const yB = BASE_Y + 3.6;
  const yT = page.base - (page.lines - 1) * page.lead - page.height - 1;
  const R = 6;
  for (let x = CX - 7; x > xL + R; x -= 2.5) pts.push({ x, y: yB + Math.sin(x * 0.15) * 0.6 });
  for (let k = 0; k <= 6; k++) {
    const a = Math.PI / 2 + (k / 6) * (Math.PI / 2);
    pts.push({ x: xL + R + Math.cos(a) * R, y: yB - R + Math.sin(a) * R });
  }
  for (let y = yB - R - 2.5; y > yT; y -= 2.5) pts.push({ x: xL + Math.sin((yB - y) * 0.13) * 1.3, y });
  // The curl: one and a half turns, tightening.
  const turns = 1.45;
  const r0 = 5.6;
  const cx = xL + r0;
  for (let k = 0; k <= 26; k++) {
    const w = k / 26;
    const a = Math.PI + w * turns * Math.PI * 2;
    const r = lerp(r0, 1.3, Math.pow(w, 0.8));
    pts.push({ x: cx + Math.cos(a) * r, y: yT + Math.sin(a) * r });
  }
  const u: number[] = [0];
  for (let k = 1; k < pts.length; k++) u.push(u[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y));
  const total = u[u.length - 1];
  for (let k = 0; k < u.length; k++) u[k] /= total;

  const sprigs: Sprig[] = [];
  const kinds: Sprig["kind"][] = ["ivy", "ball", "ivy", "bloom"];
  let next = 9;
  let side = 1;
  let n = 0;
  const curlAt = total - 2 * Math.PI * turns * 3.2;
  for (let k = 1; k < pts.length - 1; k++) {
    const d = u[k] * total;
    if (d < next || d > curlAt) continue;
    next = d + 7.5 + rand() * 3;
    const tan = Math.atan2(pts[k + 1].y - pts[k - 1].y, pts[k + 1].x - pts[k - 1].x);
    const ang = tan + side * (62 + rand() * 24) * DEG;
    // Along the foot of the page there is no room below the stem.
    const below = Math.sin(ang) > 0.3 && pts[k].y > BASE_Y;
    const len = below ? 1.4 : 3 + rand() * 1.4;
    sprigs.push({
      u: u[k],
      x0: pts[k].x,
      y0: pts[k].y,
      x: pts[k].x + Math.cos(ang) * len,
      y: pts[k].y + Math.sin(ang) * len,
      ang,
      kind: below ? "ball" : kinds[n % kinds.length],
      facet: (rand() * 2 - 1) * GOLD.spread,
    });
    side = -side;
    n++;
  }
  return { pts, u, sprigs, bud: pts[pts.length - 1] };
}

// --- the drawing ----------------------------------------------------------------

type RGB = readonly [number, number, number];
interface Pigments {
  /** Ink just laid, ink oxidised, and their opacities. */
  fresh: RGB;
  dry: RGB;
  freshA: number;
  dryA: number;
  red: string;
  lapis: string;
  green: string;
  rule: string;
  /** What the knife leaves: a paler, rougher patch. */
  scraped: string;
  scratch: string;
  shadow: string;
}
const PIGMENTS: Record<Face, Pigments> = {
  day: {
    fresh: [150, 128, 100],
    dry: [38, 26, 14],
    freshA: 0.6,
    dryA: 0.94,
    red: "#8f2014",
    lapis: "#243f94",
    green: "#2c6a52",
    rule: "rgba(110,82,44,0.36)",
    scraped: "rgba(255,250,236,0.36)",
    scratch: "rgba(120,92,52,0.16)",
    shadow: "rgb(64,42,16)",
  },
  // By candle the page is dark and the ink is the colour of vellum: it goes
  // down dim and comes up bright.
  night: {
    fresh: [116, 100, 74],
    dry: [238, 223, 186],
    freshA: 0.6,
    dryA: 0.92,
    red: "#ee7c62",
    lapis: "#9bb4f5",
    green: "#7fc7a4",
    rule: "rgba(232,189,98,0.24)",
    scraped: "rgba(150,118,70,0.13)",
    scratch: "rgba(232,200,130,0.10)",
    shadow: "rgb(0,0,0)",
  },
};

const INK_STEPS = 10;

/** A soft warm disc: the candle's pool, and the halo round lit gold. */
function glowSprite(inner: string, mid: string, outer: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 96;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(48, 48, 0, 48, 48, 48);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.4, mid);
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 96, 96);
  return c;
}

/** Burnished leaf away from its highlight: deep, brown at the rim, laid over a
 *  red bole that shows at the very edge where the leaf has rubbed thin. */
function leafSprite(night: boolean): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  g.fillStyle = night ? "#a3432c" : "#8e2f1c";
  g.beginPath();
  g.arc(32, 32, 32, 0, Math.PI * 2);
  g.fill();
  const grad = g.createRadialGradient(36, 27, 2, 32, 32, 29.5);
  if (night) {
    grad.addColorStop(0, "#d9a944");
    grad.addColorStop(0.45, "#a97824");
    grad.addColorStop(0.85, "#6d4912");
    grad.addColorStop(1, "#4a300b");
  } else {
    grad.addColorStop(0, "#e8c463");
    grad.addColorStop(0.45, "#c79a36");
    grad.addColorStop(0.85, "#946a1c");
    grad.addColorStop(1, "#6e4a12");
  }
  g.fillStyle = grad;
  g.beginPath();
  g.arc(32, 32, 29.5, 0, Math.PI * 2);
  g.fill();
  return c;
}

const marginaliaFx: WormFxFactory = (host) => {
  const small = host.scale() < 1.4;
  const page = small ? PAGE_SMALL : PAGE_LARGE;
  const scribe = new Scribe(host.rng, page);
  const flame = new Flame(host.rng);
  const head = new HeadTracker();
  const vine = rinceau(seeded(3 + Math.floor(host.rng() * 1000)), page);
  const flakeRand = seeded(41);
  const flakes = GOLD.beads.map(() => leafFlakes(flakeRand));
  const tipFlakes = [leafFlakes(flakeRand, 5), leafFlakes(flakeRand, 5)];

  const pin = fxOverride();
  if (pin === "written" || pin === "border") scribe.rehearse(11);
  if (pin === "ruled") scribe.ruling = 1;
  if (pin === "border") {
    scribe.flourish();
    scribe.finish();
  }

  // Sprites, baked once.
  const pool = glowSprite("rgba(255,196,104,1)", "rgba(255,172,80,0.5)", "rgba(255,150,60,0)");
  const amber = glowSprite("rgba(255,176,84,1)", "rgba(255,160,70,0.45)", "rgba(255,150,60,0)");
  const shine = glowSprite("rgba(255,250,224,1)", "rgba(255,226,150,0.42)", "rgba(255,210,120,0)");
  const leaf = { day: leafSprite(false), night: leafSprite(true) };

  // The shadow is drawn small and stretched: the stretch IS the blur.
  const SH_MIN = 1.5;
  const sh = document.createElement("canvas");
  sh.width = Math.ceil(FX_W / SH_MIN) + 2;
  sh.height = Math.ceil(FX_H / SH_MIN) + 2;
  const shx = sh.getContext("2d")!;
  // Darkest at the foot, where shadow and thing meet; thinner where it has
  // travelled furthest. In the worm's own space, so it shears with the shadow.
  const fall = shx.createLinearGradient(0, BASE_Y + 5, 0, BASE_Y - 104);
  fall.addColorStop(0, "rgba(0,0,0,1)");
  fall.addColorStop(1, "rgba(0,0,0,0.5)");

  let hours: HoursState = hoursAt(hoursNow());
  let hoursRead = typeof performance !== "undefined" ? performance.now() : 0;
  let lastVoice = 0;
  let flash = 0;
  const faceNow = (): Face => {
    const f = typeof document !== "undefined" ? document.documentElement.dataset.face : undefined;
    return f === "day" || f === "night" ? f : hours.face;
  };

  const hair = (min: number) => Math.max(min, 0.85 / host.scale());

  const drawShadow = (u: CanvasRenderingContext2D, pose: WormPose, light: RoomLight, pig: Pigments, night: boolean) => {
    const q = clamp(light.soft, SH_MIN, 9);
    const w = Math.ceil(FX_W / q);
    const h = Math.ceil(FX_H / q);
    shx.setTransform(1, 0, 0, 1, 0, 0);
    shx.clearRect(0, 0, w + 2, h + 2);
    const foot = BASE_Y + 4.5;
    // view -> shadow -> the small canvas
    shx.setTransform(1 / q, 0, 0, 1 / q, FX_PAD.left / q, FX_PAD.top / q);
    shx.transform(1, 0, -light.kx, light.ky, light.kx * foot, foot * (1 - light.ky));
    // Every shape filled on its own, opaque: as ONE path the body and the
    // beads wind opposite ways and cancel wherever they overlap.
    shx.fillStyle = shx.strokeStyle = "#000";
    shx.lineCap = "round";
    for (const s of pose.shapes) {
      const solid = s.key === "body" || s.key === "head" || s.key.startsWith("bead");
      // The feelers too: without them it is the shadow of a club.
      const feeler = s.key.startsWith("antenna");
      if (!solid && !feeler) continue;
      if (s.k === "circle") {
        shx.beginPath();
        shx.arc(s.cx, s.cy, s.r, 0, Math.PI * 2);
        shx.fill();
      } else if (s.k === "path") {
        if (solid) shx.fill(new Path2D(s.d));
        else {
          shx.lineWidth = s.sw ?? 3;
          shx.stroke(new Path2D(s.d));
        }
      }
    }
    shx.globalCompositeOperation = "destination-in";
    shx.fillStyle = fall;
    shx.fillRect(-FX_PAD.left * 3, -FX_H * 3, FX_W * 6, FX_H * 6);
    // Tint it: `source-in` keeps the alpha and swaps the colour.
    shx.setTransform(1, 0, 0, 1, 0, 0);
    shx.globalCompositeOperation = "source-in";
    shx.fillStyle = pig.shadow;
    shx.fillRect(0, 0, w + 2, h + 2);
    shx.globalCompositeOperation = "source-over";

    u.save();
    u.imageSmoothingEnabled = true;
    u.imageSmoothingQuality = "high";
    // Two stamps half a cell apart take the corners off the bilinear stretch.
    const stamps: [number, number][] = [
      [0, 0],
      [q * 0.5, -q * 0.5],
    ];
    if (night) u.globalCompositeOperation = "destination-out";
    for (const [dx, dy] of stamps) {
      u.globalAlpha = light.dark * 0.56;
      u.drawImage(sh, 0, 0, w, h, -FX_PAD.left + dx, -FX_PAD.top + dy, w * q, h * q);
    }
    u.restore();
  };

  /** One stroke run as the sweep of the nib's edge: the thicks and thins are
   *  geometry, not a width looked up. */
  const ex = Math.cos(PEN.angle);
  const ey = Math.sin(PEN.angle);
  const sweep = (ctx: CanvasPath, pts: Pt[], a: number, b: number) => {
    for (let i = a; i < b; i++) {
      const p = pts[i];
      const n = pts[i + 1];
      if (n.up) continue;
      const ax = p.x - ex * p.w;
      const ay = p.y - ey * p.w;
      const bx = p.x + ex * p.w;
      const by = p.y + ey * p.w;
      const cx = n.x + ex * n.w;
      const cy = n.y + ey * n.w;
      const dx = n.x - ex * n.w;
      const dy = n.y - ey * n.w;
      // Wind every quad the same way, or two that cross cancel into a hole.
      const area = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
      ctx.moveTo(ax, ay);
      if (area >= 0) {
        ctx.lineTo(bx, by);
        ctx.lineTo(cx, cy);
        ctx.lineTo(dx, dy);
      } else {
        ctx.lineTo(dx, dy);
        ctx.lineTo(cx, cy);
        ctx.lineTo(bx, by);
      }
      ctx.closePath();
    }
  };
  /** The two edges the nib's corners trace. Ink pools at the edge of a wet
   *  stroke as it dries (the coffee-ring effect), so the rim is darker. */
  const rails = (ctx: CanvasPath, pts: Pt[], a: number, b: number) => {
    for (const sgn of [-1, 1]) {
      let pen = false;
      for (let i = a; i <= b; i++) {
        const p = pts[i];
        const x = p.x + sgn * ex * p.w;
        const y = p.y + sgn * ey * p.w;
        if (!pen || p.up) {
          ctx.moveTo(x, y);
          pen = true;
        } else ctx.lineTo(x, y);
      }
    }
  };
  const inkStyle = (pig: Pigments, k: number, alpha: number) => {
    const r = Math.round(lerp(pig.fresh[0], pig.dry[0], k));
    const g = Math.round(lerp(pig.fresh[1], pig.dry[1], k));
    const b = Math.round(lerp(pig.fresh[2], pig.dry[2], k));
    return `rgba(${r},${g},${b},${alpha.toFixed(3)})`;
  };

  /** Ink that has stopped changing is kept as two paths and not rebuilt. */
  const kept = new WeakMap<Pt[], { n: number; fill: Path2D; edge: Path2D }>();
  const keep = (pts: Pt[]) => {
    let c = kept.get(pts);
    if (!c || c.n !== pts.length) {
      c = { n: pts.length, fill: new Path2D(), edge: new Path2D() };
      sweep(c.fill, pts, 0, pts.length - 1);
      rails(c.edge, pts, 0, pts.length - 1);
      kept.set(pts, c);
    }
    return c;
  };

  const drawInk = (u: CanvasRenderingContext2D, pig: Pigments) => {
    const hl = hair(PEN.hair);
    u.lineJoin = "round";
    u.lineCap = "round";
    for (let li = 0; li < scribe.lines.length; li++) {
      const l = scribe.lines[li];
      const y = scribe.lineY(li);
      // The scraped patch: paler than the page, with the knife's strokes in it.
      if (l.patch) {
        const { x0, x1, a } = l.patch;
        const top = y - page.height * 1.02;
        const bot = y + page.nib * 1.6;
        const reach = x0 + (x1 - x0) * smoothstep(a * 1.15);
        u.fillStyle = pig.scraped;
        u.beginPath();
        // A ragged edge: nobody scrapes a rectangle.
        const step = 3;
        u.moveTo(x0, bot);
        for (let x = x0; x <= reach; x += step) u.lineTo(x, top + (noise2(x * 0.31, li * 3.7) - 0.5) * 3.2);
        u.lineTo(reach, top + 1);
        for (let x = reach; x >= x0; x -= step) u.lineTo(x, bot + (noise2(x * 0.27, li * 5.1 + 9) - 0.5) * 2.4);
        u.closePath();
        u.fill();
        u.strokeStyle = pig.scratch;
        u.lineWidth = hl;
        u.beginPath();
        for (let k = 0; k < 9; k++) {
          const sx = x0 + (x1 - x0) * noise2(k * 1.7, li * 2.3 + 1);
          if (sx > reach - 4) continue;
          const sy = top + (bot - top) * (0.15 + 0.7 * noise2(k * 2.9, li * 1.3 + 4));
          const len = 5 + 9 * noise2(k * 0.7, li + 8);
          u.moveTo(sx, sy);
          u.lineTo(Math.min(reach, sx + len), sy - len * 0.22);
        }
        u.stroke();
      }
      // The ghost: what the vellum kept.
      if (l.ghost.length > 1 && l.ghostA > 0.004) {
        const c = keep(l.ghost);
        u.fillStyle = u.strokeStyle = inkStyle(pig, 1, l.ghostA * pig.dryA);
        u.lineWidth = hl;
        u.fill(c.fill);
        u.stroke(c.edge);
      }
      // The line itself, in runs of one age: old ink is one path, and only
      // the last three seconds of it are cut finer.
      const pts = l.pts;
      if (pts.length > 1 && scribe.now - pts[pts.length - 1].t >= PEN.dry) {
        const c = keep(pts);
        u.fillStyle = u.strokeStyle = inkStyle(pig, 1, pig.dryA);
        u.lineWidth = hl;
        u.fill(c.fill);
        u.stroke(c.edge);
        continue;
      }
      let a = 0;
      while (a < pts.length - 1) {
        const step = Math.round(inkAge(scribe.now - pts[a].t) * INK_STEPS);
        let b = a + 1;
        while (b < pts.length - 1 && Math.round(inkAge(scribe.now - pts[b].t) * INK_STEPS) === step) b++;
        const k = step / INK_STEPS;
        u.fillStyle = inkStyle(pig, k, lerp(pig.freshA, pig.dryA, k));
        u.beginPath();
        sweep(u, pts, a, b);
        u.fill();
        u.strokeStyle = inkStyle(pig, Math.min(1, k + 0.3), lerp(0.8, 0.95, k));
        u.lineWidth = hl;
        u.beginPath();
        rails(u, pts, a, b);
        u.stroke();
        a = b;
      }
    }

    for (const m of scribe.marks) {
      const age = scribe.now - m.t;
      if (age < 0) continue;
      const k = inkAge(age);
      const y0 = m.y;
      if (m.kind === "punctus") {
        // One dab of the nib: a lozenge.
        const s = page.nib * 0.62;
        u.fillStyle = inkStyle(pig, k, lerp(pig.freshA, pig.dryA, k));
        u.beginPath();
        u.moveTo(m.x - ex * s, y0 - ey * s);
        u.lineTo(m.x + ey * s * 0.8, y0 - ex * s * 0.8);
        u.lineTo(m.x + ex * s, y0 + ey * s);
        u.lineTo(m.x - ey * s * 0.8, y0 + ex * s * 0.8);
        u.closePath();
        u.fill();
      } else if (m.kind === "dot") {
        u.fillStyle = inkStyle(pig, k, lerp(pig.freshA, pig.dryA, k));
        u.beginPath();
        u.arc(m.x, y0, Math.max(page.nib * 0.25, 0.6 / host.scale()) * smoothstep(age / 0.08), 0, Math.PI * 2);
        u.fill();
      } else if (m.kind === "capitulum") {
        // The rubricator's paragraph mark: a filled C with a stroke through it.
        const s = page.height * 0.62;
        const grow = smoothstep(age / 0.3);
        u.save();
        u.globalAlpha = 0.35 + 0.6 * k;
        u.fillStyle = pig.red;
        u.strokeStyle = pig.red;
        u.beginPath();
        u.arc(m.x + s * 0.12, y0 - s * 0.5, s * 0.46, Math.PI * 0.5, Math.PI * (0.5 + grow), false);
        u.closePath();
        u.fill();
        u.lineWidth = Math.max(page.nib * 0.32, hl);
        u.lineCap = "butt";
        u.beginPath();
        u.moveTo(m.x + s * 0.18, y0 - s * 1.06);
        u.lineTo(m.x + s * 0.18, y0 - s * 1.06 + s * 1.3 * grow);
        u.moveTo(m.x + s * 0.44, y0 - s * 1.06);
        u.lineTo(m.x + s * 0.44, y0 - s * 1.06 + s * 1.3 * grow);
        u.moveTo(m.x - s * 0.1, y0 - s * 1.02);
        u.lineTo(m.x - s * 0.1 + s * 0.78 * grow, y0 - s * 1.02);
        u.stroke();
        u.restore();
      } else {
        // A blot. The drop spreads as the square root of time (capillary
        // wicking: Lucas-Washburn), and further along the fibres than across.
        const R = page.nib * 1.35 * Math.sqrt(clamp(age / 0.9, 0.02, 1));
        const fibre = -0.09;
        u.save();
        u.translate(m.x, y0);
        u.rotate(fibre);
        u.fillStyle = inkStyle(pig, k, lerp(pig.freshA + 0.1, pig.dryA, k));
        u.beginPath();
        const N = 18;
        for (let j = 0; j <= N; j++) {
          const a = (j / N) * Math.PI * 2;
          const rr = R * (0.78 + 0.42 * noise2(Math.cos(a) * 1.6 + m.seed, Math.sin(a) * 1.6));
          const px = Math.cos(a) * rr * 1.3;
          const py = Math.sin(a) * rr * 0.92;
          if (j === 0) u.moveTo(px, py);
          else u.lineTo(px, py);
        }
        u.closePath();
        u.fill();
        u.strokeStyle = inkStyle(pig, Math.min(1, k + 0.3), 0.85);
        u.lineWidth = hl;
        u.stroke();
        // Feathering: hairlines drawn out along the fibres, slower than the drop.
        const reach = Math.sqrt(clamp((age - 0.1) / 1.6, 0, 1));
        u.beginPath();
        for (let j = 0; j < 12; j++) {
          const side = j % 2 ? 1 : -1;
          const oy = (noise2(j * 3.3, m.seed) - 0.5) * R * 1.5;
          const len = R * (1.2 + 1.9 * noise2(j * 1.9 + 5, m.seed)) * reach;
          if (len < 0.3) continue;
          u.moveTo(side * R * 0.9, oy);
          u.lineTo(side * (R * 0.9 + len), oy + (noise2(j, m.seed + 3) - 0.5) * 1.2);
        }
        u.stroke();
        // Spatter: thrown at once, so already there.
        for (let j = 0; j < 5; j++) {
          const a = noise2(j * 4.1, m.seed + 7) * Math.PI * 2;
          const d = page.nib * (1.9 + 2.2 * noise2(j * 2.3, m.seed + 11));
          u.beginPath();
          u.arc(Math.cos(a) * d * 1.2, Math.sin(a) * d * 0.8, Math.max(0.5 / host.scale(), page.nib * (0.1 + 0.16 * noise2(j * 5.7, m.seed))), 0, Math.PI * 2);
          u.fill();
        }
        u.restore();
      }
    }
  };

  /** Pricking and ruling: holes pricked down both edges, the frame, then a
   *  baseline from prick to prick, in plummet (lead), which is grey and faint. */
  const drawRuling = (u: CanvasRenderingContext2D, pig: Pigments) => {
    const r = scribe.ruling;
    if (r <= 0) return;
    const n = page.lines;
    const top = scribe.lineY(0) - page.height - 2;
    const bot = page.base + 2.5;
    const xl = page.left - 2.5;
    const xr = page.right + 2.5;
    u.strokeStyle = pig.rule;
    u.fillStyle = pig.rule;
    u.lineWidth = hair(0.28);
    u.lineCap = "butt";
    const pricks = clamp(r / 0.22, 0, 1) * n * 2;
    for (let i = 0; i < n * 2; i++) {
      if (i >= pricks) break;
      const y = scribe.lineY(i >> 1);
      u.beginPath();
      u.arc(i % 2 ? xr + 2.2 : xl - 2.2, y, Math.max(0.42, 0.6 / host.scale()), 0, Math.PI * 2);
      u.fill();
    }
    const frame = smoothstep((r - 0.2) / 0.25);
    if (frame > 0) {
      u.beginPath();
      u.moveTo(xl, top);
      u.lineTo(xl, lerp(top, bot, frame));
      u.moveTo(xr, top);
      u.lineTo(xr, lerp(top, bot, frame));
      u.stroke();
    }
    for (let i = 0; i < n; i++) {
      const w = smoothstep((r - 0.45 - (0.55 * i) / n) / (0.55 / n));
      if (w <= 0) continue;
      const y = scribe.lineY(i);
      u.beginPath();
      u.moveTo(xl - 2.2, y);
      u.lineTo(lerp(xl - 2.2, xr + 2.2, w), y);
      u.stroke();
    }
  };

  /** A spot of leaf off the worm: flat gold, a dark edge, and one facet. */
  const goldDot = (u: CanvasRenderingContext2D, x: number, y: number, r: number, night: boolean, glint: number) => {
    u.fillStyle = night ? "#c9993a" : "#c8992f";
    u.beginPath();
    u.arc(x, y, r, 0, Math.PI * 2);
    u.fill();
    u.fillStyle = night ? "#f3d98c" : "#f0d37c";
    u.beginPath();
    u.arc(x + r * 0.25, y - r * 0.3, r * 0.5, 0, Math.PI * 2);
    u.fill();
    if (glint > 0.03) {
      u.save();
      u.globalCompositeOperation = "lighter";
      u.globalAlpha = Math.min(1, glint);
      const s = r * (1.6 + 2.6 * glint);
      u.drawImage(shine, x - s, y - s, s * 2, s * 2);
      u.restore();
    }
  };

  const drawBorder = (u: CanvasRenderingContext2D, pig: Pigments, night: boolean, half: number, tilt: number) => {
    if (scribe.border < 0 || scribe.borderA <= 0) return;
    const g = smoothstep(scribe.border);
    u.save();
    u.globalAlpha = clamp(scribe.borderA, 0, 1);
    u.strokeStyle = inkStyle(pig, 1, pig.dryA);
    u.lineWidth = hair(0.38);
    u.lineCap = "round";
    u.lineJoin = "round";
    u.beginPath();
    let tipX = vine.pts[0].x;
    let tipY = vine.pts[0].y;
    u.moveTo(tipX, tipY);
    for (let k = 1; k < vine.pts.length; k++) {
      if (vine.u[k] <= g) {
        tipX = vine.pts[k].x;
        tipY = vine.pts[k].y;
        u.lineTo(tipX, tipY);
      } else {
        const w = (g - vine.u[k - 1]) / (vine.u[k] - vine.u[k - 1]);
        tipX = lerp(vine.pts[k - 1].x, vine.pts[k].x, w);
        tipY = lerp(vine.pts[k - 1].y, vine.pts[k].y, w);
        u.lineTo(tipX, tipY);
        break;
      }
    }
    for (const s of vine.sprigs) {
      const w = smoothstep((g - s.u) / 0.07);
      if (w <= 0) continue;
      u.moveTo(s.x0, s.y0);
      u.lineTo(lerp(s.x0, s.x, w), lerp(s.y0, s.y, w));
    }
    u.stroke();
    const unit = small ? 1.5 : 1;
    for (const s of vine.sprigs) {
      const w = smoothstep((g - s.u - 0.02) / 0.07);
      if (w <= 0) continue;
      const glint = flakeGlint(s.facet, tilt, half);
      if (s.kind === "ball") {
        goldDot(u, s.x, s.y, 1.25 * unit * w, night, glint);
      } else if (s.kind === "ivy") {
        // Three lobes and a point: an ivy leaf at the size of a seed.
        const c = Math.cos(s.ang);
        const sn = Math.sin(s.ang);
        const r = 1.15 * unit * w;
        goldDot(u, s.x - sn * r * 0.8, s.y + c * r * 0.8, r, night, 0);
        goldDot(u, s.x + sn * r * 0.8, s.y - c * r * 0.8, r, night, 0);
        goldDot(u, s.x + c * r * 1.1, s.y + sn * r * 1.1, r * 0.95, night, glint);
      } else {
        const r = 0.95 * unit * w;
        u.fillStyle = (Math.round(s.u * 97) & 1) === 0 ? pig.lapis : pig.red;
        for (let p = 0; p < 5; p++) {
          const a = s.ang + (p / 5) * Math.PI * 2;
          u.beginPath();
          u.arc(s.x + Math.cos(a) * r * 1.15, s.y + Math.sin(a) * r * 1.15, r * 0.78, 0, Math.PI * 2);
          u.fill();
        }
        goldDot(u, s.x, s.y, r * 0.7, night, glint);
      }
    }
    // The bud rides the growing tip and is gilded as it arrives.
    const bud = smoothstep((scribe.border - 0.25) / 0.3);
    if (bud > 0) {
      u.fillStyle = pig.red;
      u.beginPath();
      u.arc(tipX, tipY, 2.5 * unit * bud, 0, Math.PI * 2);
      u.fill();
      goldDot(u, tipX, tipY, 2 * unit * bud, night, 0.25 + flakeGlint(0.1, tilt, half) + (scribe.border < 1 ? 0.5 : 0));
    }
    u.restore();
  };

  /** Leaf on the worm itself, clipped to the beads it is laid on. */
  const drawGold = (o: CanvasRenderingContext2D, f: WormFxFrame, light: RoomLight, night: boolean, lit: number) => {
    const beads = beadsOf(f.pose);
    if (beads.length < 6) return;
    const swell = [f.p.swell0, f.p.swell1, f.p.swell2, f.p.swell3, f.p.swell4, f.p.swell5];
    const half = light.from / 2;
    const sprite = night ? leaf.night : leaf.day;
    let headPath: Path2D | null = null;
    for (const s of f.pose.shapes) if (s.key === "head" && s.k === "path") headPath = new Path2D(s.d);
    const cross = Math.max(0.3, 0.55 / host.scale());
    const lx = Math.cos(light.from);
    const ly = Math.sin(light.from);

    const boss = (x: number, y: number, r: number, spine: number, tilt: number, fl: Flake[]) => {
      o.drawImage(sprite, x - r, y - r, r * 2, r * 2);
      // The broad highlight: a soft patch toward the light that slides across
      // the boss as it tilts.
      const hx = x + (lx * 0.36 + Math.sin(tilt) * 0.5) * r;
      const hy = y + ly * 0.36 * r;
      o.globalCompositeOperation = "lighter";
      o.globalAlpha = (night ? 0.5 : 0.62) * lit;
      o.drawImage(shine, hx - r * 0.85, hy - r * 0.85, r * 1.7, r * 1.7);
      // The facets: nothing, nothing, then white.
      const c = Math.cos(spine);
      const s = Math.sin(spine);
      o.fillStyle = "#fff6d8";
      for (const k of fl) {
        const g = flakeGlint(k.facet, tilt, half) * lit;
        if (g < 0.04) continue;
        const px = Math.cos(k.ang) * k.rho * r * 0.82;
        const py = Math.sin(k.ang) * k.rho * r * 0.82;
        const fx2 = x + px * c - py * s;
        const fy2 = y + px * s + py * c;
        const len = cross * (1.2 + 3.4 * g);
        o.globalAlpha = Math.min(1, g * 1.15);
        o.fillRect(fx2 - len, fy2 - cross / 2, len * 2, cross);
        o.fillRect(fx2 - cross / 2, fy2 - len, cross, len * 2);
        if (g > 0.45) {
          const hr = r * 0.2 + cross * 3 * g;
          o.globalAlpha = (g - 0.45) * 1.1;
          o.drawImage(shine, fx2 - hr, fy2 - hr, hr * 2, hr * 2);
        }
      }
      o.globalCompositeOperation = "source-over";
      o.globalAlpha = 1;
    };

    for (let gi = 0; gi < GOLD.beads.length; gi++) {
      const j = GOLD.beads[gi];
      const b = beads[j];
      const prev = beads[Math.max(0, j - 1)];
      const next = beads[Math.min(5, j + 1)];
      const spine = Math.atan2(next.y - prev.y, next.x - prev.x) + Math.PI / 2;
      // A glint event runs the tilt out and back, bead after bead, neck first.
      const sweepU = clamp((1 - flash) * 1.7 - (5 - j) * 0.14, 0, 1);
      const tilt = spine + GOLD.swell * clamp(swell[j], -1, 1) + (flash > 0 ? 1.3 * Math.sin(Math.PI * sweepU) : 0);
      if (night) {
        // Gold by candle gives light back to the page round it.
        o.globalCompositeOperation = "lighter";
        o.globalAlpha = 0.16 * lit;
        o.drawImage(amber, b.x - b.r * 1.9, b.y - b.r * 1.9, b.r * 3.8, b.r * 3.8);
        o.globalCompositeOperation = "source-over";
        o.globalAlpha = 1;
      }
      o.save();
      o.beginPath();
      o.arc(b.x, b.y, b.r * 0.84, 0, Math.PI * 2);
      o.clip();
      // The bead above overlaps this one, and the head overlaps the collar.
      if (j < 5) {
        const n = beads[j + 1];
        o.beginPath();
        o.rect(-FX_PAD.left, -FX_PAD.top, FX_W, FX_H);
        o.arc(n.x, n.y, n.r + 0.35, 0, Math.PI * 2);
        o.clip("evenodd");
      }
      if (headPath && j >= 4) {
        const out = new Path2D();
        out.rect(-FX_PAD.left, -FX_PAD.top, FX_W, FX_H);
        out.addPath(headPath);
        o.clip(out, "evenodd");
      }
      boss(b.x, b.y, b.r * 0.84, spine, tilt, flakes[gi]);
      o.restore();
    }

    // White-lead dots on the green beads, in threes, as illuminators put them
    // on any field of colour. Too small to be worth drawing at 64 px.
    if (!small) {
      o.fillStyle = night ? "rgba(255,246,214,0.78)" : "rgba(255,250,230,0.85)";
      for (const j of [0, 2, 4]) {
        const b = beads[j];
        const n = beads[j + 1];
        const a = Math.atan2(n.y - b.y, n.x - b.x);
        // On the lower half of the bead, which the one above does not cover.
        const cx = b.x - Math.cos(a) * b.r * 0.42;
        const cy = b.y - Math.sin(a) * b.r * 0.42;
        const d = b.r * 0.15;
        for (let k = 0; k < 3; k++) {
          const t = a + Math.PI + (k - 1) * 2.1;
          o.beginPath();
          o.arc(cx + Math.cos(t) * d, cy + Math.sin(t) * d, b.r * 0.065, 0, Math.PI * 2);
          o.fill();
        }
      }
    }

    // The feeler tips: two gold besants.
    const tips = tipsOf(f.pose);
    for (let k = 0; k < tips.length && k < 2; k++) {
      const t = tips[k];
      const r = f.pose.head.r * 0.17 + 0.25;
      const tilt = f.pose.head.angle + f.p.antennaLag * 2.4 + (k ? 0.3 : -0.3) + (flash > 0 ? 1.3 * Math.sin(Math.PI * clamp((1 - flash) * 1.7, 0, 1)) : 0);
      o.save();
      o.beginPath();
      o.arc(t.x, t.y, r, 0, Math.PI * 2);
      o.clip();
      boss(t.x, t.y, r, f.pose.head.angle, tilt, tipFlakes[k]);
      o.restore();
    }
  };

  let armed = 0;

  const fx: WormFx = {
    frame(f: WormFxFrame) {
      const speaking = f.mood === "speak";
      const budget = f.reduced ? 0 : Math.max(f.sig.alive, speaking ? 1 : 0);
      const live = budget > 0.02;

      // The sun moves a hair a minute: re-read the clock on a slow tick, and
      // ask for one frame every few minutes so a resting shadow keeps the hour.
      const clock = performance.now();
      if (clock - hoursRead > 60_000) {
        hours = hoursAt(hoursNow());
        hoursRead = clock;
      }
      if (!f.reduced && clock - armed > 240_000) {
        armed = clock;
        host.later(300_000);
      }
      const face = faceNow();
      const night = face === "night";
      const pig = PIGMENTS[face];

      // --- the flame: only what the worm does disturbs it ---
      head.update(f.pose, f.dt);
      const asleep = f.mood === "sleep" ? 1 : 0;
      if (night && live) {
        const attack = Math.max(0, f.sig.voice - lastVoice) / Math.max(f.dt, 1e-3);
        if (speaking && attack > 1.2) flame.kick(Math.min(attack * 0.09, 0.6) * f.dt * 9);
        if (head.speed > 70) flame.kick(clamp((head.speed - 70) / 260, 0, 1) * f.dt * 5);
        flame.step(f.dt, asleep);
      } else flame.still(night ? asleep : 0);
      lastVoice = f.sig.voice;
      if (flash > 0) flash = live ? Math.max(0, flash - f.dt / 0.75) : 0;

      scribe.step({ dt: f.dt, mood: f.mood, budget, voice: f.sig.voice, think: f.sig.think });

      const light = night ? candleLight(flame.disp, flame.low, hours.candle) : sunLight(hours.sun, hours.altitude, hours.golden);
      // A disturbed flame is briefly dimmer on one swing and brighter on the other.
      const lit = night ? clamp(1 - 0.3 * flame.low + 0.22 * flame.disp, 0.4, 1.25) : 1;

      // --- under the worm: light on the page, the shadow, the page's ink ---
      const u = host.under;
      u.save();
      if (night) {
        u.globalCompositeOperation = "lighter";
        u.globalAlpha = 0.26 * lit;
        const R = 104 - 22 * flame.low;
        u.drawImage(pool, 14 - R + flame.disp * 3, 96 - R * 0.78, R * 2, R * 1.56);
        u.globalCompositeOperation = "source-over";
        u.globalAlpha = 1;
      } else if (light.warm > 0.02) {
        // The golden hour: low sun lies on the page beside the worm.
        u.globalAlpha = 0.16 * light.warm;
        u.drawImage(amber, -86, 70, 190, 84);
        u.globalAlpha = 1;
      }
      drawShadow(u, f.pose, light, pig, night);
      drawRuling(u, pig);
      drawInk(u, pig);
      drawBorder(u, pig, night, light.from / 2, (night ? flame.disp * 0.9 : 0) + (flash > 0 ? 1.3 * Math.sin(Math.PI * (1 - flash)) : 0));
      u.restore();

      // --- over the worm: its gold ---
      const o = host.over;
      o.save();
      drawGold(o, f, light, night, lit);
      o.restore();
    },
    event(e, strength) {
      if (e === "pet") {
        flame.kick(0.9);
        flash = 1;
      } else if (e === "pop") {
        flame.kick(0.6 * clamp(strength, 0, 1.5));
        flash = Math.max(flash, 0.7);
      } else if (e === "nod") flame.kick(0.25 * clamp(strength, 0, 1.5));
      else if (e === "glint") flash = 1;
      else if (e === "clause") scribe.clause();
      else if (e === "topic") scribe.topic();
    },
    settled: () => !scribe.moving() && !flame.moving() && flash <= 0,
    dispose() {},
  };
  return fx;
};

export default marginaliaFx;
