import { poseWorm, REST_PARAMS, type WormParams, type Ink, CX, BASE_Y, VIEW_H } from "@/lib/sprite/wormGeometry";
import { ease, sample, shotAt, STAGE_H, STAGE_W, type Actor, type Balloon, type Cue, type Flick, type FxKind, type Shot, type WormMood } from "./flick";
import { outlineOfPiece, WEARS, type Pt, type SubPath } from "./flickPath";

/**
 * Draws a Flick onto a canvas, one frame at a time.
 *
 * THE HAND. A model's drawings are simple: circles, blobs, a few curves. Shown
 * as clean vectors they look like a broken icon. So every line is drawn the way
 * an animator's pencil test is: redrawn eight times a second, never quite the
 * same twice, thicker in the middle of a stroke than at its ends. The same
 * circle then reads as somebody's drawing of a circle, and the whole film holds
 * together however plain its parts are.
 *
 * THE PRINT. Colour sits a hair off its line, as it did on cheap old presses,
 * and every solid thing carries a darker edge on the side away from the light.
 * Two strokes of arithmetic, and flat shapes turn into objects.
 *
 * THE STAR. The worm is not drawn by the model at all: it is the same body that
 * lives under the chat (wormGeometry), posed by mood and by the model's keys.
 */
export interface Palette { dark: boolean; roles: Record<string, string>; display: string; worm: Record<string, string> }

const BOIL_FPS = 8;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** A repeatable random number 0..1 for (seed, n). */
const rnd = (seed: number, n: number): number => {
  let h = Math.imul(seed ^ (n + 0x9e3779b9), 2654435761);
  h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
};

function lum(hex: string): number {
  const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&") : hex;
  const n = parseInt(h.slice(1), 16);
  return Number.isFinite(n) ? (0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255 : 0.5;
}

const rgbOf = (hex: string): [number, number, number] => { const h = hex.length === 4 ? hex.replace(/[0-9a-f]/gi, "$&$&") : hex; const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
function mix(a: string, b: string, t: number): string {
  if (a[0] !== "#" || b[0] !== "#") return a;
  const x = rgbOf(a), y = rgbOf(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("");
}

/** The colours of one shot. `line` is the pen: dark round anything lit, pale
 *  only where a dark thing (or a bare line) would be lost on a dark ground. */
interface Look { ground: string; dark: boolean; ink: (c: string | null) => string | null; /** As the colour OF a thing: an ink-black pupil stays black at night. */ paint: (c: string | null) => string | null; line: (fill: string | null) => string }
const VIVID: Record<string, number> = { gold: 0.45, rose: 0.5, leaf: 0.5, sky: 0.45, accent: 0.4, second: 0.4, warm: 0.45, cool: 0.45, glow: 0.3, blood: 0.15 };
function lookOf(p: Palette, bg: string): Look {
  // A role at full strength is a colour for a thing. Filling the whole screen
  // with it drowns the worm, so as a backdrop it is thinned with paper.
  const ground = bg[0] === "#" ? bg : mix(p.roles[bg] ?? p.roles.paper, p.roles.paper, VIVID[bg] ?? 0);
  const dark = lum(ground) < 0.42;
  const ink = (c: string | null) => {
    if (!c) return null;
    if (c === "ink") return dark ? p.roles.bone : p.roles.ink;
    if (c === "glass") return "rgba(214,238,246,.3)";
    return c[0] === "#" ? c : p.roles[c] ?? p.roles.accent;
  };
  return { ground, dark, ink, paint: (c) => (c === "ink" ? p.roles.ink : ink(c)), line: (fill) => (dark && (!fill || (fill[0] === "#" && lum(fill) < 0.22)) ? p.roles.bone : p.roles.ink) };
}
/** The same colours seen across the room. */
function farLook(l: Look): Look {
  const back = (c: string | null, t: number) => (c ? mix(c, l.ground, t) : null);
  return { ...l, ink: (c) => back(l.ink(c), 0.42), paint: (c) => back(l.paint(c), 0.42), line: (f) => back(l.line(f), 0.62) as string };
}

// ---- pencil ----------------------------------------------------------------
function wobble(s: SubPath, to: SubPath | null, morph: number, seed: number, frame: number, amp: number): { x: number; y: number }[] {
  const n = s.pts.length, out = new Array(n);
  // Two slow waves round the outline plus a grain of per-point jitter: pure
  // jitter looks like static, pure waves look like jelly.
  const a = rnd(seed, frame * 3) * 6.283, b = rnd(seed, frame * 3 + 1) * 6.283;
  for (let i = 0; i < n; i++) {
    let { x, y } = s.pts[i];
    if (to && morph > 0) { const q = to.pts[Math.min(i, to.pts.length - 1)]; x += (q.x - x) * morph; y += (q.y - y) * morph; }
    const u = (i / n) * 6.283;
    const j = (rnd(seed + frame * 977, i) - 0.5) * 0.7;
    out[i] = { x: x + (Math.sin(u * 2 + a) * 0.55 + j) * amp, y: y + (Math.cos(u * 3 + b) * 0.55 + j) * amp };
  }
  return out;
}

function trace(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], closed: boolean) {
  const n = pts.length;
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < n; i++) ctx.lineTo(pts[i].x, pts[i].y);
  if (closed) ctx.closePath();
}

/** A brush line: swells in the middle, thins at the ends. */
function brush(ctx: CanvasRenderingContext2D, pts: { x: number; y: number }[], closed: boolean, w: number, upTo: number, seed: number) {
  const src = closed ? [...pts, pts[0]] : pts;
  const last = Math.max(1, Math.floor((src.length - 1) * upTo));
  const buckets = Math.min(6, last);
  for (let b = 0; b < buckets; b++) {
    const i0 = Math.floor((b / buckets) * last), i1 = Math.floor(((b + 1) / buckets) * last);
    const mid = (b + 0.5) / buckets;
    ctx.lineWidth = w * (closed ? 0.82 + 0.36 * rnd(seed, b) : 0.55 + 0.6 * Math.sin(mid * Math.PI));
    ctx.beginPath();
    ctx.moveTo(src[i0].x, src[i0].y);
    for (let i = i0 + 1; i <= i1; i++) ctx.lineTo(src[i].x, src[i].y);
    ctx.stroke();
  }
}

/** One drawn shape: colour slipped off register, a shaded edge, then the pen. */
function drawOutline(ctx: CanvasRenderingContext2D, outline: SubPath[], o: { to?: SubPath[] | null; morph?: number; upTo?: number; fill: string | null; line: string | null; ink: number; seed: number; frame: number; amp?: number }) {
  const upTo = o.upTo ?? 1, amp = o.amp ?? 0.55;
  const drawn = outline.map((sp, j) => wobble(sp, o.to?.[j] ?? null, o.morph ?? 0, o.seed + j, o.frame, amp));
  if (o.fill) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const pts of drawn) for (const q of pts) { x0 = Math.min(x0, q.x); y0 = Math.min(y0, q.y); x1 = Math.max(x1, q.x); y1 = Math.max(y1, q.y); }
    const size = Math.min(x1 - x0, y1 - y0);
    ctx.save();
    if (upTo < 1) ctx.globalAlpha *= ease("in", upTo);
    if (o.line && o.ink > 0) ctx.translate(Math.min(0.5, size * 0.03), Math.min(0.4, size * 0.025));
    const shape = (dx: number, dy: number) => { ctx.translate(dx, dy); drawn.forEach((pts, j) => trace(ctx, pts, outline[j].closed)); ctx.translate(-dx, -dy); };
    ctx.fillStyle = o.fill; ctx.beginPath(); shape(0, 0); ctx.fill("evenodd");
    if (size > 7 && o.ink > 0 && drawn.length === 1) {
      const d = Math.min(7, size * 0.14);
      ctx.beginPath(); shape(0, 0); ctx.clip();
      ctx.beginPath(); shape(0, 0); shape(-d, -d); ctx.fillStyle = "rgba(24,10,40,.17)"; ctx.fill("evenodd");
      ctx.beginPath(); shape(0, 0); shape(d * 0.35, d * 0.35); ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.fill("evenodd");
    }
    ctx.restore();
  }
  if (o.line && o.ink > 0 && upTo > 0) { ctx.strokeStyle = o.line; ctx.lineJoin = "round"; ctx.lineCap = "round"; drawn.forEach((pts, j) => brush(ctx, pts, outline[j].closed, o.ink, upTo, o.seed + j)); }
}

