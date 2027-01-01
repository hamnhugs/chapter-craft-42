import { alignRing, densify, ellipsePoints, outlineOfPiece, parsePath, PLACES, PROPS, rectPoints, resample, WEARS, type Pt, type SubPath } from "./flickPath";

/**
 * A FLICK is a film a few seconds long that did not exist until Bookworm
 * needed it. Weebo, in Flubber, cut to clips from old films; she could only
 * pick from what had been shot. Here a model writes the clip itself, for the
 * sentence on screen, as a small piece of JSON: shots, a cast, and keys.
 *
 * It is numbers and short strings all the way down. Nothing in it can name a
 * web address, hold markup or run: this file turns whatever a model wrote into
 * a clean `Flick` or null, and flickPaint.ts draws that onto a canvas.
 *
 * The stage is 160 × 100, y down, whatever size it is shown at.
 */
export const STAGE_W = 160;
export const STAGE_H = 100;
const MAX_SHOTS = 4, MAX_CAST = 40, MAX_KEYS = 14, MAX_MS = 9000, LONGEST = 5400;

export type Ease = "linear" | "in" | "out" | "io" | "back" | "bounce" | "elastic" | "step";
const EASES: Ease[] = ["linear", "in", "out", "io", "back", "bounce", "elastic", "step"];

/** Everything a key may move. x/y/r/s/sx/sy/o place the actor; `draw` traces
 *  its line on, `morph` turns its shape into `to`; the rest act the worm. */
export const CHANNELS = [
  "x", "y", "r", "s", "sx", "sy", "o", "draw", "morph",
  "lean", "curl", "stretch", "tilt", "look", "lookY", "lid", "brow", "mouth", "smile", "wave", "glasses", "glint",
] as const;
export type Channel = (typeof CHANNELS)[number];
const LIMIT: Record<Channel, [number, number]> = {
  x: [-400, 400], y: [-400, 400], r: [-1440, 1440], s: [0, 12], sx: [-6, 6], sy: [-6, 6], o: [0, 1], draw: [0, 1], morph: [0, 1],
  lean: [-1.4, 1.4], curl: [-2.4, 3.6], stretch: [0.6, 1.6], tilt: [-0.9, 0.9], look: [-1, 1], lookY: [-1, 1], lid: [-0.6, 1],
  brow: [-0.7, 0.7], mouth: [0, 1], smile: [-1, 1], wave: [0, 0.6], glasses: [0, 1], glint: [0, 1],
};

export interface Key { t: number; ease: Ease; v: Partial<Record<Channel, number>> }
export type WormMood = "happy" | "laugh" | "awe" | "shock" | "sad" | "cry" | "sly" | "angry" | "think" | "sleep" | "proud" | "love" | "scared" | "dead" | "read" | "smug" | "dance" | "bow" | "dizzy" | "wink";
export const WORM_MOODS: WormMood[] = ["happy", "laugh", "awe", "shock", "sad", "cry", "sly", "angry", "think", "sleep", "proud", "love", "scared", "dead", "read", "smug", "dance", "bow", "dizzy", "wink"];
/** Words models reach for that are one of ours by another name. */
const MOOD_ALIAS: Record<string, WormMood> = { surprised: "shock", surprise: "shock", amazed: "awe", wonder: "awe", excited: "happy", joy: "happy", smile: "happy", crying: "cry", sleeping: "sleep", tired: "sleep", asleep: "sleep", reading: "read", thinking: "think", curious: "think", fear: "scared", afraid: "scared", nervous: "scared", mad: "angry", grumpy: "angry", confused: "dizzy", faint: "dead", calm: "happy", dancing: "dance", winking: "wink", laughing: "laugh" };
const moodOf = (v: unknown): WormMood => { const s = String(v).toLowerCase().trim(); return WORM_MOODS.find((m) => m === s) ?? MOOD_ALIAS[s] ?? "happy"; };

