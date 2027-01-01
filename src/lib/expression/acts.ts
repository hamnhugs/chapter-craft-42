import type { Act, Frame } from "./score";

/**
 * How each act moves. One letter (or word) at a time, as Web Animations
 * keyframes that only touch transform, opacity and, briefly, filter, so the
 * browser can run them off the main thread and no line of text ever moves
 * because a word in it did.
 *
 * Every act ENDS at the plain word. What is left afterwards is the word's
 * colour, weight and face; a reader who looks away misses a gesture, never a
 * meaning (static styling carried as much as animated in arXiv 2202.10631).
 */
export interface Part { frames: Keyframe[]; ms: number; delay: number; easing: string }
export interface Plan { part: (i: number) => Part; ms: number; /** When, and how hard, it hits the bubble. */ hit: { at: number; force: number } | null }

const T = (x = 0, y = 0, r = 0, sx = 1, sy = sx, skew = 0) => `translate(${x}em, ${y}em) rotate(${r}deg) skewX(${skew}deg) scale(${sx}, ${sy})`;
const REST = { transform: T(), opacity: 1 };
const OUT = "cubic-bezier(.16,1,.3,1)", BACK = "cubic-bezier(.34,1.56,.64,1)", IN = "cubic-bezier(.6,0,.9,.4)", SOFT = "cubic-bezier(.45,0,.55,1)";
const rnd = (i: number, k: number) => { const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return s - Math.floor(s); };
const mid = (i: number, n: number) => i - (n - 1) / 2;