// ---- the worm, acting --------------------------------------------------------
const UP = -Math.PI / 2;
const ACT: Record<WormMood, Partial<WormParams> & { beat?: (t: number) => Partial<WormParams> }> = {
  happy:  { mouthSmile: 0.9, lidL: 0.1, lidR: 0.1, browL: -0.2, browR: -0.2, beat: (t) => ({ headTilt: Math.sin(t * 5) * 0.12 }) },
  laugh:  { mouthSmile: 1, lidL: 0.95, lidR: 0.95, baseAngle: UP - 0.15, curl: -0.5, beat: (t) => ({ mouthOpen: 0.55 + 0.45 * Math.sin(t * 22), stretch: 1.05 + 0.07 * Math.sin(t * 22), headTilt: -0.35 + 0.08 * Math.sin(t * 22) }) },
  awe:    { mouthOpen: 0.5, mouthWide: -0.8, lidL: -0.55, lidR: -0.55, browL: -0.5, browR: -0.5, stretch: 1.18, headTilt: -0.3, lookY: 0.9, curl: -0.2, beat: (t) => ({ headTilt: -0.3 + Math.sin(t * 2) * 0.05 }) },
  shock:  { mouthOpen: 1, mouthWide: -0.5, mouthSmile: -0.4, lidL: -0.15, lidR: -0.15, browL: -0.62, browR: -0.62, glasses: 0, stretch: 1.32, curl: 0.05, beat: (t) => ({ headTilt: Math.sin(t * 46) * 0.05 }) },
  sad:    { baseAngle: UP + 0.8, curl: 1.7, mouthSmile: -0.8, lidL: 0.45, lidR: 0.45, browL: -0.5, browR: -0.5, stretch: 0.88, lookY: -0.8, antennaLag: 0.5 },
  cry:    { baseAngle: UP + 0.5, curl: 1.3, mouthSmile: -1, lidL: 0.9, lidR: 0.9, browL: -0.6, browR: -0.6, beat: (t) => ({ mouthOpen: 0.45 + 0.35 * Math.sin(t * 9), stretch: 0.92 + 0.05 * Math.sin(t * 9) }) },
  sly:    { mouthSmile: 0.7, mouthWide: 0.5, lidL: 0.5, lidR: 0.3, browL: 0.35, browR: -0.35, headTilt: 0.22, lookX: 0.8, glasses: 1 },
  angry:  { mouthSmile: -0.8, mouthWide: 0.6, lidL: 0.25, lidR: 0.25, browL: 0.65, browR: 0.65, baseAngle: UP + 0.25, girth: 1.14, beat: (t) => ({ headTilt: Math.sin(t * 38) * 0.04 }) },
  think:  { baseAngle: UP - 0.35, curl: 2, headTilt: -0.3, lidL: 0.25, lidR: 0.1, browL: 0.25, browR: -0.3, lookX: -0.6, lookY: 0.9, glasses: 1, mouthSmile: 0.05 },
  sleep:  { baseAngle: UP + 0.55, curl: 3.3, lidL: 1, lidR: 1, stretch: 0.85, mouthSmile: 0.2, beat: (t) => ({ girth: 1 + 0.07 * Math.sin(t * 2) }) },
  proud:  { stretch: 1.2, curl: -0.35, mouthSmile: 0.8, lidL: 0.7, lidR: 0.7, headTilt: -0.3, glasses: 1, shine: 1 },
  love:   { mouthSmile: 1, lidL: 0.8, lidR: 0.8, headTilt: 0.3, beat: (t) => ({ headTilt: 0.3 + 0.1 * Math.sin(t * 3), girth: 1 + 0.06 * Math.max(0, Math.sin(t * 7)) }) },
  scared: { stretch: 0.8, girth: 1.06, mouthSmile: -0.5, mouthOpen: 0.25, mouthWide: 0.8, lidL: -0.55, lidR: -0.55, browL: -0.6, browR: -0.6, beat: (t) => ({ headTilt: Math.sin(t * 50) * 0.06, lookX: Math.sin(t * 7) }) },
  dead:   { baseAngle: UP + 1.35, curl: 0.15, lidL: 1, lidR: 1, mouthSmile: -0.2, mouthOpen: 0.15, antennaLag: 0.8 },
  read:   { baseAngle: UP - 0.1, glasses: 1, lidL: 0.15, lidR: 0.15, lookY: -0.8, headTilt: 0.2, beat: (t) => ({ lookX: Math.sin(t * 2.4) * 0.8 }) },
  smug:   { mouthSmile: 0.8, mouthWide: 0.3, lidL: 0.55, lidR: 0.55, browL: -0.52, browR: 0, headTilt: -0.22, stretch: 1.1, curl: -0.2 },
  dance:  { mouthSmile: 1, lidL: 0.9, lidR: 0.9, beat: (t) => ({ baseAngle: UP + 0.28 * Math.sin(t * 9), curl: -1.1 * Math.sin(t * 9), headTilt: 0.3 * Math.sin(t * 9 + 1), stretch: 1.02 + 0.13 * Math.abs(Math.cos(t * 9)) }) },
  bow:    { mouthSmile: 0.8, lidL: 1, lidR: 1, beat: (t) => { const u = Math.sin(clamp((t - 0.15) / 1.3, 0, 1) * Math.PI); return { baseAngle: UP + 0.55 * u, curl: 0.3 + 1.5 * u }; } },
  wink:   { mouthSmile: 1, mouthWide: 0.3, lidL: 0, lidR: 1, browL: -0.5, headTilt: 0.2, stretch: 1.06 },
  dizzy:  { mouthOpen: 0.3, mouthWide: 0.9, mouthSmile: -0.3, lidL: 0.5, lidR: -0.3, browL: -0.5, browR: 0.3, beat: (t) => ({ baseAngle: UP + 0.22 * Math.sin(t * 4), headTilt: 0.35 * Math.cos(t * 4), lookX: Math.cos(t * 9), lookY: Math.sin(t * 9) }) },
};

/** Numbers of a mood at this moment; `flip` is the same acting, facing left. */
function moodPose(m: WormMood, sec: number, flip: boolean): WormParams {
  const { beat, ...still } = ACT[m];
  const p: WormParams = { ...REST_PARAMS, ...still, ...(beat ? beat(sec) : null) };
  if (flip) {
    p.baseAngle = -Math.PI - p.baseAngle; p.curl = -p.curl; p.headTilt = -p.headTilt; p.lookX = -p.lookX; p.antennaLag = -p.antennaLag;
    [p.lidL, p.lidR] = [p.lidR, p.lidL]; [p.browL, p.browR] = [p.browR, p.browL];
  }
  return p;
}

type Worm = Actor & { kind: "worm" };
/** Moods that jump when they arrive: the cartoon "take". */
const TAKES = new Set<WormMood>(["shock", "laugh", "happy", "proud", "love", "angry", "scared", "dance", "awe"]);