/** How something comes on or goes off, so a model can say "drop" and get a
 *  fall, a squash and a settle that are timed right. */
export const ENTRANCES = ["pop", "drop", "left", "right", "up", "fade", "draw"] as const;
export type Entrance = (typeof ENTRANCES)[number];
export interface Cue { how: Entrance; t: number }
/** What is said (or thought) in a balloon, and from when. */
export interface Balloon { text: string; t: number; thought: boolean }
export interface Part { outline: SubPath[]; fill: string | null; ink: number }

interface ActorBase { keys: Key[]; at: Pt; pivot: Pt; fill: string | null; stroke: string | null; ink: number; size: number; idle: { amp: number; hz: number; how: "bob" | "sway" | "spin" | "pulse" | "shake" } | null; enter: Cue | null; exit: Cue | null; /** Part of the place behind, drawn fainter. */ far: boolean }
export type Actor =
  | (ActorBase & { kind: "shape"; outline: SubPath[]; to: SubPath[] | null })
  | (ActorBase & { kind: "text"; text: string })
  | (ActorBase & { kind: "worm"; mood: WormMood; /** Changes of heart during the shot. */ then: { t: number; mood: WormMood }[]; wears: string[]; holds: string | null; balloon: Balloon | null; flip: boolean })
  | (ActorBase & { kind: "prop"; prop: string; parts: Part[]; label: { text: string; x: number; y: number; w: number; h: number; ink: string } | null })
  | (ActorBase & { kind: "fx"; fx: FxKind; count: number });

export type FxKind = "confetti" | "sparks" | "hearts" | "rain" | "snow" | "dust" | "stars" | "smoke" | "speed" | "burst" | "embers" | "bubbles" | "rays" | "glow" | "spot" | "pow" | "pages" | "letters" | "notes" | "leaves" | "zzz" | "sweat";
export const FX_KINDS: FxKind[] = ["confetti", "sparks", "hearts", "rain", "snow", "dust", "stars", "smoke", "speed", "burst", "embers", "bubbles", "rays", "glow", "spot", "pow", "pages", "letters", "notes", "leaves", "zzz", "sweat"];

export interface Shot {
  ms: number;
  bg: string;
  ground: { y: number; fill: string } | null;
  cam: Key[];
  cast: Actor[];
  /** A silent-film title card in place of a picture. */
  card: string | null;
  /** How this shot takes over from the one before. */
  cut: "cut" | "iris" | "page" | "fade";
  /** Under 1: step back this far, so that a worm on top of something keeps its head. */
  fit: number;
}
export interface Flick { title: string; shots: Shot[]; ms: number; seed: number }

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, dflt: number): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const str = (v: unknown, max: number): string => (typeof v === "string" || typeof v === "number" ? Array.from(String(v)).slice(0, max).join("").replace(/\s+/g, " ").trim() : "");
const pick = <T extends string>(v: unknown, of: readonly T[], dflt: T): T => (of.includes(v as T) ? (v as T) : dflt);

/** Theme colours by role, or a plain hex. Anything else is refused: a colour
 *  is the one string that reaches the canvas as a style. */
export const ROLES = ["ink", "paper", "accent", "second", "warm", "cool", "glow", "shade", "gold", "blood", "leaf", "sky", "night", "bone", "rose"] as const;
export function colour(v: unknown, dflt: string | null): string | null {
  if (v === null || v === "none" || v === "transparent") return null;
  if (typeof v !== "string") return dflt;
  const s = v.trim().toLowerCase();
  if ((ROLES as readonly string[]).includes(s)) return s;
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(s)) return s;
  return dflt;
}

/** Keys come as [t, {…}] or {t, …}, t in 0..1 of the shot. Out of order, past
 *  the end, percent instead of fraction: all seen from real models. */
