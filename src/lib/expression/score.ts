import { clipById } from "./clips";
import { colour } from "./flick";

/**
 * THE SCORE: what the expression AIs write, and the only thing they can write.
 *
 *   Direction  (the Director)  how the bubble's body feels, what sticker lands
 *                              on it, and whether a film is worth cutting to
 *   Lettering  (the Letterer)  which words act, and how
 *   Flick      (the Animator)  the film itself (flick.ts)
 *
 * A score never holds the reply's text. Words are named by QUOTING them, and a
 * quote that is not in the reply does nothing, so no expression model can add
 * to, change or hide what Bookworm said.
 */

// ---- the body ---------------------------------------------------------------
/** Six dials, each 0..1, that bend one membrane. Names are only shortcuts to
 *  settings of these, so a model can ask for a shape nobody has named. */
export interface Body {
  /** Points: 0 smooth, 1 a comic-book scream. */
  spikes: number;
  /** Soft lobes: a thought cloud. */
  puff: number;
  /** A slow travelling wave: unease, music, being under water. */
  wave: number;
  /** The bottom sags and the shoulders fall. */
  droop: number;
  /** A fast tiny tremble: fear, cold, fury held in. */
  shiver: number;
  /** -1 pulls in and back, 1 swells toward you. */
  swell: number;
}
export const STILL: Body = { spikes: 0, puff: 0, wave: 0, droop: 0, shiver: 0, swell: 0 };
export const SHAPES: Record<string, Partial<Body>> = {
  calm: {}, glow: { swell: 0.25 }, burst: { spikes: 0.8, swell: 0.5 }, pop: { spikes: 0.35, swell: 0.6 }, cloud: { puff: 0.8 }, dream: { puff: 0.5, wave: 0.5 },
  wobble: { wave: 0.8 }, droop: { droop: 0.9 }, shiver: { shiver: 0.8, swell: -0.3 }, whisper: { swell: -0.5 }, proud: { swell: 0.9 }, rage: { spikes: 1, shiver: 0.6, swell: 0.5 }, sulk: { droop: 0.6, swell: -0.4 },
};
export type Outline = "solid" | "dashed" | "double" | "none";

export interface Direction {
  /** One or two plain words, for the label and for screen readers. */
  feel: string;
  body: Body;
  tint: string | null;
  outline: Outline;
  /** 0..1: how big and quick everything is. */
  energy: number;
  /** One emoji that lands on the corner, like a sticker. */
  sticker: string | null;
  /** What Bookworm is thinking but not saying: a tiny aside, shown by the worm. */
  aside: string | null;
  /** An old silent-film moment to cut to, by id (clips.ts): instant, where a
   *  drawn film takes a few seconds. Never both. */
  clip: string | null;
  /** One line to the Animator, or null for no film. */
  film: string | null;
  /** The words the film belongs to. */
  cue: string | null;
}

// ---- the words ----------------------------------------------------------------
export const ACTS = [
  "slam", "pop", "swell", "shrink", "shake", "tremble", "wave", "bounce", "drop", "rise", "float", "melt", "stretch", "squash", "spin", "tilt", "scatter",
  "glitch", "flicker", "type", "stamp", "whisper", "heartbeat", "run", "sneak", "swing", "shine", "burn", "freeze", "fade",
] as const;
export type Act = (typeof ACTS)[number];
export const MARKS = ["underline", "circle", "highlight", "strike", "box", "sparkle", "rays"] as const;
export type Mark = (typeof MARKS)[number];
export const VOICES = ["plain", "hand", "shout", "elegant", "machine", "comic", "spooky", "pixel", "gothic", "west", "kid", "future", "chisel"] as const;
export type Voice = (typeof VOICES)[number];

/** One step of a movement a model made up. em for places, so it fits any size. */
export interface Frame { t: number; x: number; y: number; r: number; sx: number; sy: number; skew: number; o: number; blur: number }
export interface WordAct {
  say: string;
  /** Which time these words appear in the reply, from 1. */
  nth: number;
  act: Act | null;
  /** An invented movement, used instead of `act`. */
  move: Frame[] | null;
  by: "letter" | "word" | "all";
  ms: number | null;
  color: string | null;
  color2: string | null;
  voice: Voice;
  size: number;
  weight: number | null;
  italic: boolean;
  space: number;
  mark: Mark | null;
  /** Hold this long before the words land: the beat before a punch line. */
  beat: number;
}
export interface Lettering { words: WordAct[] }