/** Everything about the worm at this moment, and how far its body has left the
 *  floor. `gaze` is where the interesting thing is, when nobody said where to look. */
function wormPose(a: Worm, t: number, sec: number, dur: number, gaze: Pt | null): { p: WormParams; hop: number } {
  let now = a.mood, was: WormMood | null = null, since = 9, next = 9;
  for (const c of a.then) { if (c.t <= t) { was = now; now = c.mood; since = (t - c.t) * dur; } else { next = Math.min(next, (c.t - t) * dur); } }
  const p = moodPose(now, sec, a.flip);
  if (was && since < 0.16) {
    const from = moodPose(was, sec, a.flip), u = ease("out", since / 0.16);
    for (const k of Object.keys(p) as (keyof WormParams)[]) p[k] = from[k] + (p[k] - from[k]) * u;
  }
  // A change of heart is wound up before and overshot after, or it is only a cut.
  let hop = 0;
  if (next < 0.16) p.stretch *= 1 - 0.2 * Math.sin((1 - next / 0.16) * Math.PI * 0.5);
  if (was && since < 0.9) {
    p.stretch *= 1 + 0.2 * Math.exp(-6 * since) * Math.cos(since * 24);
    if (TAKES.has(now) && since < 0.3) hop = Math.sin((since / 0.3) * Math.PI) * a.size * 0.13;
  }
  p.phase = sec * 5;
  p.girth *= 1 + 0.02 * Math.sin(sec * 2.6);
  p.twinkle = (sec * 0.7) % 1;
  const k = a.keys;
  const ch = (c: Parameters<typeof sample>[1], rest: number) => sample(k, c, t, rest);
  // Travelling sideways is not sliding: an inchworm bunches up and reaches.
  const x = ch("x", 0), vx = (x - sample(k, "x", Math.max(0, t - 0.04 / dur), 0)) / 0.04;
  if (Math.abs(vx) > 7) {
    const w = Math.sin((x / 15) * Math.PI), go = clamp(vx / 60, -1, 1);
    p.stretch *= 1 + 0.17 * w; p.curl += go * (0.75 - 0.75 * w); p.baseAngle += go * 0.22; p.antennaLag -= go * 0.5; hop += Math.max(0, -w) * a.size * 0.035;
  }
  if (gaze && !["sleep", "read", "dead", "cry", "dizzy", "dance", "bow"].includes(now)) {
    const dx = gaze.x - (a.at.x + x), dy = gaze.y - (a.at.y - a.size * 0.78);
    p.lookX = clamp(dx / 34, -1, 1); p.lookY = clamp(-dy / 34, -1, 1);
    p.headTilt += clamp(dx / 160, -0.16, 0.16);
  }
  p.baseAngle = UP + ch("lean", p.baseAngle - UP);
  p.curl = ch("curl", p.curl); p.stretch = ch("stretch", p.stretch); p.headTilt = ch("tilt", p.headTilt);
  // The body counts "up the head" as positive; everybody who writes for a
  // screen counts down. Keys are in screen terms.
  p.lookX = ch("look", p.lookX); p.lookY = -ch("lookY", -p.lookY);
  p.lidL = ch("lid", p.lidL); p.lidR = ch("lid", p.lidR);
  p.browL = ch("brow", p.browL); p.browR = ch("brow", p.browR);
  p.mouthOpen = ch("mouth", p.mouthOpen); p.mouthSmile = ch("smile", p.mouthSmile);
  p.wave = ch("wave", p.wave); p.glasses = ch("glasses", p.glasses); p.glint = ch("glint", p.glint);
  // It talks while its balloon goes up.
  const talk = a.balloon && !a.balloon.thought ? (t - a.balloon.t) * dur : -1;
  if (talk > 0 && talk < 0.7) p.mouthOpen = Math.max(p.mouthOpen, 0.25 + 0.4 * Math.abs(Math.sin(talk * 16)));
  // Nobody stares without blinking, not even in a three second film.
  const blink = (sec + 0.9) % 2.7;
  if (blink < 0.13 && p.lidL < 0.9) { p.lidL = 1; p.lidR = 1; }
  return { p, hop };
}

const wardrobe = new Map<string, { outline: SubPath[]; fill: string | null; ink: number }[]>();
const costume = (name: string) => {
  let c = wardrobe.get(name);
  if (!c) wardrobe.set(name, (c = (WEARS[name] ?? []).map(([d, fill, ink]) => ({ outline: outlineOfPiece(d, 1), fill, ink: ink ?? 1 }))));
  return c;
};