function parseKeys(raw: unknown): Key[] {
  if (isObj(raw)) raw = Object.entries(raw).map(([t, v]) => [t, v]); // {"0":{…},"0.5":{…}}
  if (!Array.isArray(raw)) return [];
  const out: Key[] = [];
  for (const k of raw.slice(0, MAX_KEYS)) {
    const [t, body] = Array.isArray(k) ? [k[0], k[1]] : isObj(k) ? [k.t, k] : [NaN, null];
    if (!isObj(body)) continue;
    let time = num(t, 0, 100, 0);
    if (time > 1) time = time / 100;
    const v: Key["v"] = {};
    for (const c of CHANNELS) if (c in body) { const n = num(body[c], LIMIT[c][0], LIMIT[c][1], NaN); if (Number.isFinite(n)) v[c] = n; }
    out.push({ t: time, ease: pick(body.e ?? body.ease, EASES, "io"), v });
  }
  return out.sort((a, b) => a.t - b.t);
}

const clampPts = (s: SubPath): SubPath => ({ closed: s.closed, pts: s.pts.map((p) => ({ x: Math.min(600, Math.max(-400, p.x)), y: Math.min(600, Math.max(-400, p.y)) })) });

function centre(subs: SubPath[]): Pt {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of subs) for (const p of s.pts) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
  return Number.isFinite(x0) ? { x: (x0 + x1) / 2, y: (y0 + y1) / 2 } : { x: 0, y: 0 };
}

const first = <T,>(v: unknown, of: (s: string) => T | null): { v: T; t: number } | null => {
  // "drop" · ["drop", 0.4] · {"how":"drop","t":0.4}
  const [w, t] = Array.isArray(v) ? (typeof v[0] === "number" ? [v[1], v[0]] : [v[0], v[1]]) : isObj(v) ? [v.how ?? v.text ?? v.say ?? v.mood, v.t ?? v.at] : [v, 0];
  const got = typeof w === "string" || typeof w === "number" ? of(String(w)) : null;
  return got === null ? null : { v: got, t: when(t) };
};
const when = (v: unknown): number => { const t = num(v, 0, 100, 0); return t > 1 ? t / 100 : t; };
const entrance = (s: string): Entrance | null => ENTRANCES.find((e) => e === s) ?? (({ fall: "drop", bounce: "drop", grow: "pop", slide: "left", rise: "up", in: "fade" }) as Record<string, Entrance>)[s] ?? null;

/** A named thing from the property room, at the size it will be drawn. */
function propParts(name: string, size: number, fill: string | null): Part[] {
  const p = PROPS[name], k = size / 100;
  return p.parts.map(([d, f, ink]) => ({ outline: outlineOfPiece(d, k), fill: f === "*" ? fill ?? p.dflt : f, ink: (ink ?? 1.5) * Math.min(1.15, Math.max(0.45, size / 46)) }));
}

/** Bookworm has no hands, and a borrowed one is a horror. */
const HANDS = /[\u{1F44A}-\u{1F450}\u{1F446}-\u{1F449}\u{1F4AA}\u{1F590}\u{1F595}\u{1F596}\u{1F64C}\u{1F64F}\u{1F90C}\u{1F90F}\u{1F918}-\u{1F91F}\u{1F932}\u261D\u270A-\u270D]/u;

/** Where the property room has the same thing as an emoji, ours goes on: one
 *  glossy little picture among inked ones looks like a hole in the film. */