/** `n` parts; `e` energy 0..1 makes everything bigger and quicker. */
export function planAct(act: Act, n: number, e: number, msIn: number | null): Plan {
  const big = 0.7 + e * 0.6, quick = 1.25 - e * 0.45;
  const gap = (ms: number, most = 620) => Math.min(ms, most / Math.max(1, n));
  const make = (ms: number, step: number, part: (i: number) => Keyframe[], easing = "linear", hit: Plan["hit"] = null): Plan => {
    const k = msIn ? Math.min(2.5, Math.max(0.4, msIn / (ms + step * n))) : quick;
    return { ms: (ms + step * n) * k, hit: hit && { at: hit.at * k, force: hit.force * big }, part: (i) => ({ frames: part(i), ms: ms * k, delay: step * i * k, easing }) };
  };
  switch (act) {
    case "slam": return make(460, 0, (i) => [
      { transform: T(mid(i, n) * 0.5, -0.5, -4, 2.6 * big), opacity: 0, easing: IN }, { transform: T(0, 0, 0, 0.92, 0.84), opacity: 1, offset: 0.48, easing: OUT },
      { transform: T(0, -0.03, 0.6, 1.07), offset: 0.68 }, REST], "linear", { at: 215, force: 15 });
    case "stamp": return make(400, gap(110), (i) => [{ transform: T(0, -0.2, i % 2 ? 9 : -9, 2.1), opacity: 0, easing: IN }, { transform: T(0, 0, i % 2 ? 2 : -2, 0.9), opacity: 1, offset: 0.5 }, REST], "linear", { at: 200, force: 8 });
    case "pop": return make(440, gap(26), () => [{ transform: T(0, 0, 0, 0.3), opacity: 0.2 }, { transform: T(0, -0.1, 0, 1.28 * big), opacity: 1, offset: 0.5 }, { transform: T(0, 0, 0, 0.95), offset: 0.76 }, REST], OUT, { at: 200, force: 7 });
    case "swell": return make(1100, 0, (i) => [REST, { transform: T(mid(i, n) * 0.07 * big, -0.03, 0, 1 + 0.26 * big), offset: 0.55 }, REST], SOFT, { at: 560, force: 5 });
    case "shrink": return make(900, 0, (i) => [REST, { transform: T(-mid(i, n) * 0.16, 0.08, 0, 0.66), opacity: 0.7, offset: 0.5 }, REST], SOFT);
    case "shake": return make(560, 0, (i) => Array.from({ length: 9 }, (_, k) => (k === 0 || k === 8 ? REST : { transform: T((k % 2 ? 1 : -1) * 0.13 * big * (1 - k / 9), (rnd(i, k) - 0.5) * 0.12 * big, (rnd(i, k + 20) - 0.5) * 9) })), "linear", { at: 60, force: 6 });
    case "tremble": return make(1000, 0, (i) => Array.from({ length: 21 }, (_, k) => (k === 0 || k === 20 ? REST : { transform: T((rnd(i, k) - 0.5) * 0.08 * big, (rnd(i, k + 50) - 0.5) * 0.08 * big, (rnd(i, k + 90) - 0.5) * 4) })), "linear");
    case "wave": return make(760, gap(58, 900), () => [REST, { transform: T(0, -0.32 * big, 0), offset: 0.32 }, { transform: T(0, 0.12 * big, 0), offset: 0.68 }, REST], SOFT);
    case "bounce": return make(820, gap(46), () => [{ transform: T(0, 0, 0, 1), easing: OUT }, { transform: T(0, -0.62 * big, 0, 0.94, 1.1), offset: 0.24, easing: IN }, { transform: T(0, 0.04, 0, 1.18, 0.76), offset: 0.46, easing: OUT }, { transform: T(0, -0.2 * big), offset: 0.64, easing: IN }, { transform: T(0, 0.02, 0, 1.08, 0.9), offset: 0.82 }, REST], "linear", { at: 380, force: 7 });
    case "drop": return make(720, gap(42), (i) => [{ transform: T(0, -1.9 * big, (rnd(i, 1) - 0.5) * 60), opacity: 0, easing: IN }, { transform: T(0, 0.05, 0, 1.15, 0.76), opacity: 1, offset: 0.44, easing: OUT }, { transform: T(0, -0.24, (rnd(i, 2) - 0.5) * 10), offset: 0.66, easing: IN }, { transform: T(0, 0, 0, 1.05, 0.93), offset: 0.85 }, REST], "linear", { at: 320, force: 9 });
    case "rise": return make(780, gap(34), () => [{ transform: T(0, 0.9 * big), opacity: 0 }, REST], OUT);
    case "float": return make(1700, gap(70, 700), (i) => [REST, { transform: T((rnd(i, 1) - 0.5) * 0.14, -0.34 * big, (rnd(i, 2) - 0.5) * 14), offset: 0.45 }, { transform: T((rnd(i, 3) - 0.5) * 0.1, -0.16 * big, (rnd(i, 4) - 0.5) * 8), offset: 0.72 }, REST], SOFT);
    case "melt": return make(1500, gap(60, 500), (i) => [REST, { transform: T(0, 0.34 + rnd(i, 1) * 0.3, 0, 0.9, 1.5 + rnd(i, 2) * 0.8), opacity: 0.85, offset: 0.55 }, { transform: T(0, 0.28, 0, 1.06, 0.72), offset: 0.78 }, REST], SOFT, { at: 800, force: 4 });
    case "stretch": return make(1150, 0, (i) => [REST, { transform: T(mid(i, n) * 0.24 * big, 0, 0, 1.34, 0.9), offset: 0.5 }, { transform: T(-mid(i, n) * 0.03, 0, 0, 0.94, 1.06), offset: 0.78 }, REST], SOFT, { at: 560, force: 5 });
    case "squash": return make(620, 0, (i) => [REST, { transform: T(mid(i, n) * 0.1, 0.3, 0, 1.3, 0.34), offset: 0.3, easing: OUT }, { transform: T(0, -0.16, 0, 0.9, 1.26), offset: 0.6 }, REST], SOFT, { at: 190, force: 9 });
    case "spin": return make(780, gap(44), () => [{ transform: T(0, 0, -360, 0.5), opacity: 0.25 }, { transform: T(0, 0, 14, 1.1), opacity: 1, offset: 0.78 }, REST], OUT);
    case "tilt": return make(700, 0, () => [REST, { transform: T(0.04, -0.06, -8 * big), offset: 0.35 }, { transform: T(0, 0, 4), offset: 0.7 }, REST], SOFT);
    case "scatter": return make(1150, 0, (i) => [REST, { transform: T((rnd(i, 1) - 0.5) * 3.4 * big, (rnd(i, 2) - 0.6) * 2.2 * big, (rnd(i, 3) - 0.5) * 300), opacity: 0.8, offset: 0.34, easing: SOFT }, { transform: T((rnd(i, 1) - 0.5) * 3.6 * big, (rnd(i, 2) - 0.5) * 2.3 * big, (rnd(i, 3) - 0.5) * 330), opacity: 0.8, offset: 0.46, easing: BACK }, REST], OUT, { at: 130, force: 14 });
    case "glitch": return make(640, 0, (i) => Array.from({ length: 9 }, (_, k) => (k === 0 || k === 8 ? REST : { transform: T((rnd(i >> 1, k) - 0.5) * 0.5 * big, rnd(i, k) > 0.7 ? 0.16 : 0, 0, 1 + (rnd(i, k + 9) - 0.5) * 0.3, 1, (rnd(k, 3) - 0.5) * 50), opacity: rnd(i, k + 30) > 0.75 ? 0.45 : 1 })), "steps(1)", { at: 80, force: 5 });
    // Two dips, half a second apart: a tired neon tube, well under the three
    // flashes a second that WCAG 2.3.1 allows.
    case "flicker": return make(1300, 0, () => [{ opacity: 1 }, { opacity: 0.3, offset: 0.1 }, { opacity: 1, offset: 0.18 }, { opacity: 1, offset: 0.55 }, { opacity: 0.35, offset: 0.62 }, { opacity: 1, offset: 0.74 }, { opacity: 1 }], "linear");
    case "type": return make(60, Math.min(70, 1100 / Math.max(1, n)), () => [{ opacity: 0 }, { opacity: 1 }], "steps(1)");
    case "whisper": return make(1100, gap(20), () => [{ transform: T(0, 0.04, 0, 0.9), opacity: 0.25, filter: "blur(1.5px)" }, { ...REST, filter: "blur(0px)" }], OUT);
    case "heartbeat": return make(1250, 0, () => [REST, { transform: T(0, 0, 0, 1 + 0.17 * big), offset: 0.14 }, { transform: T(0, 0, 0, 0.98), offset: 0.26 }, { transform: T(0, 0, 0, 1 + 0.12 * big), offset: 0.38 }, { ...REST, offset: 0.56 }, { transform: T(0, 0, 0, 1 + 0.1 * big), offset: 0.72 }, REST], SOFT, { at: 175, force: 5 });
    case "run": return make(760, gap(18), (i) => [{ transform: T(-3.2 * big, 0, 0, 1.1, 1, -28), opacity: 0 }, { transform: T(0.3, 0, 0, 0.94, 1, 16), opacity: 1, offset: 0.62 }, { transform: T(-0.06, 0, (rnd(i, 1) - 0.5) * 3, 1, 1, -5), offset: 0.82 }, REST], OUT, { at: 420, force: 6 });
    case "sneak": return make(1500, gap(70, 800), (i) => [{ transform: T(0, 0.62, 0, 1, 0.3), opacity: 0 }, { transform: T(0, 0.24, 0, 1, 0.7), opacity: 0.8, offset: 0.4 }, { transform: T(0, 0.28, 0, 1, 0.64), opacity: 0.8, offset: 0.6 + rnd(i, 2) * 0.08 }, REST], SOFT);
    case "swing": return make(1250, 0, () => [REST, { transform: T(0, 0, 11 * big), offset: 0.2 }, { transform: T(0, 0, -8 * big), offset: 0.44 }, { transform: T(0, 0, 5), offset: 0.66 }, { transform: T(0, 0, -2), offset: 0.85 }, REST], SOFT);
    case "burn": return make(1150, gap(34), (i) => [REST, { transform: T((rnd(i, 1) - 0.5) * 0.12, -0.15 * big, (rnd(i, 2) - 0.5) * 9, 1.05, 1.24), offset: 0.3 }, { transform: T((rnd(i, 3) - 0.5) * 0.12, -0.04, (rnd(i, 4) - 0.5) * 7, 0.98, 1.06), offset: 0.55 }, { transform: T(0, -0.11 * big, 0, 1.03, 1.16), offset: 0.75 }, REST], SOFT);
    case "freeze": return make(900, 0, (i) => [REST, { transform: T(0, 0, (rnd(i, 1) - 0.5) * 12, 1.06, 0.94), offset: 0.1, easing: "steps(1)" }, { transform: T(0, 0, (rnd(i, 1) - 0.5) * 12, 1.06, 0.94), offset: 0.8, easing: OUT }, REST], OUT);
    case "fade": return make(1300, gap(30), () => [{ opacity: 1 }, { opacity: 0.3, offset: 0.5 }, { opacity: 1 }], SOFT);
    case "shine": return make(700, gap(40), () => [REST, { transform: T(0, -0.1, 0, 1.12), offset: 0.4 }, REST], SOFT);
  }
}