/** Draws the worm; gives back where its head is, for a balloon. */
function drawWorm(ctx: CanvasRenderingContext2D, a: Worm, p: Palette, look: Look, t: number, sec: number, dur: number, gaze: Pt | null, frame: number, seed: number): Pt {
  const k = a.size / VIEW_H;
  ctx.scale(k, k);
  ctx.translate(-CX, -BASE_Y);
  const alpha = ctx.globalAlpha;
  const c = (i: Ink | undefined) => (i ? p.worm[i] : null);
  const { p: params, hop } = wormPose(a, t, sec, dur, gaze);
  const pose = poseWorm(params);
  const paths = pose.shapes.map((s) => {
    if (s.k === "path") return new Path2D(s.d);
    const q = new Path2D();
    if (s.k === "circle") q.arc(s.cx, s.cy, Math.max(0, s.r), 0, 6.2832);
    else q.ellipse(s.cx, s.cy, Math.max(0, s.rx), Math.max(0, s.ry), ((s.rot ?? 0) * Math.PI) / 180, 0, 6.2832);
    return q;
  });
  // The same pen that drew the scenery goes round the worm first, or it looks
  // like a sticker on somebody else's drawing.
  const pen = clamp(1.15 / k, 1.2, 3.4), up = hop / k;
  ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.save();
  ctx.translate((rnd(seed, frame) - 0.5) * 0.9, (rnd(seed, frame + 7) - 0.5) * 0.9 - up);
  ctx.strokeStyle = p.roles.ink;
  pose.shapes.forEach((s, i) => {
    if (!/^(body|bead|head|antenna)/.test(s.key)) return;
    ctx.lineWidth = pen * 2 + (s.stroke ? s.sw ?? 1 : 0); ctx.stroke(paths[i]);
  });
  ctx.restore();
  pose.shapes.forEach((s, i) => {
    const op = (s.op ?? 1) * (s.key === "shadow" ? 1.5 - clamp(up / 20, 0, 1) : 1);
    if (op <= 0.01) return;
    ctx.globalAlpha = alpha * Math.min(1, op);
    const fill = c(s.fill), stroke = c(s.stroke);
    ctx.save();
    if (s.key !== "shadow") ctx.translate(0, -up);
    if (fill) { ctx.fillStyle = fill; ctx.fill(paths[i]); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = s.sw ?? 1; ctx.lineCap = s.cap ? "round" : "butt"; ctx.stroke(paths[i]); }
    ctx.restore();
  });
  ctx.globalAlpha = alpha;
  ctx.translate(0, -up);
  const h = pose.head, r = h.r / 10;
  for (const w of a.wears) {
    ctx.save();
    ctx.translate(h.p.x, h.p.y); ctx.rotate(h.angle + Math.PI / 2); ctx.scale(r, r);
    costume(w).forEach((q, i) => drawOutline(ctx, q.outline, { fill: look.ink(q.fill), line: w === "halo" ? p.roles.gold : p.roles.ink, ink: (q.ink * Math.min(1.5, 1 / (k * r))) , seed: seed + i, frame, amp: 0.3 }));
    ctx.restore();
  }
  if (a.holds) {
    // No hands. It keeps hold of things the way a worm would: tucked into the
    // bend under its chin.
    const s = pose.spine[9], side = a.flip ? -1 : 1;
    ctx.save();
    ctx.translate(s.x + side * 19, s.y - 3 + Math.sin(sec * 3) * 1.2); ctx.rotate(side * 0.14 + Math.sin(sec * 2.2) * 0.05);
    ctx.font = `30px ${p.display}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = look.ink("ink") as string; ctx.fillText(a.holds, 0, 0);
    ctx.restore();
  }
  const m = ctx.getTransform();
  return { x: m.a * h.p.x + m.c * h.p.y + m.e, y: m.b * h.p.x + m.d * h.p.y + m.f };
}

/** A comic balloon, drawn over everything and never off the edge. `head` is in
 *  stage units. */
function drawBalloon(ctx: CanvasRenderingContext2D, b: Balloon, head: Pt, size: number, age: number, p: Palette, seed: number, frame: number) {
  const pic = /\p{Extended_Pictographic}/u.test(b.text) && Array.from(b.text).length <= 4, fs = pic ? 19 : 11;
  ctx.save();
  ctx.font = `${fs}px ${p.display}`;
  const words = b.text.split(" "), lines = [""];
  for (const w of words) { const l = lines[lines.length - 1], n = l ? `${l} ${w}` : w; if (l && ctx.measureText(n).width > 54) lines.push(w); else lines[lines.length - 1] = n; }
  const tw = Math.max(...lines.map((l) => ctx.measureText(l).width)), rx = Math.min(70, tw / 2 + 8), ry = (lines.length * fs * 1.08) / 2 + 5.5;
  const right = head.x < 82, gap = size * 0.15;
  const cx = clamp(head.x + (right ? 1 : -1) * (gap + rx + 5), rx + 4, STAGE_W - rx - 4), cy = clamp(head.y - size * 0.12 - ry * 0.5, ry + 4, 74);
  const s = ease("back", clamp(age / 0.22, 0, 1));
  const from = { x: head.x + (right ? 1 : -1) * gap * 1.25, y: head.y - 1 };
  ctx.translate(from.x, from.y); ctx.scale(s, s); ctx.translate(-from.x, -from.y);
  const n = 40, pts: Pt[] = [], lobes = 9;
  const aim = Math.atan2((from.y - cy) / ry, (from.x - cx) / rx);
  for (let i = 0; i < n; i++) {
    const a = aim + ((i + 0.5) / n) * 6.2832, puff = b.thought ? 1 + 0.09 * Math.abs(Math.sin((a * lobes) / 2)) : 1;
    const c = Math.cos(a), q = Math.sin(a);
    pts.push({ x: cx + rx * puff * Math.sign(c) * Math.abs(c) ** 0.8, y: cy + ry * puff * Math.sign(q) * Math.abs(q) ** 0.8 });
  }
  if (!b.thought) pts.push(from);
  const paint = { fill: p.roles.bone, line: p.roles.ink, ink: 1.4, seed, frame, amp: 0.35 };
  drawOutline(ctx, [{ pts, closed: true }], paint);
  if (b.thought) for (const [u, r] of [[0.15, 1.5], [0.55, 2.4]]) {
    const ex = cx + Math.cos(aim) * rx, ey = cy + Math.sin(aim) * ry, x = from.x + (ex - from.x) * u, y = from.y + (ey - from.y) * u;
    drawOutline(ctx, [{ closed: true, pts: Array.from({ length: 10 }, (_, i) => ({ x: x + r * Math.cos(i * 0.6283), y: y + r * Math.sin(i * 0.6283) })) }], { ...paint, ink: 1 });
  }
  ctx.fillStyle = p.roles.ink; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  lines.forEach((l, i) => ctx.fillText(l, cx, cy + 0.6 + (i - (lines.length - 1) / 2) * fs * 1.08));
  ctx.restore();
}

// ---- weather and sparkle -------------------------------------------------------
const CONFETTI = ["accent", "second", "gold", "rose", "leaf", "sky"];
function drawFx(ctx: CanvasRenderingContext2D, kind: FxKind, n: number, at: { x: number; y: number }, sec: number, seed: number, ink: (c: string | null) => string | null, tint: string | null) {
  const alpha = ctx.globalAlpha;
  for (let i = 0; i < n; i++) {
    const a = rnd(seed, i * 7), b = rnd(seed, i * 7 + 1), c = rnd(seed, i * 7 + 2), d = rnd(seed, i * 7 + 3);
    const col = (dflt: string) => ink(tint ?? dflt) as string;
    switch (kind) {
      case "confetti": {
        const age = sec - c * 0.25; if (age < 0) break;
        const x = at.x + (a - 0.5) * 190 * (1 - Math.exp(-age * 2.2)), y = at.y - (40 + b * 62) * (1 - Math.exp(-age * 3)) + 46 * age * age;
        ctx.save(); ctx.translate(x, y); ctx.rotate(age * (4 + d * 8)); ctx.scale(1, Math.cos(age * (6 + a * 7)));
        ctx.fillStyle = col(CONFETTI[i % CONFETTI.length]); ctx.fillRect(-1.7, -1.1, 3.4, 2.2); ctx.restore(); break;
      }
      case "sparks": case "burst": {
        const life = kind === "burst" ? 0.75 : 0.55, age = kind === "burst" ? sec : (sec + a * life) % life, u = age / life;
        if (u > 1) break;
        const ang = b * 6.283, r0 = 6 + 62 * (1 - (1 - u) ** 3) * (0.5 + c * 0.6), r1 = Math.max(2, r0 - 12 * (1 - u));
        ctx.strokeStyle = col(d > 0.5 ? "gold" : "accent"); ctx.lineWidth = 2 * (1 - u); ctx.lineCap = "round"; ctx.beginPath();
        ctx.moveTo(at.x + Math.cos(ang) * r1, at.y + Math.sin(ang) * r1); ctx.lineTo(at.x + Math.cos(ang) * r0, at.y + Math.sin(ang) * r0); ctx.stroke(); break;
      }
      case "hearts": case "bubbles": case "embers": case "smoke": {
        const life = 1.5 + b, u = ((sec + a * life * 1.4) % life) / life;
        const spread = kind === "smoke" ? 14 : 44;
        const x = at.x + (c - 0.5) * spread * (1 + u) + Math.sin(u * 7 + d * 6) * 4, y = at.y - u * (44 + d * 30);
        ctx.globalAlpha = alpha * Math.sin(u * Math.PI) * (kind === "smoke" ? 0.34 : 0.95);
        if (kind === "hearts") { const r = 2.4 + d * 2.6; ctx.fillStyle = col("rose"); ctx.beginPath(); ctx.moveTo(x, y + r); ctx.bezierCurveTo(x - r * 2, y - r * 0.5, x - r * 0.8, y - r * 1.7, x, y - r * 0.5); ctx.bezierCurveTo(x + r * 0.8, y - r * 1.7, x + r * 2, y - r * 0.5, x, y + r); ctx.fill(); }
        else if (kind === "bubbles") { ctx.strokeStyle = col("sky"); ctx.lineWidth = 0.9; ctx.beginPath(); ctx.arc(x, y, 1.6 + d * 3.4, 0, 6.3); ctx.stroke(); }
        else { ctx.fillStyle = col(kind === "embers" ? (d > 0.5 ? "gold" : "warm") : "shade"); ctx.beginPath(); ctx.arc(x, y, kind === "embers" ? 0.7 + d : 4 + u * 9, 0, 6.3); ctx.fill(); }
        break;
      }
      case "rain": {
        const y = ((b + sec * (1.5 + c * 0.6)) % 1) * 125 - 12, x = a * 190 - 12 - y * 0.16;
        ctx.strokeStyle = col("sky"); ctx.globalAlpha = alpha * 0.65; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 1.6, y + 9); ctx.stroke(); break;
      }
      case "snow": case "dust": {
        const v = kind === "snow" ? 0.16 + c * 0.1 : 0.03, y = ((b + sec * v) % 1) * 112 - 6, x = a * 166 - 3 + Math.sin(sec * 1.2 + d * 6) * 4;
        ctx.globalAlpha = alpha * (kind === "snow" ? 0.95 : 0.4 + 0.3 * Math.sin(sec * 2 + d * 9)); ctx.fillStyle = col(kind === "snow" ? "bone" : "gold");
        ctx.beginPath(); ctx.arc(x, y, kind === "snow" ? 0.9 + d * 1.5 : 0.6 + d * 0.6, 0, 6.3); ctx.fill(); break;
      }
      case "stars": {
        const x = a * 160, y = b * 78, tw = 0.5 + 0.5 * Math.sin(sec * (1.5 + c * 2.5) + d * 6.3), r = 0.5 + d * 1.1 + tw * 0.5;
        ctx.globalAlpha = alpha * (0.35 + 0.65 * tw); ctx.fillStyle = col("bone"); ctx.beginPath(); ctx.moveTo(x, y - r * 2); ctx.quadraticCurveTo(x, y, x + r * 2, y); ctx.quadraticCurveTo(x, y, x, y + r * 2); ctx.quadraticCurveTo(x, y, x - r * 2, y); ctx.quadraticCurveTo(x, y, x, y - r * 2); ctx.fill(); break;
      }
      case "speed": {
        const ang = a * 6.283 + Math.floor(sec * 12) * 0.9, r0 = 54 + b * 20;
        ctx.strokeStyle = col("ink"); ctx.globalAlpha = alpha * 0.6; ctx.lineWidth = 0.6 + c * 1.6; ctx.beginPath();
        ctx.moveTo(at.x + Math.cos(ang) * r0, at.y + Math.sin(ang) * r0 * 0.7); ctx.lineTo(at.x + Math.cos(ang) * 150, at.y + Math.sin(ang) * 120); ctx.stroke(); break;
      }
    }
    ctx.globalAlpha = alpha;
  }
}

/** The ones that are a single picture, not a crowd of specks. */
function drawBigFx(ctx: CanvasRenderingContext2D, kind: FxKind, n: number, at: Pt, sec: number, seed: number, frame: number, look: Look, p: Palette, tint: string | null): boolean {
  const alpha = ctx.globalAlpha;
  switch (kind) {
    case "rays": {
      const m = 11; ctx.globalAlpha = alpha * (look.dark ? 0.2 : 0.42); ctx.fillStyle = look.ink(tint ?? "gold") as string; ctx.beginPath();
      for (let i = 0; i < m; i++) { const a = (i / m) * 6.2832 + sec * 0.28, w = 3.1416 / m / 1.05; ctx.moveTo(at.x, at.y); ctx.lineTo(at.x + Math.cos(a) * 260, at.y + Math.sin(a) * 260); ctx.lineTo(at.x + Math.cos(a + w) * 260, at.y + Math.sin(a + w) * 260); ctx.closePath(); }
      ctx.fill(); break;
    }
    case "glow": {
      const r = (20 + n) * (1 + 0.05 * Math.sin(sec * 5)), c = rgbOf(look.ink(tint ?? "glow") as string).join(","), g = ctx.createRadialGradient(at.x, at.y, 1, at.x, at.y, r);
      g.addColorStop(0, `rgba(${c},.85)`); g.addColorStop(0.4, `rgba(${c},.34)`); g.addColorStop(1, `rgba(${c},0)`);
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(at.x, at.y, r, 0, 6.3); ctx.fill(); break;
    }
    case "spot": {
      const w = 32 + Math.sin(sec * 1.4) * 1.2; ctx.fillStyle = look.ink(tint ?? "glow") as string;
      ctx.globalAlpha = alpha * 0.2; ctx.beginPath(); ctx.moveTo(at.x - 5, -12); ctx.lineTo(at.x + 5, -12); ctx.lineTo(at.x + w, at.y); ctx.lineTo(at.x - w, at.y); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = alpha * 0.34; ctx.beginPath(); ctx.ellipse(at.x, at.y, w, 5.5, 0, 0, 6.3); ctx.fill(); break;
    }
    case "pow": {
      if (sec > 0.55) break;
      const s = ease("back", clamp(sec / 0.14, 0, 1)) * (sec > 0.4 ? 1 - (sec - 0.4) / 0.15 : 1), R = 14 + n * 0.45, m = 11, pts: Pt[] = [];
      for (let i = 0; i < m * 2; i++) { const a = (i / (m * 2)) * 6.2832, r = (i % 2 ? 0.58 : 0.86 + 0.34 * rnd(seed, i)) * R * s; pts.push({ x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r * 0.85 }); }
      drawOutline(ctx, [{ pts, closed: true }], { fill: look.ink(tint ?? "gold"), line: p.roles.ink, ink: 1.4, seed, frame }); break;
    }
    case "pages": case "letters": case "notes": case "leaves": {
      const m = Math.min(n, 22);
      for (let i = 0; i < m; i++) {
        const a = rnd(seed, i * 5), b = rnd(seed, i * 5 + 1), c = rnd(seed, i * 5 + 2), d = rnd(seed, i * 5 + 3);
        const life = 1.9 + b, age = kind === "leaves" ? sec + a * 4 : sec - a * 0.9; if (age < 0) continue;
        const u = (age % life) / life, spin = (age * (1.5 + d * 2) + c * 6) * (c > 0.5 ? 1 : -1);
        const x = kind === "leaves" ? c * 176 - 8 + Math.sin(u * 7 + d * 6) * 9 : at.x + (c - 0.5) * 150 * u + Math.sin(u * 6 + d * 6) * 5;
        const y = kind === "leaves" ? u * 120 - 10 : at.y - u * (56 + 40 * d) + (kind === "pages" ? 42 * u * u : 0);
        ctx.save(); ctx.globalAlpha = alpha * Math.min(1, u * 9, (1 - u) * 5); ctx.translate(x, y);
        if (kind === "pages") { ctx.rotate(spin * 0.7); ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(spin * 1.3))); ctx.fillStyle = p.roles.bone; ctx.strokeStyle = p.roles.ink; ctx.lineWidth = 0.8; ctx.beginPath(); ctx.rect(-4, -5.4, 8, 10.8); ctx.fill(); ctx.stroke(); ctx.lineWidth = 0.45; ctx.beginPath(); for (const ly of [-2.6, -0.2, 2.2]) { ctx.moveTo(-2.4, ly); ctx.lineTo(2.4, ly); } ctx.stroke(); }
        else if (kind === "leaves") { ctx.rotate(spin); ctx.fillStyle = look.ink(tint ?? ["warm", "gold", "blood"][i % 3]) as string; ctx.beginPath(); ctx.moveTo(-4, 0); ctx.quadraticCurveTo(0, -3.4, 4, 0); ctx.quadraticCurveTo(0, 3.4, -4, 0); ctx.fill(); }
        else { ctx.rotate(Math.sin(spin) * 0.5); ctx.font = `${8 + d * 7}px ${kind === "notes" ? "sans-serif" : p.display}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = look.ink(tint ?? (i % 3 ? "ink" : "accent")) as string; ctx.fillText(kind === "notes" ? "♪♫♩"[i % 3] : "abcdeghkmnqrstuwyzAEGRS&?"[Math.floor(b * 25)], 0, 0); }
        ctx.restore();
      }
      break;
    }
    case "zzz": {
      for (let i = 0; i < 3; i++) { const u = (sec * 0.42 + i / 3) % 1; ctx.globalAlpha = alpha * Math.sin(u * Math.PI); ctx.font = `${6 + u * 11}px ${p.display}`; ctx.fillStyle = look.ink(tint ?? "ink") as string; ctx.fillText("z", at.x + u * 17 + Math.sin(u * 7) * 2.5, at.y - u * 32); }
      break;
    }
    case "sweat": {
      for (let i = 0; i < 6; i++) {
        const u = (sec * 1.7 + rnd(seed, i)) % 1, a = -1.57 + (i - 2.5) * 0.5, r = 13 + u * 15; ctx.save(); ctx.globalAlpha = alpha * (1 - u); ctx.translate(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r * 0.8 + u * u * 9); ctx.rotate(a + 1.57);
        ctx.fillStyle = look.ink(tint ?? "sky") as string; ctx.beginPath(); ctx.moveTo(0, -3.2); ctx.quadraticCurveTo(2.8, 1.4, 0, 2); ctx.quadraticCurveTo(-2.8, 1.4, 0, -3.2); ctx.fill(); ctx.restore();
      }
      break;
    }
    default: return false;
  }
  ctx.globalAlpha = alpha;
  return true;
}