const DRAWN: Record<string, string> = {
  "👻": "ghost", "🐋": "whale", "🐳": "whale", "📖": "openbook", "📕": "book", "📗": "book", "📘": "book", "📙": "book", "📚": "stack", "🕯": "candle", "🚪": "door", "🛏": "bed", "🪞": "mirror", "🪟": "window",
  "🌍": "earth", "🌎": "earth", "🌏": "earth", "🌙": "moon", "🌕": "fullmoon", "☀": "sun", "🌞": "sun", "🪐": "planet", "⭐": "star", "❤": "heart", "👑": "crown", "🏆": "trophy", "🚀": "rocket", "🐟": "fish", "🐠": "fish",
  "🐦": "bird", "🐈": "cat", "🐱": "cat", "🔑": "key", "🗝": "key", "🎈": "balloon", "💡": "bulb", "🏠": "house", "🏰": "castle", "🪦": "grave", "🌳": "tree", "🌲": "pine", "🌵": "cactus", "☁": "cloud", "🪙": "coin", "🔭": "telescope",
  "🔍": "magnifier", "🔎": "magnifier", "🪶": "quill", "☂": "umbrella", "☔": "umbrella", "⏰": "clock", "🕰": "clock", "☕": "cup", "✉": "letter", "💌": "letter", "🥚": "egg", "📦": "box", "🪜": "ladder", "⛵": "ship", "🪨": "boulder", "⛰": "mountain", "🏔": "mountain", "📄": "page",
};

const BLANK = { keys: [] as Key[], pivot: { x: 0, y: 0 }, stroke: null, ink: 1.5, idle: null, enter: null, exit: null };
function placeActors(name: string): Actor[] {
  const p = PLACES[name], out: Actor[] = [];
  const air = p.air && FX_KINDS.includes(p.air.fx as FxKind) ? p.air : null;
  const sky: Actor | null = air ? { ...BLANK, kind: "fx", fx: air.fx as FxKind, count: air.n, at: { x: air.at?.[0] ?? 80, y: air.at?.[1] ?? 50 }, fill: air.fill ?? null, size: 24, far: false } : null;
  if (sky && air?.fx !== "spot") out.push(sky);
  for (const [prop, x, y, h, fill] of p.far) out.push({ ...BLANK, kind: "prop", prop, parts: propParts(prop, Math.abs(h), fill ?? null), label: null, at: { x, y }, fill: null, size: h, far: true });
  if (sky && air?.fx === "spot") out.push(sky);
  return out;
}