// ---- reading what came back -----------------------------------------------------
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, d: number): number => { const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN; return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const text = (v: unknown, max: number): string | null => {
  if (typeof v !== "string") return null;
  const s = v.replace(/\s+/g, " ").trim();
  return s && !/^(none|null|n\/a|no)$/i.test(s) ? Array.from(s).slice(0, max).join("") : null;
};

/** The first whole JSON object in what a model said. Models fence it, preface
 *  it, and run out of room half way; the last is repaired by closing what is
 *  still open, which keeps the finished part of a film instead of losing it. */
export function readJson(raw: string): unknown {
  const s = String(raw || "");
  const from = s.indexOf("{");
  if (from < 0) return null;
  const stack: string[] = [];
  let inStr = false, esc = false, lastSafe = -1, safeStack: string[] = [];
  for (let i = from; i < s.length; i++) {
    const c = s[i];
    if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === "{" || c === "[") stack.push(c === "{" ? "}" : "]");
    else if (c === "}" || c === "]") {
      if (stack.pop() !== c) return null;
      if (!stack.length) return tryParse(s.slice(from, i + 1));
      lastSafe = i + 1; safeStack = [...stack];
    }
  }
  // Ended inside a string or a stray quote: keep what was whole. When nothing
  // nested was, cut back comma by comma to the last complete pair.
  if (lastSafe > 0) return tryParse(s.slice(from, lastSafe) + safeStack.reverse().join(""));
  for (let end = s.lastIndexOf(","), n = 0; end > from && n < 12; end = s.lastIndexOf(",", end - 1), n++) { const got = tryParse(`${s.slice(from, end)}}`); if (got) return got; }
  return null;
}
function tryParse(s: string): unknown {
  try { return JSON.parse(s); } catch { /* next */ }
  try { return JSON.parse(s.replace(/,\s*([}\]])/g, "$1").replace(/([{,]\s*)([A-Za-z_]\w*)\s*:/g, '$1"$2":')); } catch { return null; }
}

/** One emoji, whole (flags, families and skin tones are several characters). */
export function oneEmoji(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (!s) return null;
  let first = Array.from(s)[0];
  try {
    const S = (Intl as unknown as { Segmenter?: new (l?: string, o?: object) => { segment(s: string): Iterable<{ segment: string }> } }).Segmenter;
    if (S) for (const g of new S(undefined, { granularity: "grapheme" }).segment(s)) { first = g.segment; break; }
  } catch { /* first code point will do */ }
  return /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(first) ? first : null;
}

export function parseBody(raw: unknown): Body {
  const b: Body = { ...STILL };
  const named = typeof raw === "string" ? raw : isObj(raw) && typeof raw.like === "string" ? raw.like : null;
  if (named && SHAPES[named]) Object.assign(b, SHAPES[named]);
  if (isObj(raw)) for (const k of Object.keys(STILL) as (keyof Body)[]) if (k in raw) b[k] = num(raw[k], k === "swell" ? -1 : 0, 1, b[k]);
  return b;
}

export function parseDirection(raw: unknown): Direction | null {
  if (!isObj(raw)) return null;
  const clip = clipById(raw.clip)?.id ?? null;
  return {
    feel: text(raw.feel, 28) ?? "calm",
    body: parseBody(raw.body ?? raw.shape),
    tint: colour(raw.tint, null),
    outline: (["solid", "dashed", "double", "none"] as const).find((o) => o === raw.outline) ?? "solid",
    energy: num(raw.energy, 0, 1, 0.4),
    sticker: oneEmoji(raw.sticker),
    aside: text(raw.aside, 70),
    clip, film: clip ? null : text(raw.film, 320),
    cue: text(raw.cue, 90),
  };
}

const FRAME0: Frame = { t: 0, x: 0, y: 0, r: 0, sx: 1, sy: 1, skew: 0, o: 1, blur: 0 };
function parseMove(raw: unknown): Frame[] | null {
  if (!Array.isArray(raw) || raw.length < 2) return null;
  const out: Frame[] = [];
  for (const f of raw.slice(0, 9)) {
    const [t, b] = Array.isArray(f) ? [f[0], f[1]] : isObj(f) ? [f.t, f] : [NaN, null];
    if (!isObj(b)) continue;
    const s = num(b.s, 0, 5, 1);
    out.push({
      t: num(t, 0, 1, out.length / Math.max(1, raw.length - 1)), x: num(b.x, -6, 6, 0), y: num(b.y, -5, 5, 0), r: num(b.r, -720, 720, 0),
      sx: num(b.sx, -4, 5, s), sy: num(b.sy, -4, 5, s), skew: num(b.skew, -60, 60, 0), o: num(b.o, 0, 1, 1), blur: num(b.blur, 0, 12, 0),
    });
  }
  if (out.length < 2) return null;
  out.sort((a, b) => a.t - b.t);
  out[0].t = 0;
  // Whatever it did, a word ends where it is read.
  const last = out[out.length - 1];
  if (last.t < 1) out.push({ ...FRAME0, t: 1 }); else Object.assign(last, FRAME0, { t: 1 });
  return out;
}

export function parseLettering(raw: unknown): Lettering {
  const list = isObj(raw) && Array.isArray(raw.words) ? raw.words : Array.isArray(raw) ? raw : [];
  const words: WordAct[] = [];
  for (const w of list.slice(0, 14)) {
    if (!isObj(w)) continue;
    const say = text(w.say ?? w.words ?? w.text, 90);
    if (!say) continue;
    const act = ACTS.find((a) => a === w.act) ?? null;
    const mark = MARKS.find((m) => m === w.mark) ?? null;
    words.push({
      say, nth: Math.round(num(w.nth, 1, 50, 1)), act, move: parseMove(w.move),
      by: w.by === "word" || w.by === "all" ? w.by : "letter",
      ms: w.ms === undefined ? null : num(w.ms, 120, 3000, 700),
      color: colour(w.color ?? w.colour, null), color2: colour(w.color2, null),
      voice: VOICES.find((v) => v === w.voice) ?? "plain",
      size: num(w.size, 0.78, 1.9, 1), weight: w.weight === undefined ? null : num(w.weight, 200, 900, 700),
      italic: w.italic === true, space: num(w.space, -0.05, 0.3, 0), mark, beat: num(w.beat, 0, 900, 0),
    });
  }
  return { words };
}