/** Coming on and going off, with the weight already in it. */
const FALL = 0.26;
function entrance(enter: Cue | null, exit: Cue | null, t: number, dur: number, size: number) {
  const m = { x: 0, y: 0, r: 0, sx: 1, sy: 1, o: 1, draw: 1 };
  if (enter) {
    const s = (t - enter.t) * dur;
    if (s < 0) { m.o = 0; return m; }
    switch (enter.how) {
      case "pop": { const u = ease("back", clamp(s / 0.28, 0, 1)); m.sx = m.sy = Math.max(0.01, u); break; }
      case "drop": {
        if (s < FALL) { m.y = -125 * (1 - (s / FALL) ** 2); m.sy = 1.22; m.sx = 0.86; }
        else { const u = s - FALL, k = Math.exp(-8 * u) * Math.cos(u * 23); m.sy = 1 - 0.34 * k; m.sx = 1 + 0.26 * k; }
        break;
      }
      case "left": case "right": { const d = enter.how === "left" ? -1 : 1, u = clamp(s / 0.42, 0, 1); m.x = d * 170 * (1 - ease("back", u)); m.r = d * -9 * (1 - u); break; }
      case "up": m.y = (size + 40) * (1 - ease("back", clamp(s / 0.4, 0, 1))); break;
      case "fade": m.o = clamp(s / 0.35, 0, 1); break;
      case "draw": m.draw = ease("io", clamp(s / 0.7, 0, 1)); break;
    }
  }
  if (exit && t >= exit.t) {
    const s = (t - exit.t) * dur, u = clamp(s / 0.34, 0, 1), go = u < 0.3 ? -0.05 * Math.sin((u / 0.3) * Math.PI) : ease("in", (u - 0.3) / 0.7);
    switch (exit.how) {
      case "left": m.x -= 190 * go; break; case "right": m.x += 190 * go; break; case "up": m.y -= 170 * go; break; case "drop": m.y += 150 * go; break;
      case "pop": m.sx *= Math.max(0.01, 1 - go); m.sy *= Math.max(0.01, 1 - go); if (u >= 1) m.o = 0; break;
      default: m.o *= 1 - u;
    }
  }
  return m;
}