/**
 * For a word that has already been read. Entrances begin with the word gone,
 * and a word must not blink out from under the eye: so it winds up first. It
 * leaps to where the entrance starts, in full view, and comes in from there.
 */
export const WIND_UP = 190;
export function fromTheLine(part: Part): Part {
  const first = part.frames[0], o = Number(first.opacity ?? 1);
  if (o >= 0.9) return part;
  const ms = part.ms + WIND_UP, at = (t: number) => (WIND_UP + t * part.ms) / ms, last = part.frames.length - 1;
  const own = part.frames.map((f, i) => ({ ...f, offset: at(typeof f.offset === "number" ? f.offset : last ? i / last : 1), ...(typeof f.opacity === "number" ? { opacity: Math.max(0.55, f.opacity) } : null) }));
  return { ...part, ms, frames: [{ ...REST, ...(first.filter ? { filter: "blur(0px)" } : null), offset: 0, easing: OUT }, ...own] };
}

/** A movement the Letterer made up. */
export function planMove(frames: Frame[], n: number, ms: number | null): Plan {
  const dur = ms ?? 900, step = Math.min(45, 500 / Math.max(1, n));
  const kf: Keyframe[] = frames.map((f) => ({
    offset: f.t, opacity: Math.max(f.t > 0.85 ? 0.6 : 0, f.o), easing: SOFT,
    transform: T(f.x, f.y, f.r, f.sx, f.sy, f.skew), ...(frames.some((g) => g.blur) ? { filter: `blur(${f.blur}px)` } : null),
  }));
  return { ms: dur + step * n, hit: null, part: (i) => ({ frames: kf, ms: dur, delay: step * i, easing: "linear" }) };
}