function parseActor(raw: unknown): Actor | null {
  if (!isObj(raw)) return null;
  const keys = parseKeys(raw.keys ?? raw.k);
  const at = Array.isArray(raw.at) ? { x: num(raw.at[0], -200, 360, 80), y: num(raw.at[1], -200, 300, 50) } : null;
  const idleRaw = isObj(raw.idle) ? raw.idle : typeof raw.idle === "string" ? { how: raw.idle } : null;
  const idle = idleRaw ? {
    how: pick(idleRaw.how, ["bob", "sway", "spin", "pulse", "shake"] as const, "bob"),
    amp: num(idleRaw.amp, 0, 40, 3), hz: num(idleRaw.hz, 0.05, 2.5, 0.8),
  } : null;
  const cue = (v: unknown): Cue | null => { const c = first(v, entrance); return c && { how: c.v, t: c.t }; };
  const base = {
    keys, idle,
    fill: colour(raw.fill, null), stroke: colour(raw.stroke, null),
    ink: num(raw.ink, 0, 12, 1.6), size: num(raw.size, 2, 140, 24),
    at: at ?? { x: 0, y: 0 }, pivot: { x: 0, y: 0 }, far: false,
    enter: cue(raw.enter), exit: cue(raw.exit),
  };

  if (raw.worm !== undefined) {
    const turns = (Array.isArray(raw.then) && Array.isArray(raw.then[0]) ? raw.then : raw.then === undefined ? [] : [raw.then]).slice(0, 4) as unknown[];
    const says = first(raw.says, (s) => str(s, 30) || null), thinks = first(raw.thinks, (s) => str(s, 30) || null);
    const b = says ?? thinks;
    return {
      ...base, kind: "worm", mood: moodOf(raw.worm), at: at ?? { x: 80, y: 84 }, size: num(raw.size, 12, 190, 76),
      then: turns.map((v) => first(v, moodOf)).filter((v): v is { v: WormMood; t: number } => !!v).map(({ v, t }) => ({ mood: v, t })).sort((x, y) => x.t - y.t),
      wears: (Array.isArray(raw.wears) ? raw.wears : [raw.wears]).filter((w): w is string => typeof w === "string" && w in WEARS).slice(0, 2),
      holds: HANDS.test(String(raw.holds)) ? null : str(raw.holds, 4) || null, balloon: b && { text: b.v.replace(/\*/g, ""), t: b.t, thought: !says },
      flip: raw.face === "left" || (raw.face !== "right" && (at?.x ?? 80) > 92),
    };
  }
  const same = raw.prop === undefined && typeof (raw.text ?? raw.emoji) === "string" ? DRAWN[String(raw.text ?? raw.emoji).replace(/\uFE0F/g, "").trim()] : undefined;
  if (same) return parseActor({ ...raw, text: undefined, emoji: undefined, fill: undefined, prop: same, at: [at?.x ?? 80, (at?.y ?? 50) + num(raw.size, 8, 140, 24) * 0.5] });
  const named = typeof raw.prop === "string" ? raw.prop.toLowerCase().replace(/[^a-z]/g, "") : null;
  if (named) {
    if (named in PROPS) {
      const size = num(raw.size, 4, 260, 40), p = PROPS[named], k = size / 100, label = str(raw.label, 22);
      return { ...base, kind: "prop", prop: named, size, parts: propParts(named, size, base.fill), at: at ?? { x: 80, y: 84 }, label: label && p.label ? { text: label, x: p.label[0] * k, y: p.label[1] * k, w: p.label[2] * k, h: p.label[3] * k, ink: p.labelInk ?? "ink" } : null };
    }
    // Not in the room: if it came as a picture character, use that.
    const pic = str(raw.emoji ?? raw.label ?? (/\p{Extended_Pictographic}/u.test(String(raw.prop)) ? raw.prop : ""), 12);
    return pic ? { ...base, kind: "text", text: pic, at: { x: at?.x ?? 80, y: (at?.y ?? 84) - num(raw.size, 4, 140, 30) / 2 }, fill: base.fill ?? "ink" } : null;
  }
  if (raw.fx !== undefined) return FX_KINDS.includes(raw.fx as FxKind) ? { ...base, kind: "fx", fx: raw.fx as FxKind, count: Math.round(num(raw.n, 1, 70, 24)), at: at ?? { x: 80, y: 50 } } : null;
  const text = str(raw.text ?? raw.emoji, 28);
  if (text) return { ...base, kind: "text", text, at: at ?? { x: 80, y: 50 }, fill: base.fill ?? "ink" };

  const outlineOf = (o: Obj): SubPath[] => {
    const list = (v: unknown, n: number): number[] | null => (Array.isArray(v) && v.length >= n && v.slice(0, n).every((x) => Number.isFinite(Number(x))) ? v.map(Number) : null);
    const c = list(o.circle, 3), e = list(o.ellipse, 4), r = list(o.rect, 4), l = list(o.line, 4);
    if (c) return [ellipsePoints(c[0], c[1], Math.abs(c[2]), Math.abs(c[2]))];
    if (e) return [ellipsePoints(e[0], e[1], Math.abs(e[2]), Math.abs(e[3]))];
    if (r) return [rectPoints(r[0], r[1], r[2], r[3], r[4] ?? 0)];
    if (l) { const pts: Pt[] = []; for (let i = 0; i + 1 < Math.min(l.length, 80); i += 2) pts.push({ x: l[i], y: l[i + 1] }); return [densify({ pts, closed: false })]; }
    if (typeof o.path === "string") return parsePath(o.path).slice(0, 12).map((s) => densify(s));
    return [];
  };
  const outline = outlineOf(raw).map(clampPts);
  if (!outline.length) return null;
  const toRaw = typeof raw.to === "string" ? { path: raw.to } : isObj(raw.to) ? raw.to : null;
  let to = toRaw ? outlineOf(toRaw).map(clampPts) : null;
  let from = outline;
  if (to?.length) {
    // Pair the outlines off, and give each pair the same number of points.
    const n = Math.max(outline.length, to.length);
    const a: SubPath[] = [], b: SubPath[] = [];
    for (let i = 0; i < n; i++) {
      const sa = outline[Math.min(i, outline.length - 1)], sb = to[Math.min(i, to.length - 1)];
      const pa = resample(sa, 72), pb = resample(sb, 72);
      a.push({ pts: pa, closed: sa.closed }); b.push({ pts: sa.closed && sb.closed ? alignRing(pa, pb) : pb, closed: sa.closed });
    }
    from = a; to = b;
  } else to = null;
  // Some draw round (0,0) and say where with "at"; some draw in place and say
  // "at" as well. The second kind must not be moved twice.
  const mid = centre(from);
  if (at && Math.hypot(mid.x, mid.y) > 30 && Math.hypot(mid.x - at.x, mid.y - at.y) < 40) base.at = { x: 0, y: 0 };
  const pv = Array.isArray(raw.pivot) ? { x: num(raw.pivot[0], -200, 360, 0), y: num(raw.pivot[1], -200, 300, 0) } : centre(from);
  const bare = base.fill === null && base.stroke === null;
  return { ...base, kind: "shape", outline: from, to, pivot: pv, stroke: bare ? "ink" : base.stroke ?? (raw.stroke === undefined && base.ink > 0 ? "ink" : null) };
}