function fitText(ctx: CanvasRenderingContext2D, text: string, size: number, font: string, max: number): number {
  ctx.font = `${size}px ${font}`;
  const w = ctx.measureText(text).width;
  return w > max ? (size * max) / w : size;
}

interface Moment { p: Palette; look: Look; t: number; sec: number; dur: number; frame: number; seed: number; gaze: Pt | null; say: (b: Balloon, head: Pt, size: number, age: number) => void }

function drawActor(ctx: CanvasRenderingContext2D, a: Actor, i: number, m: Moment) {
  const { p, t, sec, dur, frame, seed } = m, look = a.far ? farLook(m.look) : m.look, ink = look.ink;
  const ch = (c: Parameters<typeof sample>[1], rest: number) => sample(a.keys, c, t, rest);
  const e = entrance(a.enter, a.exit, t, dur, a.kind === "shape" ? 60 : a.size);
  const o = ch("o", 1) * e.o;
  if (o <= 0.005) return;
  ctx.save();
  ctx.globalAlpha *= o;
  if (a.kind === "fx") {
    ctx.translate(ch("x", 0), ch("y", 0));
    const age = sec - (a.enter?.t ?? 0) * dur;
    if (!drawBigFx(ctx, a.fx, a.count, a.at, age, seed + i, frame, look, p, a.fill)) drawFx(ctx, a.fx, a.count, a.at, age, seed + i, ink, a.fill);
    ctx.restore(); return;
  }
  let ix = 0, iy = 0, ir = 0, is = 1;
  if (a.idle) {
    const w = Math.sin(sec * a.idle.hz * 6.283 + i), n = a.idle.amp;
    if (a.idle.how === "bob") iy = w * n; else if (a.idle.how === "sway") ir = w * n; else if (a.idle.how === "pulse") is = 1 + w * n * 0.02;
    else if (a.idle.how === "spin") ir = sec * a.idle.hz * 360; else { ix = (rnd(seed + i, frame) - 0.5) * n; iy = (rnd(seed + i, frame + 99) - 0.5) * n; }
  }
  // Written places are where the actor is drawn; keys move it from there.
  const y = ch("y", 0);
  ctx.translate(a.at.x + a.pivot.x + ch("x", 0) + ix + e.x, a.at.y + a.pivot.y + y + iy + e.y);
  // Falling stretches, landing squashes, whether or not anybody asked.
  const d = 0.045 / dur, y1 = ch0(a, "y", t - d), v = y - y1, v0 = y1 - ch0(a, "y", t - 2 * d);
  const fall = clamp(Math.abs(v) / 50, 0, 0.24), hit = v0 > 2.5 ? clamp((v0 - v) / 45, 0, 0.3) : 0;
  ctx.scale((1 - fall * 0.6 + hit * 0.8) * e.sx, (1 + fall - hit) * e.sy);
  ctx.rotate(((ch("r", 0) + ir + e.r) * Math.PI) / 180);
  const s = ch("s", 1) * is;
  ctx.scale(s * ch("sx", 1) || 1e-4, s * ch("sy", 1) || 1e-4);
  const upTo = clamp(ch("draw", 1) * e.draw, 0, 1);
  if (a.kind === "worm") {
    const head = drawWorm(ctx, a, p, look, t, sec, dur, m.gaze, frame, seed + i);
    if (a.balloon && t >= a.balloon.t) m.say(a.balloon, head, a.size * s, (t - a.balloon.t) * dur);
  } else if (a.kind === "prop") {
    if (!a.far) { ctx.save(); ctx.globalAlpha *= 0.16; ctx.fillStyle = "#000"; ctx.beginPath(); ctx.ellipse(0, 1, Math.abs(a.size) * 0.34, Math.abs(a.size) * 0.045 + 0.6, 0, 0, 6.3); if (a.at.y > 70) ctx.fill(); ctx.restore(); }
    if (a.size < 0) ctx.scale(-1, 1);
    a.parts.forEach((q, j) => { const fill = look.paint(q.fill); drawOutline(ctx, q.outline, { upTo, fill, line: look.line(fill), ink: a.far ? q.ink * 0.7 : q.ink, seed: seed + i * 31 + j, frame, amp: clamp(Math.abs(a.size) / 90, 0.25, 0.6) }); });
    if (a.label && upTo > 0.9) {
      let fs = a.label.h; ctx.font = `${fs}px ${p.display}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      const q = ctx.measureText(a.label.text), w = Math.max(q.width, q.actualBoundingBoxLeft + q.actualBoundingBoxRight); if (w > a.label.w * 0.88) fs *= (a.label.w * 0.88) / w; // script faces lean out of their box
      ctx.font = `${fs}px ${p.display}`; ctx.fillStyle = a.label.ink === "ink" ? p.roles.ink : p.roles.bone; ctx.fillText(a.label.text, a.label.x, a.label.y);
    }
  } else if (a.kind === "text") {
    const size = fitText(ctx, a.text, a.size, p.display, 148);
    ctx.rotate((rnd(seed + i, frame) - 0.5) * 0.02);
    ctx.font = `${size}px ${p.display}`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.lineJoin = "round";
    const chars = Array.from(a.text), shown = chars.slice(0, Math.ceil(chars.length * upTo)).join("");
    const fill = ink(a.fill) ?? p.roles.ink;
    // Lettering gets a rim of the opposite tone: nobody knows what it lands on.
    ctx.strokeStyle = a.stroke ? (ink(a.stroke) as string) : lum(fill) > 0.5 ? p.roles.ink : p.roles.bone;
    ctx.lineWidth = a.stroke ? a.ink * 2 : size * 0.16;
    if (!/\p{Extended_Pictographic}/u.test(a.text)) ctx.strokeText(shown, 0, 0);
    ctx.fillStyle = fill; ctx.fillText(shown, 0, 0);
  } else {
    ctx.translate(-a.pivot.x, -a.pivot.y);
    const fill = look.paint(a.fill), line = a.stroke === null ? null : a.stroke === "ink" ? look.line(fill) : ink(a.stroke);
    drawOutline(ctx, a.outline, { to: a.to, morph: clamp(ch("morph", 0), 0, 1), upTo, fill, line, ink: a.ink, seed: seed + i * 31, frame, amp: 0.6 });
  }
  ctx.restore();
}
const ch0 = (a: Actor, c: Parameters<typeof sample>[1], t: number) => sample(a.keys, c, Math.max(0, t), 0);

/** What an eye would go to: whatever came on last, else the nearest thing. */
function interest(shot: Shot, worm: Actor, t: number): Pt | null {
  let best: Actor | null = null, when = -1;
  for (const a of shot.cast) {
    if (a === worm || a.far || a.kind === "fx" || a.kind === "shape") continue;
    const on = a.enter?.t ?? 0;
    if (on > t || (a.exit && a.exit.t < t) || sample(a.keys, "o", t, 1) < 0.2 || on < when) continue;
    best = a; when = on;
  }
  if (!best) return null;
  return { x: best.at.x + sample(best.keys, "x", t, 0), y: best.at.y + sample(best.keys, "y", t, 0) - (best.kind === "text" ? 0 : best.size * (best.kind === "worm" ? 0.78 : 0.5)) };
}

function drawCard(ctx: CanvasRenderingContext2D, text: string, p: Palette, t: number, frame: number, seed: number) {
  const bone = p.roles.bone;
  ctx.fillStyle = p.roles.night; ctx.fillRect(-20, -20, STAGE_W + 40, STAGE_H + 40);
  ctx.strokeStyle = bone; ctx.lineWidth = 0.9; ctx.globalAlpha = 0.75; ctx.strokeRect(9, 9, STAGE_W - 18, STAGE_H - 18);
  ctx.lineWidth = 0.4; ctx.strokeRect(12, 12, STAGE_W - 24, STAGE_H - 24);
  for (const [x, y, sx, sy] of [[9, 9, 1, 1], [151, 9, -1, 1], [9, 91, 1, -1], [151, 91, -1, -1]]) { ctx.beginPath(); ctx.arc(x + 7 * sx, y + 7 * sy, 5, 0, 6.3); ctx.stroke(); }
  ctx.globalAlpha = clamp(t * 7, 0, 1); ctx.fillStyle = bone; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  const words = text.split(" ");
  let size = 19, lines: string[] = [];
  for (; size >= 8; size -= 1) {
    ctx.font = `${size}px ${p.display}`; lines = [""];
    for (const w of words) { const next = lines[lines.length - 1] ? `${lines[lines.length - 1]} ${w}` : w; if (ctx.measureText(next).width > 126 && lines[lines.length - 1]) lines.push(w); else lines[lines.length - 1] = next; }
    if (lines.length * size * 1.15 <= 62 && lines.every((l) => ctx.measureText(l).width <= 130)) break;
  }
  const jx = (rnd(seed, frame) - 0.5) * 0.4;
  lines.forEach((l, i) => ctx.fillText(l, 80 + jx, 50 + (i - (lines.length - 1) / 2) * size * 1.15));
  ctx.globalAlpha = 1;
}

function drawShot(ctx: CanvasRenderingContext2D, shot: Shot, index: number, t: number, sec: number, frame: number, seed: number, p: Palette) {
  if (shot.card && !shot.cast.length) { drawCard(ctx, shot.card, p, t, frame, seed); return; }
  const look = lookOf(p, shot.bg), dur = shot.ms / 1000;
  ctx.fillStyle = look.ground; ctx.fillRect(-4, -4, STAGE_W + 8, STAGE_H + 8);
  const air = ctx.createRadialGradient(80, 40, 8, 80, 50, 105);
  air.addColorStop(0, `rgba(255,250,235,${look.dark ? 0.09 : 0.3})`); air.addColorStop(1, "rgba(255,250,235,0)");
  ctx.fillStyle = air; ctx.fillRect(-4, -4, STAGE_W + 8, STAGE_H + 8);
  ctx.save();
  const stage = ctx.getTransform();
  if (shot.card) { ctx.translate(80, 0); ctx.scale(0.92, 0.92); ctx.translate(-80, 1); } // room for the caption under the feet
  // Every cut lands: the picture arrives a little close and settles. Heavy
  // things falling shake it too.
  let quake = 0;
  for (const a of shot.cast) if (a.enter?.how === "drop" && a.kind !== "fx") { const u = (t - a.enter.t) * dur - FALL; if (u > 0 && u < 0.28) quake = Math.max(quake, Math.min(2.6, a.size / 28) * (1 - u / 0.28)); }
  const cam = (c: Parameters<typeof sample>[1], r: number) => sample(shot.cam, c, t, r);
  const z = clamp(cam("s", 1), 0.4, 6) * (1 + (index ? 0.06 * Math.exp(-sec * 13) : 0));
  ctx.translate(80 + (rnd(seed, Math.floor(sec * 30)) - 0.5) * quake, 50 + Math.sin(sec * 75) * quake * 0.5);
  // Going in close must not cut the star's head off.
  let star: Actor | null = null;
  for (const a of shot.cast) if (a.kind === "worm" && a.size > 45 && a.size > (star?.size ?? 0)) star = a;
  if (star) { const top = 50 + (star.at.y + sample(star.keys, "y", t, 0) - star.size - 50 - cam("y", 0)) * z; if (z > 1.02 && top < 4) ctx.translate(0, Math.min(34, 4 - top)); }
  if (shot.fit < 1) { ctx.translate(0, 38); ctx.scale(shot.fit, shot.fit); ctx.translate(0, -38); }
  ctx.scale(z, z); ctx.rotate((cam("r", 0) * Math.PI) / 180); ctx.translate(-80 - cam("x", 0), -50 - cam("y", 0));
  let floor: (() => void) | null = null;
  if (shot.ground) {
    const g = shot.ground, fill = look.ink(g.fill) as string;
    floor = () => {
      const edge = (x: number) => g.y + (rnd(seed + index, Math.round(x / 14) + frame * 60) - 0.5) * 0.9;
      ctx.fillStyle = fill; ctx.beginPath(); ctx.moveTo(-120, g.y);
      for (let x = -120; x <= 290; x += 14) ctx.lineTo(x, edge(x));
      ctx.lineTo(290, 260); ctx.lineTo(-120, 260); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = mix(look.line(fill), fill, 0.35); ctx.lineWidth = 1; ctx.lineCap = "round"; ctx.beginPath(); ctx.moveTo(-120, edge(-120));
      for (let x = -106; x <= 290; x += 14) ctx.lineTo(x, edge(x));
      ctx.stroke();
      ctx.strokeStyle = "rgba(20,8,30,.16)"; ctx.lineWidth = 0.9; ctx.beginPath(); // a few pen marks, so the floor is a floor
      for (let i = 0; i < 11; i++) { const x = rnd(seed + index, i + 900) * 200 - 20, y = g.y + 3.5 + rnd(seed + index, i + 950) * 15; ctx.moveTo(x, y); ctx.lineTo(x + 4 + rnd(seed + index, i + 980) * 9, y); }
      ctx.stroke();
    };
  }
  const say: (() => void)[] = [], sd = seed + index * 101;
  const moment: Moment = { p, look, t, sec, dur, frame, seed: sd, gaze: null, say: (b, head, size, age) => {
    const q = { x: (head.x - stage.e) / stage.a, y: (head.y - stage.f) / stage.d };
    say.push(() => drawBalloon(ctx, b, q, size, age, p, sd + 7, frame));
  } };
  // The place stands behind the floor line, the cast on it.
  shot.cast.forEach((a, i) => { if (a.far) drawActor(ctx, a, i, moment); });
  floor?.();
  shot.cast.forEach((a, i) => { if (!a.far) drawActor(ctx, a, i, a.kind === "worm" ? { ...moment, gaze: interest(shot, a, t) } : moment); });
  ctx.restore();
  say.forEach((f) => f());
  if (shot.card) {
    ctx.fillStyle = p.roles.night; ctx.fillRect(-4, 86, STAGE_W + 8, 18);
    const size = fitText(ctx, shot.card, 9.5, p.display, 148);
    ctx.font = `${size}px ${p.display}`; ctx.fillStyle = p.roles.bone; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(shot.card, 80, 93);
  }
}

/** One shot taking over from the last. */
const TURN = 0.42;
function drawFilm(ctx: CanvasRenderingContext2D, f: Flick, ms: number, frame: number, p: Palette) {
  const { shot, index, t, into } = shotAt(f, ms), sec = into / 1000;
  const now = () => drawShot(ctx, shot, index, t, sec, frame, f.seed, p);
  if (!index || shot.cut === "cut" || sec >= TURN) { now(); return; }
  const prev = f.shots[index - 1], u = ease("io", sec / TURN);
  const old = () => drawShot(ctx, prev, index - 1, 0.999, prev.ms / 1000, frame, f.seed, p);
  if (shot.cut === "fade") { now(); ctx.save(); ctx.globalAlpha = 1 - u; old(); ctx.restore(); return; }
  if (shot.cut === "iris") {
    old(); ctx.save(); ctx.beginPath(); ctx.arc(80, 52, 102 * u, 0, 6.2832); ctx.clip(); now(); ctx.restore();
    ctx.strokeStyle = p.roles.ink; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(80, 52, 102 * u, 0, 6.2832); ctx.stroke(); return;
  }
  // The page turns: the old picture is the leaf being lifted.
  now();
  const x = 178 - 200 * u, back = 46 * Math.sin(u * Math.PI);
  ctx.save(); ctx.beginPath(); ctx.moveTo(-5, -5); ctx.lineTo(x + 9, -5); ctx.lineTo(x - 9, 105); ctx.lineTo(-5, 105); ctx.closePath(); ctx.clip(); old(); ctx.restore();
  const shade = ctx.createLinearGradient(x - back, 0, x + 12, 0); shade.addColorStop(0, "#fffaf0"); shade.addColorStop(0.7, "#eadfca"); shade.addColorStop(1, "#b9a98c");
  ctx.fillStyle = shade; ctx.strokeStyle = p.roles.ink; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x + 9, -5); ctx.lineTo(x - 9, 105); ctx.lineTo(x - 9 - back, 96); ctx.quadraticCurveTo(x - back * 0.8, 40, x + 9 - back * 0.8, -5); ctx.closePath(); ctx.fill(); ctx.stroke();
}

/** Specks and scratches, baked once: noise per pixel per frame is the single
 *  dearest thing an old-film look can do. */
let grain: HTMLCanvasElement | null = null;
function grainSheet(): HTMLCanvasElement | null {
  if (grain || typeof document === "undefined") return grain;
  const c = document.createElement("canvas"); c.width = c.height = 192;
  const g = c.getContext("2d"); if (!g) return null;
  const img = g.createImageData(192, 192);
  for (let i = 0; i < 192 * 192; i++) { const v = rnd(7, i); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v > 0.5 ? 255 : 0; img.data[i * 4 + 3] = Math.abs(v - 0.5) * 34; }
  g.putImageData(img, 0, 0);
  return (grain = c);
}

export interface PaintOptions { /** 0..1, the iris opening at the start */ open?: number; /** No grain, no weave: for a still poster. */ still?: boolean }

/** Paint the frame `ms` into the film. The canvas may be any size. */
export function paintFlick(ctx: CanvasRenderingContext2D, w: number, h: number, f: Flick, ms: number, p: Palette, opt: PaintOptions = {}) {
  const k = Math.max(w / STAGE_W, h / STAGE_H);
  const frame = Math.floor((ms / 1000) * BOIL_FPS);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1;
  ctx.save();
  const weave = opt.still ? 0 : 0.35;
  ctx.translate((w - STAGE_W * k) / 2 + (rnd(f.seed, frame) - 0.5) * weave * k, (h - STAGE_H * k) / 2 + (rnd(f.seed, frame + 500) - 0.5) * weave * k);
  ctx.scale(k, k);
  drawFilm(ctx, f, ms, frame, p);
  ctx.restore();

  const g = opt.still ? null : grainSheet();
  if (g) {
    const ox = Math.floor(rnd(f.seed, frame + 11) * 192), oy = Math.floor(rnd(f.seed, frame + 12) * 192);
    for (let x = -ox; x < w; x += 192) for (let y = -oy; y < h; y += 192) ctx.drawImage(g, x, y);
    if (rnd(f.seed, frame + 77) > 0.82) { ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.fillRect(rnd(f.seed, frame + 78) * w, 0, Math.max(1, k * 0.3), h); }
  }
  const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.42, w / 2, h / 2, Math.hypot(w, h) * 0.56);
  v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(16,4,28,.26)");
  ctx.fillStyle = v; ctx.fillRect(0, 0, w, h);

  const iris = opt.open ?? 1;
  if (iris < 1) {
    ctx.fillStyle = p.roles.night; ctx.beginPath(); ctx.rect(0, 0, w, h);
    ctx.arc(w / 2, h / 2, Math.max(0, Math.hypot(w, h) * 0.52 * iris), 0, 6.2832, true); ctx.fill();
  }
}