/** {"worm":"sleep","fx":"zzz"} means both. */
const aura = (r: unknown): unknown[] => (isObj(r) && r.worm !== undefined && r.fx !== undefined && Array.isArray(r.at) ? [{ fx: r.fx, at: [num(r.at[0], 0, 160, 80) + 8, num(r.at[1], 0, 110, 84) - num(r.size, 12, 190, 76) * 0.85], n: 12 }] : []);

/** There is one Bookworm. Asked for twice on the same spot (once to come on,
 *  once to act), it is one worm with everything both had; a small second one
 *  elsewhere is a reflection or a dream, and may stay. */
function onlyOnce(cast: Actor[]): Actor[] {
  const out: Actor[] = [];
  for (const a of cast) {
    const i = a.kind === "worm" ? out.findIndex((b) => b.kind === "worm" && Math.hypot(b.at.x - a.at.x, b.at.y - a.at.y) < 14) : -1, b = out[i];
    if (a.kind === "worm" && b?.kind === "worm") { out.splice(i, 1); out.push({ ...a, mood: b.mood, then: a.mood === b.mood ? a.then : [{ t: a.enter?.t ?? 0.4, mood: a.mood }, ...a.then].sort((x, y) => x.t - y.t), wears: a.wears.length ? a.wears : b.wears, holds: a.holds ?? b.holds, balloon: a.balloon ?? b.balloon, enter: b.enter, keys: a.keys.length ? a.keys : b.keys }); }
    else out.push(a);
  }
  return out;
}

function parseShot(raw: unknown): Shot | null {
  if (!isObj(raw)) return null;
  const card = str(raw.card, 60) || null;
  const castRaw = Array.isArray(raw.cast) ? raw.cast : Array.isArray(raw.shapes) ? raw.shapes : [];
  const own = onlyOnce(castRaw.slice(0, MAX_CAST).flatMap((r) => [r, ...aura(r)]).map(parseActor).filter((a): a is Actor => !!a));
  if (!card && !own.length) return null;
  const at = typeof raw.place === "string" && raw.place in PLACES ? raw.place : null, place = at ? PLACES[at] : null;
  const g = isObj(raw.ground) ? { y: num(raw.ground.y, 10, 100, 84), fill: raw.ground.fill === "ink" ? "shade" : colour(raw.ground.fill, "shade") ?? "shade" } : place?.floor ? { y: place.y, fill: place.floor } : null;
  const tall = Math.min(4, ...own.map((a) => (a.kind === "worm" && !a.keys.some((k) => k.v.y !== undefined) ? a.at.y - a.size * 0.97 : 4)));
  return {
    fit: Math.max(0.66, 84 / (88 - tall)),
    ms: num(raw.ms, 500, 5000, 2000), bg: place?.bg ?? colour(raw.bg, "paper") ?? "paper", ground: g, cam: parseKeys(raw.cam),
    cast: at && own.length ? [...placeActors(at), ...own] : own, card, cut: pick(raw.cut, ["cut", "iris", "page", "fade"] as const, "cut"),
  };
}

export function seedOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function parseFlick(raw: unknown): Flick | null {
  if (!isObj(raw)) return null;
  const shotsRaw = Array.isArray(raw.shots) ? raw.shots : [raw];
  const shots: Shot[] = [];
  let ms = 0;
  for (const s of shotsRaw.slice(0, MAX_SHOTS)) {
    const shot = parseShot(s);
    if (!shot) continue;
    shot.ms = Math.min(shot.ms, MAX_MS - ms);
    if (shot.ms < 400) break;
    ms += shot.ms;
    shots.push(shot);
  }
  if (!shots.length) return null;
  // The last picture is the one that is kept: nobody slips out at the end of it.
  for (const a of shots[shots.length - 1].cast) if (a.exit && a.exit.t >= 0.7) a.exit = null;
  // A cutaway in a conversation, not a screening: a slow one is played quicker.
  const quick = Math.min(1, LONGEST / ms);
  if (quick < 1) { ms = 0; for (const s of shots) { s.ms = Math.round(s.ms * quick); ms += s.ms; } }
  const title = str(raw.title, 60) || "A short film";
  return { title, shots, ms, seed: seedOf(title + ms) };
}

const bounceOut = (t: number): number => {
  const n = 7.5625, d = 2.75;
  if (t < 1 / d) return n * t * t;
  if (t < 2 / d) return n * (t -= 1.5 / d) * t + 0.75;
  if (t < 2.5 / d) return n * (t -= 2.25 / d) * t + 0.9375;
  return n * (t -= 2.625 / d) * t + 0.984375;
};
export function ease(e: Ease, t: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  switch (e) {
    case "linear": return t;
    case "in": return t * t * t;
    case "out": return 1 - (1 - t) ** 3;
    case "back": { const c = 2.2; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; }
    case "bounce": return bounceOut(t);
    case "elastic": return 2 ** (-9 * t) * Math.sin(((t * 10 - 0.75) * 2 * Math.PI) / 3) + 1;
    case "step": return 0;
    default: return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  }
}

/** Where a channel is at `t` (0..1). Each channel runs between the keys that
 *  mention it, so a model can key x and r at different moments. */
export function sample(keys: Key[], c: Channel, t: number, rest: number): number {
  let prev: Key | null = null;
  for (const k of keys) {
    const v = k.v[c];
    if (v === undefined) continue;
    if (k.t > t) {
      if (!prev) return v;
      const a = prev.v[c] as number;
      return a + (v - a) * ease(k.ease, (t - prev.t) / (k.t - prev.t || 1));
    }
    prev = k;
  }
  return prev ? (prev.v[c] as number) : rest;
}

/** Which shot is showing `ms` into the film, and how far through it is. */
export function shotAt(f: Flick, ms: number): { shot: Shot; index: number; t: number; into: number } {
  let left = Math.max(0, Math.min(f.ms - 0.01, ms));
  for (let i = 0; i < f.shots.length; i++) {
    const s = f.shots[i];
    if (left < s.ms || i === f.shots.length - 1) return { shot: s, index: i, t: Math.min(1, left / s.ms), into: left };
    left -= s.ms;
  }
  return { shot: f.shots[0], index: 0, t: 0, into: 0 };
}
