/**
 * SVG path text → plain points, so a drawing can be redrawn with a hand-made
 * wobble, drawn on stroke by stroke, or turned into another drawing.
 *
 * Written here rather than asked of the browser (getPointAtLength) for three
 * reasons: it runs in tests and workers, it never throws on the half-right
 * paths a model writes, and nothing a model wrote ever enters the document.
 */
export type Pt = { x: number; y: number };
export interface SubPath { pts: Pt[]; closed: boolean }

const ARGC: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
const MAX_POINTS = 900;

/** Numbers as SVG writes them: "10-5", ".5.5" and "1e3" all split correctly. */
const TOKEN = /([MLHVCSQTAZmlhvcsqtaz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;

function arcPoints(p0: Pt, rxIn: number, ryIn: number, rotDeg: number, large: boolean, sweep: boolean, p1: Pt): Pt[] {
  let rx = Math.abs(rxIn), ry = Math.abs(ryIn);
  if (!rx || !ry || (p0.x === p1.x && p0.y === p1.y)) return [p1];
  const phi = (rotDeg * Math.PI) / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (p0.x - p1.x) / 2, dy = (p0.y - p1.y) / 2;
  const x1 = cos * dx + sin * dy, y1 = -sin * dx + cos * dy;
  const grow = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry);
  if (grow > 1) { rx *= Math.sqrt(grow); ry *= Math.sqrt(grow); }
  const num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1;
  const den = rx * rx * y1 * y1 + ry * ry * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / (den || 1)));
  const cx1 = (k * rx * y1) / ry, cy1 = (-k * ry * x1) / rx;
  const cx = cos * cx1 - sin * cy1 + (p0.x + p1.x) / 2, cy = sin * cx1 + cos * cy1 + (p0.y + p1.y) / 2;
  const a0 = Math.atan2((y1 - cy1) / ry, (x1 - cx1) / rx);
  let da = Math.atan2((-y1 - cy1) / ry, (-x1 - cx1) / rx) - a0;
  if (sweep && da < 0) da += Math.PI * 2;
  if (!sweep && da > 0) da -= Math.PI * 2;
  const n = Math.max(2, Math.ceil(Math.abs(da) / 0.26));
  const out: Pt[] = [];
  for (let i = 1; i <= n; i++) {
    const a = a0 + (da * i) / n, ex = rx * Math.cos(a), ey = ry * Math.sin(a);
    out.push({ x: cos * ex - sin * ey + cx, y: sin * ex + cos * ey + cy });
  }
  return out;
}

export function parsePath(d: string): SubPath[] {
  const subs: SubPath[] = [];
  let cur: SubPath | null = null;
  let pos: Pt = { x: 0, y: 0 }, start: Pt = { x: 0, y: 0 }, ctrl: Pt | null = null, lastCmd = "";
  let total = 0;
  const open = () => { if (!cur) { cur = { pts: [{ ...pos }], closed: false }; subs.push(cur); start = { ...pos }; } return cur; };
  const line = (p: Pt) => { if (total++ < MAX_POINTS) open().pts.push(p); pos = p; };
  const cubic = (a: Pt, b: Pt, c: Pt) => {
    const p = pos;
    const len = Math.hypot(a.x - p.x, a.y - p.y) + Math.hypot(b.x - a.x, b.y - a.y) + Math.hypot(c.x - b.x, c.y - b.y);
    const n = Math.min(16, Math.max(3, Math.ceil(len / 4)));
    for (let i = 1; i <= n; i++) {
      const t = i / n, u = 1 - t;
      line({
        x: u * u * u * p.x + 3 * u * u * t * a.x + 3 * u * t * t * b.x + t * t * t * c.x,
        y: u * u * u * p.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t * t * t * c.y,
      });
    }
  };
  const quad = (q: Pt, c: Pt) => {
    const p = pos;
    cubic({ x: p.x + (2 / 3) * (q.x - p.x), y: p.y + (2 / 3) * (q.y - p.y) }, { x: c.x + (2 / 3) * (q.x - c.x), y: c.y + (2 / 3) * (q.y - c.y) }, c);
  };

  const tokens = String(d).slice(0, 4000).match(TOKEN) || [];
  let i = 0, cmd = "";
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i]) && !/^[-+.\d]/.test(tokens[i])) cmd = tokens[i++];
    else if (!cmd) { i++; continue; }
    const C = cmd.toUpperCase(), rel = cmd !== C, need = ARGC[C];
    if (C === "Z") {
      if (cur) { (cur as SubPath).closed = true; pos = { ...start }; cur = null; }
      lastCmd = "Z"; cmd = "";
      continue;
    }
    const a = tokens.slice(i, i + need).map(Number);
    if (a.length < need || a.some((v) => !Number.isFinite(v))) { cmd = ""; i++; continue; }
    i += need;
    const ox = rel ? pos.x : 0, oy = rel ? pos.y : 0;
    const at = (n: number): Pt => ({ x: a[n] + ox, y: a[n + 1] + oy });
    if (C === "M") { pos = at(0); cur = null; open(); cmd = rel ? "l" : "L"; ctrl = null; }
    else if (C === "L") line(at(0));
    else if (C === "H") line({ x: a[0] + ox, y: pos.y });
    else if (C === "V") line({ x: pos.x, y: a[0] + oy });
    else if (C === "C") { const c2 = at(2); cubic(at(0), c2, at(4)); ctrl = c2; }
    else if (C === "S") {
      const c1: Pt = ctrl && /[CS]/.test(lastCmd) ? { x: 2 * pos.x - ctrl.x, y: 2 * pos.y - ctrl.y } : pos;
      const c2 = at(0); cubic(c1, c2, at(2)); ctrl = c2;
    } else if (C === "Q") { const q = at(0); quad(q, at(2)); ctrl = q; }
    else if (C === "T") {
      const q: Pt = ctrl && /[QT]/.test(lastCmd) ? { x: 2 * pos.x - ctrl.x, y: 2 * pos.y - ctrl.y } : pos;
      quad(q, at(0)); ctrl = q;
    } else if (C === "A") for (const p of arcPoints(pos, a[0], a[1], a[2], !!a[3], !!a[4], at(5))) line(p);
    lastCmd = C;
  }
  return subs.filter((s) => s.pts.length > 1);
}

export function ellipsePoints(cx: number, cy: number, rx: number, ry: number): SubPath {
  const n = Math.min(44, Math.max(14, Math.round((rx + ry) * 0.9)));
  return { closed: true, pts: Array.from({ length: n }, (_, i) => ({ x: cx + rx * Math.cos((i / n) * Math.PI * 2), y: cy + ry * Math.sin((i / n) * Math.PI * 2) })) };
}

export function rectPoints(x: number, y: number, w: number, h: number, round = 0): SubPath {
  const r = Math.min(Math.max(0, round), Math.abs(w) / 2, Math.abs(h) / 2);
  if (r < 0.5) return densify({ closed: true, pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] }, 7);
  const pts: Pt[] = [];
  const corner = (cx: number, cy: number, a0: number) => { for (let i = 0; i <= 4; i++) { const a = a0 + (i / 4) * (Math.PI / 2); pts.push({ x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) }); } };
  corner(x + w - r, y + r, -Math.PI / 2); corner(x + w - r, y + h - r, 0); corner(x + r, y + h - r, Math.PI / 2); corner(x + r, y + r, Math.PI);
  return densify({ closed: true, pts }, 7);
}

/** Long straight edges get points along them, or the hand-made wobble has
 *  nothing to move and the line looks ruled. */
export function densify(s: SubPath, step = 7): SubPath {
  const out: Pt[] = [];
  const n = s.pts.length, last = s.closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const a = s.pts[i], b = s.pts[(i + 1) % n];
    out.push(a);
    const k = Math.min(24, Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let j = 1; j < k; j++) out.push({ x: a.x + ((b.x - a.x) * j) / k, y: a.y + ((b.y - a.y) * j) / k });
  }
  if (!s.closed) out.push(s.pts[n - 1]);
  return { pts: out, closed: s.closed };
}

/** `n` points spaced evenly along the outline. Two outlines resampled to the
 *  same n can be blended point by point, which is all a morph is. */
export function resample(s: SubPath, n: number): Pt[] {
  const src = s.closed ? [...s.pts, s.pts[0]] : s.pts;
  const at: number[] = [0];
  for (let i = 1; i < src.length; i++) at.push(at[i - 1] + Math.hypot(src[i].x - src[i - 1].x, src[i].y - src[i - 1].y));
  const len = at[at.length - 1] || 1, out: Pt[] = [];
  let j = 1;
  for (let i = 0; i < n; i++) {
    const want = (len * i) / (s.closed ? n : Math.max(1, n - 1));
    while (j < at.length - 1 && at[j] < want) j++;
    const span = at[j] - at[j - 1] || 1, t = Math.min(1, Math.max(0, (want - at[j - 1]) / span));
    out.push({ x: src[j - 1].x + (src[j].x - src[j - 1].x) * t, y: src[j - 1].y + (src[j].y - src[j - 1].y) * t });
  }
  return out;
}

/** Turn a closed outline so its start sits nearest the other's: without this a
 *  morph spins through itself on the way. */
export function alignRing(from: Pt[], to: Pt[]): Pt[] {
  const n = from.length;
  let best = 0, bestCost = Infinity;
  for (let o = 0; o < n; o += Math.max(1, Math.floor(n / 24))) {
    let c = 0;
    for (let i = 0; i < n; i += 4) { const a = from[i], b = to[(i + o) % n]; c += (a.x - b.x) ** 2 + (a.y - b.y) ** 2; }
    if (c < bestCost) { bestCost = c; best = o; }
  }
  return to.map((_, i) => to[(i + best) % n]);
}

// ---- the property room ----------------------------------------------------------
/**
 * Things drawn once, well, by hand. A model is good at deciding that a wombat
 * needs a hard hat and bad at drawing one: left to its own paths every prop came
 * out as a rounded box. So it asks for a prop by name and spends its effort on
 * the joke; its own circles and paths are still there for what is not in here.
 *
 * Each is drawn 100 high, standing on (0,0), y down, as plain shapes that go
 * through the same wobbling pencil as everything else. "*" is the colour the
 * model asked for (or the first one given).
 */
export type Drawn = string | ["c", number, number, number] | ["e", number, number, number, number] | ["r", number, number, number, number, number?] | ["l", ...number[]];
/** shape, fill (null = line only), line width (0 = no line) */
export type Piece = [Drawn, string | null, number?];
export interface Prop { dflt: string; parts: Piece[]; /** Where a word can go: centre x, centre y, width, height. */ label?: [number, number, number, number]; labelInk?: string }

const WOOD = "#9a6a45", WOOD_DARK = "#6f4a33", GLASS = "#bfe0e6", STONE = "#a7a4ad";
const shelfRow = (y: number, seed: number): Piece[] => {
  const inks = ["accent", "gold", "cool", "leaf", "second", "warm", "rose", "bone"], out: Piece[] = [];
  let x = -62;
  for (let i = 0; x < 52; i++) { const w = 8 + ((seed * 7 + i * 5) % 7), h = 17 + ((seed * 3 + i * 11) % 8); out.push([["r", x, y - h, w, h, 1], inks[(seed + i * 3) % inks.length], 0.7]); x += w + 0.5; }
  out.push([["r", -66, y, 132, 4], WOOD_DARK, 0]);
  return out;
};

export const PROPS: Record<string, Prop> = {
  book: { dflt: "accent", label: [6, -62, 50, 26], labelInk: "ink", parts: [["M-34 -4 L36 -4 L38 2 L-32 2 Z", "bone", 1.1], [["r", -38, -100, 76, 97, 4], "*"], [["r", -38, -100, 13, 97, 3], "shade", 0.9], [["r", -18, -78, 48, 32, 2], "bone", 0.9]] },
  openbook: { dflt: "accent", parts: [["M-98 2 L-98 -82 L0 -72 L98 -82 L98 2 L0 10 Z", "*"], ["M0 0 C-25 -18 -65 -18 -90 -6 L-90 -92 C-65 -104 -25 -102 0 -86 Z", "bone"], ["M0 0 C25 -18 65 -18 90 -6 L90 -92 C65 -104 25 -102 0 -86 Z", "bone"],
    ["M-76 -78 C-56 -84 -34 -82 -14 -72 M-76 -60 C-56 -66 -34 -64 -14 -54 M-76 -42 C-56 -48 -34 -46 -14 -36 M14 -72 C34 -82 56 -84 76 -78 M14 -54 C34 -64 56 -66 76 -60 M14 -36 C34 -46 56 -48 76 -42", null, 0.8]] },
  stack: { dflt: "accent", parts: [[["r", -58, -26, 116, 26, 3], "cool"], [["r", -48, -50, 104, 24, 3], "*"], [["r", -60, -75, 106, 25, 3], "gold"], [["r", -44, -100, 92, 25, 3], "leaf"], [["l", -44, -6, -44, -20, -30, -20, -30, -6], null, 0.8], [["l", 42, -32, 42, -44], null, 0.8], [["l", 32, -56, 32, -69], null, 0.8]] },
  page: { dflt: "bone", label: [0, -56, 60, 50], labelInk: "ink", parts: [["M-38 0 L-38 -100 L20 -100 L40 -80 L40 0 Z", "*"], ["M20 -100 L20 -80 L40 -80 Z", "shade", 1]] },
  letter: { dflt: "bone", parts: [[["r", -72, -100, 144, 100, 4], "*"], [["l", -72, -98, 0, -42, 72, -98], null], [["c", 0, -42, 12], "blood", 1]] },
  sign: { dflt: "bone", label: [0, -72, 96, 42], labelInk: "ink", parts: [[["r", -6, -56, 12, 58, 2], WOOD], [["r", -58, -100, 116, 54, 4], "*"]] },
  lamp: { dflt: "gold", parts: [["M-60 0 L-26 -44 L26 -44 L60 0 Z", "#fff1b8", 0], [["e", 0, -3, 26, 5], WOOD_DARK], [["l", 0, -5, 0, -58], null, 2.6], ["M-38 -54 L-20 -100 L20 -100 L38 -54 Z", "*"]] },
  streetlamp: { dflt: "#fff1b8", parts: [["M-46 0 L-9 -84 L9 -84 L46 0 Z", "#ffe9a0", 0], [["l", 0, 0, 0, -82], null, 2.8], [["r", -10, -3, 20, 4, 1], "ink", 1], ["M-9 -82 L-12 -96 L12 -96 L9 -82 Z", "*"], ["M-14 -96 L0 -104 L14 -96 Z", "ink", 1]] },
  candle: { dflt: "bone", parts: [["M0 -102 C12 -84 12 -72 0 -70 C-12 -72 -12 -84 0 -102 Z", "gold", 1], ["M0 -90 C5 -82 5 -74 0 -72 C-5 -74 -5 -82 0 -90 Z", "warm", 0], [["l", 0, -70, 0, -62], null, 1], ["M-14 -8 L-14 -60 C-10 -66 -6 -56 0 -60 C6 -66 8 -56 14 -62 L14 -8 Z", "*"], [["e", 0, -6, 32, 7], "gold"]] },
  door: { dflt: "accent", label: [0, -84, 34, 12], labelInk: "bone", parts: [[["r", -34, -100, 68, 102, 3], WOOD_DARK], [["r", -27, -94, 54, 95, 2], "*"], [["r", -18, -76, 36, 28, 1], null, 0.9], [["r", -18, -40, 36, 30, 1], null, 0.9], [["c", 19, -44, 3.6], "gold", 0.9]] },
  opendoor: { dflt: "accent", parts: [[["r", -34, -100, 68, 102, 3], WOOD_DARK], [["r", -27, -94, 54, 95, 2], "#ffe9a0", 1], ["M-27 0 L27 0 L78 16 L-10 16 Z", "#ffe9a0", 0], ["M-27 -94 L-62 -104 L-62 12 L-27 0 Z", "*"], [["c", -54, -42, 3.4], "gold", 0.9]] },
  window: { dflt: "#22305c", parts: [[["r", -44, -100, 88, 96, 3], "bone"], [["r", -37, -93, 74, 82, 1], "*", 1], [["c", 16, -70, 9], "#fff1b8", 0], [["l", 0, -93, 0, -11], null, 2], [["l", -37, -52, 37, -52], null, 2], [["r", -50, -7, 100, 8, 2], "bone"]] },
  bed: { dflt: "cool", parts: [[["r", -104, -100, 14, 102, 5], WOOD], [["r", 92, -58, 12, 60, 4], WOOD], [["r", -94, -36, 190, 24, 4], "bone"], ["M-90 -38 C-92 -62 -46 -64 -42 -40 Z", "bone"], ["M-44 -38 C-20 -66 60 -62 94 -44 L94 -12 L-48 -12 Z", "*"], ["M-44 -38 L-30 -36 L-36 -12 L-48 -12 Z", "bone", 1]] },
  armchair: { dflt: "blood", parts: [["M-40 -30 C-52 -104 52 -104 40 -30 Z", "*"], [["r", -42, -42, 84, 28, 6], "*"], ["M-64 -6 L-64 -46 C-64 -62 -38 -62 -38 -46 L-38 -6 Z", "*"], ["M64 -6 L64 -46 C64 -62 38 -62 38 -46 L38 -6 Z", "*"], [["l", -54, -5, -56, 2], null, 2.4], [["l", 54, -5, 56, 2], null, 2.4]] },
  desk: { dflt: WOOD, parts: [[["r", -96, -92, 20, 94, 1], WOOD_DARK], [["r", 76, -92, 20, 94, 1], WOOD_DARK], [["r", -110, -100, 220, 16, 3], "*"]] },
  mirror: { dflt: "gold", parts: [[["l", -24, -8, -34, 2], null, 2.4], [["l", 24, -8, 34, 2], null, 2.4], [["e", 0, -54, 38, 47], "*"], [["e", 0, -54, 30, 39], GLASS, 1], [["l", -14, -74, -2, -84], null, 0.9], [["l", -16, -60, 8, -80], null, 0.9]] },
  clock: { dflt: "bone", parts: [[["c", 0, -50, 50], "gold"], [["c", 0, -50, 41], "*", 1], [["l", 0, -50, 0, -80], null, 2.4], [["l", 0, -50, 20, -42], null, 2.4], [["l", 0, -88, 0, -84], null, 1.4], [["l", 38, -50, 34, -50], null, 1.4], [["l", 0, -12, 0, -16], null, 1.4], [["l", -38, -50, -34, -50], null, 1.4]] },
  cup: { dflt: "accent", parts: [["M42 -58 C76 -62 74 -18 36 -22", null, 2.6], ["M-46 -68 L46 -68 C44 -24 34 0 18 0 L-18 0 C-34 0 -44 -24 -46 -68 Z", "*"], [["e", 0, -68, 46, 8], WOOD_DARK, 1.1], ["M-14 -82 C-24 -90 -4 -94 -14 -104 M12 -82 C2 -90 22 -94 12 -104", null, 1]] },
  box: { dflt: "#c99a63", label: [0, -32, 90, 30], labelInk: "ink", parts: [["M-62 -66 L-94 -90 L-36 -98 L0 -74 Z", "*"], ["M62 -66 L94 -90 L36 -98 L0 -74 Z", "*"], [["r", -62, -66, 124, 66, 1], "*"]] },
  cube: { dflt: "warm", parts: [["M-50 -72 L-22 -100 L62 -100 L36 -72 Z", "*"], ["M36 -72 L62 -100 L62 -26 L36 0 Z", "shade"], [["r", -50, -72, 86, 72], "*"]] },
  coin: { dflt: "gold", label: [0, -50, 56, 30], labelInk: "ink", parts: [[["c", 0, -50, 50], "*"], [["c", 0, -50, 39], null, 0.9]] },
  ladder: { dflt: WOOD, parts: [[["r", -24, -100, 6, 102, 1], "*", 1], [["r", 18, -100, 6, 102, 1], "*", 1], ...[-86, -68, -50, -32, -14].map((y): Piece => [["r", -20, y, 40, 5, 1], "*", 1])] },
  balloon: { dflt: "blood", parts: [["M0 -46 C-6 -32 8 -20 0 0", null, 0.9], ["M0 -48 C-34 -60 -32 -100 0 -100 C32 -100 34 -60 0 -48 Z", "*"], ["M-5 -44 L0 -50 L5 -44 Z", "*", 0.9], ["M-14 -86 C-18 -82 -18 -76 -16 -72", null, 1]] },
  bulb: { dflt: "gold", parts: [["M-16 -26 C-18 -46 -38 -50 -34 -74 C-30 -106 30 -106 34 -74 C38 -50 18 -46 16 -26 Z", "*"], ["M-9 -28 L-12 -60 L-4 -52 L0 -62 L4 -52 L12 -60 L9 -28", null, 0.9], [["r", -14, -26, 28, 20, 3], "shade"], [["l", -14, -16, 14, -18], null, 0.9], [["r", -7, -7, 14, 7, 2], "ink", 0.8]] },
  ship: { dflt: WOOD, parts: [[["l", -4, -24, -4, -102], null, 2.2], ["M0 -96 C34 -86 40 -54 34 -36 L0 -34 Z", "bone"], ["M-9 -88 C-38 -78 -44 -52 -42 -36 L-9 -34 Z", "bone"], ["M-4 -102 L18 -97 L-4 -91 Z", "blood", 0.9], ["M-66 -30 L70 -30 C66 -8 50 0 34 0 L-36 0 C-52 0 -62 -12 -66 -30 Z", "*"], [["l", -58, -18, 62, -18], null, 0.9]] },
  rocket: { dflt: "accent", parts: [["M-13 -18 C-16 -4 -6 2 0 8 C6 2 16 -4 13 -18 Z", "gold", 1], ["M-20 -44 L-40 -14 L-18 -20 Z", "*"], ["M20 -44 L40 -14 L18 -20 Z", "*"], ["M-19 -18 C-28 -56 -18 -84 0 -100 C18 -84 28 -56 19 -18 Z", "bone"], ["M-14 -80 C-10 -90 -4 -96 0 -100 C4 -96 10 -90 14 -80 Z", "*"], [["c", 0, -58, 9], GLASS]] },
  house: { dflt: "bone", parts: [[["r", 20, -94, 12, 30, 1], STONE], [["r", -46, -58, 92, 60, 1], "*"], ["M-58 -54 L0 -100 L58 -54 Z", "blood"], [["r", -10, -32, 20, 34, 1], WOOD], [["r", -36, -42, 17, 17, 1], "#ffe9a0", 1], [["r", 19, -42, 17, 17, 1], "#ffe9a0", 1]] },
  castle: { dflt: STONE, parts: [["M-30 2 L-30 -60 L-20 -60 L-20 -52 L-8 -52 L-8 -60 L8 -60 L8 -52 L20 -52 L20 -60 L30 -60 L30 2 Z", "*"], [["r", -56, -74, 27, 76, 1], "*"], [["r", 29, -74, 27, 76, 1], "*"], ["M-60 -72 L-42 -102 L-25 -72 Z", "second"], ["M60 -72 L42 -102 L25 -72 Z", "second"], ["M-10 2 L-10 -20 C-10 -34 10 -34 10 -20 L10 2 Z", "ink", 0.9], [["r", -45, -58, 6, 12, 2], "#ffe9a0", 0.8], [["r", 39, -58, 6, 12, 2], "#ffe9a0", 0.8]] },
  grave: { dflt: STONE, label: [0, -60, 52, 26], labelInk: "ink", parts: [["M-36 0 L-36 -66 C-36 -112 36 -112 36 -66 L36 0 Z", "*"], ["M-44 2 C-34 -12 -28 0 -18 -8 C-10 2 2 -10 12 -2 C22 -12 32 0 44 2 Z", "leaf", 1]] },
  ghost: { dflt: "bone", parts: [["M-36 -2 C-40 -60 -34 -100 0 -100 C34 -100 40 -60 36 -2 C28 -14 22 -14 14 -2 C6 -14 -4 -14 -12 -2 C-20 -14 -28 -14 -36 -2 Z", "*"], [["e", -11, -68, 4.5, 8], "ink", 0], [["e", 12, -68, 4.5, 8], "ink", 0], [["e", 1, -48, 5, 7], "ink", 0]] },
  tree: { dflt: "leaf", parts: [["M-9 2 C-5 -20 -7 -34 -8 -46 L8 -46 C7 -34 5 -20 11 2 Z", WOOD], ["M-12 -36 C-46 -32 -50 -62 -32 -68 C-34 -92 -8 -106 6 -94 C28 -104 44 -84 36 -68 C52 -58 42 -32 14 -38 C6 -32 -4 -32 -12 -36 Z", "*"]] },
  baretree: { dflt: "ink", parts: [["M-7 2 C-3 -26 -6 -40 -4 -56 L-26 -84 L-22 -86 L-8 -70 L-12 -98 L-8 -98 L0 -68 L16 -94 L20 -92 L8 -58 L30 -74 L32 -70 L7 -46 C5 -28 6 -12 10 2 Z", "*", 0.6]] },
  hill: { dflt: "leaf", parts: [["M-170 4 C-100 -6 -60 -100 0 -100 C60 -100 100 -6 170 4 Z", "*"]] },
  mountain: { dflt: STONE, parts: [["M-92 2 L-36 -62 L-24 -52 L2 -100 L40 -40 L52 -50 L96 2 Z", "*"], ["M-15 -69 L2 -100 L21 -69 L12 -74 L4 -62 L-5 -74 Z", "bone", 1]] },
  boulder: { dflt: STONE, parts: [["M-48 -30 C-58 -66 -30 -100 4 -99 C40 -98 56 -64 50 -34 C44 -4 20 1 -6 0 C-30 0 -42 -10 -48 -30 Z", "*"], ["M-20 -74 L-8 -62 L-16 -48 M18 -32 L28 -42 L36 -36", null, 1]] },
  cloud: { dflt: "bone", parts: [["M-78 -8 C-112 -14 -104 -60 -68 -54 C-66 -92 -18 -108 4 -76 C30 -98 72 -78 64 -48 C104 -52 108 -8 76 -6 C40 2 -40 2 -78 -8 Z", "*"]] },
  sun: { dflt: "gold", parts: [...Array.from({ length: 10 }, (_, i): Piece => { const a = (i / 10) * 6.283, c = Math.cos(a), s = Math.sin(a); return [["l", c * 37, s * 37 - 50, c * 50, s * 50 - 50], null, 2.4]; }), [["c", 0, -50, 30], "*"]] },
  moon: { dflt: "#fff1b8", parts: [["M14 -100 C-62 -96 -62 -4 14 0 C32 1 44 -8 48 -16 C2 -14 -14 -78 34 -90 C28 -98 22 -100 14 -100 Z", "*"]] },
  fullmoon: { dflt: "#fff1b8", parts: [[["c", 0, -50, 50], "*"], [["c", -16, -66, 9], "#eadb98", 0], [["c", 18, -40, 12], "#eadb98", 0], [["c", -14, -28, 6], "#eadb98", 0]] },
  earth: { dflt: "sky", parts: [[["c", 0, -50, 50], "*"], ["M-38 -74 C-20 -96 4 -92 -2 -76 C-4 -64 -20 -66 -18 -52 C-26 -40 -44 -48 -44 -58 Z", "leaf", 1], ["M10 -44 C24 -58 44 -50 42 -36 C36 -14 20 -6 16 -16 C18 -28 4 -32 10 -44 Z", "leaf", 1]] },
  planet: { dflt: "warm", parts: [[["c", 0, -50, 38], "*"], ["M-34 -62 C-10 -52 14 -52 36 -62 M-34 -40 C-10 -32 16 -32 36 -42", null, 0.9], ["M-36 -56 C-80 -28 -50 -22 0 -42 C50 -62 84 -86 34 -70", null, 2.4]] },
  star: { dflt: "gold", parts: [["M0 -102 L14 -67 L51 -64 L23 -40 L32 -3 L0 -23 L-32 -3 L-23 -40 L-51 -64 L-14 -67 Z", "*"]] },
  heart: { dflt: "blood", parts: [["M0 0 C-76 -46 -58 -102 -26 -100 C-10 -99 -2 -88 0 -78 C2 -88 10 -99 26 -100 C58 -102 76 -46 0 0 Z", "*"]] },
  crown: { dflt: "gold", parts: [["M-62 0 L-74 -84 L-34 -46 L0 -100 L34 -46 L74 -84 L62 0 Z", "*"], [["c", 0, -22, 9], "blood", 1], [["c", -36, -20, 6], "cool", 1], [["c", 36, -20, 6], "cool", 1]] },
  trophy: { dflt: "gold", parts: [["M-34 -86 C-72 -90 -62 -46 -24 -50 M34 -86 C72 -90 62 -46 24 -50", null, 2.4], ["M-36 -100 L36 -100 C36 -60 20 -44 6 -40 L8 -18 L-8 -18 L-6 -40 C-20 -44 -36 -60 -36 -100 Z", "*"], [["r", -24, -19, 48, 19, 2], WOOD_DARK]] },
  whale: { dflt: "#6f8fa8", parts: [["M86 -44 C104 -50 112 -70 102 -92 C118 -92 128 -84 132 -72 C140 -84 152 -88 164 -82 C158 -58 138 -36 104 -26 Z", "*"], ["M-120 -44 C-122 -96 -70 -102 -26 -98 C30 -94 64 -70 96 -48 L106 -26 C70 -4 20 2 -40 0 C-92 -2 -118 -14 -120 -44 Z", "*"], ["M-118 -30 C-80 -18 -50 -20 -34 -28 C-44 -4 -66 0 -84 -5 C-106 -10 -116 -18 -118 -30 Z", "bone", 1], [["c", -46, -46, 4.5], "ink", 0], ["M-20 -18 C-14 2 6 14 20 10 C18 -4 10 -16 4 -20 Z", "*", 1.2]] },
  fish: { dflt: "warm", parts: [["M52 -50 L96 -90 C88 -62 88 -38 96 -10 Z", "*"], ["M-84 -50 C-58 -100 20 -102 62 -50 C20 2 -58 0 -84 -50 Z", "*"], [["c", -50, -58, 6], "ink", 0], ["M-28 -80 C-16 -62 -16 -38 -28 -20", null, 1]] },
  bird: { dflt: "cool", parts: [["M-6 -6 L-10 2 M10 -6 L12 2", null, 1.4], ["M44 -40 L92 -56 L84 -28 Z", "*"], ["M-56 -62 C-50 -102 -4 -106 8 -74 C44 -76 66 -50 56 -30 C44 -2 -18 -2 -34 -26 C-42 -38 -40 -50 -56 -62 Z", "*"], ["M-52 -78 L-78 -66 L-50 -62 Z", "gold", 1], [["c", -28, -78, 4.5], "ink", 0], ["M2 -48 C20 -56 42 -48 44 -36 C30 -24 8 -26 2 -48 Z", "shade", 1]] },
  cat: { dflt: "#4a4658", parts: [["M34 -10 C78 -6 80 -52 60 -60", null, 4], ["M-32 0 C-40 -40 -22 -56 -4 -56 C22 -56 42 -34 38 0 Z", "*"], ["M-40 -66 L-42 -102 L-22 -90 L4 -90 L22 -102 L22 -66 C18 -42 -34 -42 -40 -66 Z", "*"], [["e", -22, -70, 4, 6], "gold", 0], [["e", 4, -70, 4, 6], "gold", 0]] },
  telescope: { dflt: "gold", parts: [[["l", 0, -46, -30, 2], null, 2.2], [["l", 0, -46, 30, 2], null, 2.2], [["l", 0, -46, 0, 2], null, 2.2], ["M-54 -26 L-46 -12 L10 -40 L4 -54 Z", "shade"], ["M-2 -58 L10 -34 L78 -74 L64 -104 Z", "*"]] },
  magnifier: { dflt: GLASS, parts: [["M26 -34 L54 -4 L46 4 L18 -26 Z", WOOD], [["c", -4, -62, 38], "gold"], [["c", -4, -62, 30], "*", 1], ["M-22 -72 C-18 -82 -10 -86 -2 -86", null, 1]] },
  quill: { dflt: "bone", parts: [["M-28 2 C-10 -34 14 -76 52 -102 C50 -60 28 -32 -8 -24 Z", "*"], ["M-30 4 C-8 -32 18 -66 44 -92", null, 1]] },
  key: { dflt: "gold", parts: [[["r", -6, -60, 12, 60, 1], "*"], [["r", 4, -14, 20, 10, 1], "*", 1], [["r", 4, -30, 14, 10, 1], "*", 1], [["c", 0, -76, 24], "*"], [["c", 0, -78, 10], "shade", 1]] },
  umbrella: { dflt: "accent", parts: [["M0 -96 L0 -8 C0 6 -16 4 -16 -8", null, 2.4], ["M-70 -46 C-66 -116 66 -116 70 -46 C58 -58 46 -58 36 -46 C26 -58 12 -58 0 -46 C-12 -58 -26 -58 -36 -46 C-46 -58 -58 -58 -70 -46 Z", "*"]] },
  flag: { dflt: "accent", label: [32, -80, 54, 26], labelInk: "bone", parts: [[["l", 0, 2, 0, -102], null, 2.4], ["M0 -100 C22 -110 40 -90 66 -100 L66 -60 C40 -50 22 -70 0 -60 Z", "*"]] },
  egg: { dflt: "bone", parts: [["M0 0 C-44 0 -42 -52 -28 -76 C-14 -106 14 -106 28 -76 C42 -52 44 0 0 0 Z", "*"]] },
  easel: { dflt: "bone", label: [0, -62, 100, 50], labelInk: "ink", parts: [[["l", -30, -24, -44, 2], null, 2.4], [["l", 30, -24, 44, 2], null, 2.4], [["r", -66, -102, 132, 80, 2], "*"]] },
  shelf: { dflt: WOOD, parts: [[["r", -72, -102, 144, 104, 2], "*"], [["r", -66, -97, 132, 94], "#4c3226", 0], ...shelfRow(-70, 1), ...shelfRow(-38, 4), ...shelfRow(-6, 2)] },
  tower: { dflt: "#3a3560", parts: [[["r", -24, -100, 48, 102], "*", 0.8], ...[-88, -70, -52, -34, -16].flatMap((y, i): Piece[] => [[["r", -15, y, 10, 9], i % 3 ? "#ffe08a" : "#57508a", 0], [["r", 5, y, 10, 9], i % 2 ? "#57508a" : "#ffe08a", 0]])] },
  cactus: { dflt: "leaf", parts: [["M-9 2 L-9 -24 L-22 -24 C-34 -26 -34 -40 -33 -58 C-32 -66 -22 -66 -21 -58 L-21 -36 L-9 -36 L-9 -88 C-8 -104 8 -104 9 -88 L9 -48 L20 -48 L20 -70 C21 -78 31 -78 32 -70 C33 -50 33 -38 22 -36 L9 -36 L9 2 Z", "*"]] },
  pine: { dflt: "#2f6b55", parts: [[["r", -5, -14, 10, 16], WOOD], ["M0 -102 L20 -66 L12 -68 L28 -38 L18 -40 L36 -10 L-36 -10 L-18 -40 L-28 -38 L-12 -68 L-20 -66 Z", "*"]] },
  curtain: { dflt: "blood", parts: [["M-50 2 C-46 -34 -52 -66 -50 -102 L50 -102 C30 -70 6 -40 -8 2 Z", "*"], ["M-34 -2 C-30 -40 -28 -70 -20 -100 M-20 -2 C-10 -40 2 -72 16 -100", null, 1]] },
  picture: { dflt: "sky", parts: [[["r", -58, -100, 116, 92, 2], "gold"], [["r", -48, -90, 96, 72, 1], "*", 1], ["M-48 -18 C-26 -56 -8 -40 6 -30 C20 -54 34 -44 48 -34 L48 -18 Z", "leaf", 1]] },
};

/** What Bookworm can put on. Drawn round a head 10 wide each way at (0,0), up = -y. */
export const WEARS: Record<string, Piece[]> = {
  tophat: [["M-5.6 -8 L-6.6 -22 L6.6 -22 L5.6 -8 Z", "#2b2836", 1.1], ["M-5.8 -10 L-6 -13 L6 -13 L5.8 -10 Z", "blood", 0], [["e", 0, -8, 10.5, 1.9], "#2b2836", 1.1]],
  crown: [["M-7 -6.5 L-8.6 -17 L-3.8 -12 L0 -19.5 L3.8 -12 L8.6 -17 L7 -6.5 Z", "gold", 1.1], [["c", 0, -9.5, 1.3], "blood", 0]],
  nightcap: [["M-9.4 -5 C-9 -19 4 -22 13 -15 C18 -11 18 -4 16.5 1 C14 -5 11 -8 9.4 -5 Z", "cool", 1.1], [["r", -10.4, -8, 20.8, 4.4, 2], "bone", 1.1], [["c", 16.5, 2.5, 2.8], "bone", 1.1]],
  hardhat: [["M-9.4 -5.5 C-9.4 -19 9.4 -19 9.4 -5.5 Z", "gold", 1.1], ["M-2.6 -7 L-2.6 -16.5 L2.6 -16.5 L2.6 -7", null, 0.8], [["r", -12, -7.6, 24, 2.8, 1.3], "gold", 1.1]],
  detective: [["M-9 -6 C-10 -18 10 -18 9 -6 Z", "#a9825a", 1.1], ["M-9 -8 C-15 -7 -17 -4 -16 -2.5 C-12 -3 -9 -4 -7 -6 Z", "#a9825a", 1.1], ["M9 -8 C15 -7 17 -4 16 -2.5 C12 -3 9 -4 7 -6 Z", "#a9825a", 1.1], ["M-8 -11 L8 -11 M-3 -15 L-3 -6 M3 -15 L3 -6", null, 0.6]],
  wizard: [["M-8 -7 C-3 -14 -3 -24 7 -30 C5 -21 6 -13 8.4 -7 Z", "#4a3f8f", 1.1], ["M0 -19.5 l1 2.2 2.3 .2 -1.8 1.5 .6 2.3 -2.1 -1.2 -2.1 1.2 .6 -2.3 -1.8 -1.5 2.3 -.2 Z", "gold", 0], [["e", 0, -7, 12, 2], "#4a3f8f", 1.1]],
  party: [["M-6.4 -7 L0 -24 L6.4 -7 Z", "rose", 1.1], ["M-4.6 -12 L4 -14 M-3 -16.5 L2.6 -18", null, 0.9], [["c", 0, -24.5, 2.4], "gold", 1]],
  halo: [[["e", 0, -15.5, 8, 2.4], null, 1.6]],
  chef: [["M-7 -12 C-15 -16 -9 -25 -3.4 -21 C0 -27 7 -25 6 -20 C14 -22 13 -12 7 -12 Z", "bone", 1.1], [["r", -7.4, -13, 14.8, 7, 1], "bone", 1.1]],
  pirate: [["M-15 -7 C-10 -11 -8 -19 0 -19 C8 -19 10 -11 15 -7 C6 -10 -6 -10 -15 -7 Z", "#2b2836", 1.1], [["c", 0, -14, 2], "bone", 0], ["M-3 -11 L3 -13 M-3 -13 L3 -11", "bone", 0]],
  graduate: [["M-6.5 -5.5 L-6.5 -10 L6.5 -10 L6.5 -5.5 Z", "#2b2836", 1], ["M0 -16 L13 -11 L0 -6.5 L-13 -11 Z", "#2b2836", 1.1], ["M0 -11 L10 -9 L10.5 -2", null, 0.9], [["c", 10.6, -1.4, 1.5], "gold", 0]],
  helmet: [[["c", 0, -2, 15.5], "glass", 1.4], ["M-9 -9 C-7 -12 -4 -14 -1 -14", null, 1.2], [["r", -9, 11, 18, 4.4, 2], "bone", 1.1]],
  scarf: [["M5 9 L10 24 L4 25 L1.5 10 Z", "blood", 1.1], [["r", -8.4, 7.4, 16.8, 5.4, 2.6], "blood", 1.1]],
  bowtie: [["M0 11 L-7.5 7 L-7.5 15.5 Z", "blood", 1.1], ["M0 11 L7.5 7 L7.5 15.5 Z", "blood", 1.1], [["c", 0, 11.2, 1.8], "blood", 1]],
  moustache: [["M0 2.4 C-2 .6 -5 1.4 -6.4 3.4 C-7.6 4.6 -9.4 4.4 -10 3 C-10.4 7 -4 8 0 4.4 C4 8 10.4 7 10 3 C9.4 4.4 7.6 4.6 6.4 3.4 C5 1.4 2 .6 0 2.4 Z", "#2b2836", 0.4]],
  plaster: [["M-8 -7 L-5.6 -9 L2 -2 L-.4 0 Z", "#f1cfa8", 0.9], ["M-1 -9 L1 -7 L-6.6 0 L-8.4 -2 Z", "#f1cfa8", 0.9]],
};

/** A piece as outlines, `k` times the size it was drawn at. */
export function outlineOfPiece(d: Drawn, k: number): SubPath[] {
  const subs = typeof d === "string" ? parsePath(d)
    : d[0] === "c" ? [ellipsePoints(d[1], d[2], d[3], d[3])]
    : d[0] === "e" ? [ellipsePoints(d[1], d[2], d[3], d[4])]
    : d[0] === "r" ? [rectPoints(d[1], d[2], d[3], d[4], d[5] ?? 0)]
    : [{ closed: false, pts: pairs(d.slice(1) as number[]) }];
  // Scaled first, filled in with points after: the pencil's wobble is a size on
  // the stage, so a small thing must not be crowded with points.
  return subs.map((s) => densify({ closed: s.closed, pts: s.pts.map((p) => ({ x: p.x * k, y: p.y * k })) }));
}
function pairs(l: number[]): Pt[] { const out: Pt[] = []; for (let i = 0; i + 1 < l.length; i += 2) out.push({ x: l[i], y: l[i + 1] }); return out; }

/**
 * Places. A plain colour behind a worm is an icon; three faint shapes behind it
 * is somewhere. Far things are [prop, x, floor y, height, colour?];
 * a height below nought is the same thing seen in a mirror.
 */
export interface Place { bg: string; floor: string | null; y: number; far: [string, number, number, number, string?][]; air?: { fx: string; n: number; at?: [number, number]; fill?: string } }
export const PLACES: Record<string, Place> = {
  room: { bg: "#f0dcc0", floor: "#b98a63", y: 84, far: [["window", 128, 62, 44], ["picture", 30, 42, 22]] },
  library: { bg: "#d9b98c", floor: "#8a5f43", y: 84, far: [["shelf", 24, 84, 78], ["shelf", 136, 84, 78], ["lamp", 80, 30, 16]] },
  bedroom: { bg: "#3a3f6b", floor: "#5a4663", y: 84, far: [["window", 122, 60, 46, "#141b3d"], ["picture", 34, 44, 22, "rose"]], air: { fx: "dust", n: 8 } },
  hills: { bg: "#bfe3ea", floor: "#8fbf6a", y: 84, far: [["sun", 132, 42, 30], ["cloud", 42, 30, 15], ["hill", 30, 86, 34, "#a9d08a"], ["hill", 130, 86, 24, "#9cc97c"]] },
  mountain: { bg: "#f3cfa6", floor: "#8d7a86", y: 84, far: [["sun", 120, 44, 28, "#ffe3a1"], ["mountain", 36, 86, 52, "#b79aa6"], ["mountain", 120, 86, 36, "#c6a9ae"]] },
  sea: { bg: "#a9dbe4", floor: "#3d8fb0", y: 66, far: [["cloud", 34, 26, 14], ["sun", 130, 34, 24]] },
  deep: { bg: "#14506f", floor: "#2b3f58", y: 90, far: [["fish", 132, 36, 9, "#3f88a0"], ["fish", 30, 58, 7, "#3f88a0"]], air: { fx: "bubbles", n: 14, at: [80, 84], fill: "#9fd8e6" } },
  space: { bg: "#161636", floor: null, y: 84, far: [["planet", 136, 36, 20, "#7a5fa8"]], air: { fx: "stars", n: 26 } },
  moonbase: { bg: "#161636", floor: "#b9b6c9", y: 82, far: [["earth", 126, 42, 28]], air: { fx: "stars", n: 20 } },
  city: { bg: "#e58f6f", floor: "#4b3d5e", y: 86, far: [["tower", 14, 86, 52], ["tower", 40, 86, 68], ["tower", 108, 86, 46], ["tower", 130, 86, 74], ["tower", 152, 86, 56], ["moon", 80, 30, 18]] },
  graveyard: { bg: "#26304f", floor: "#37503f", y: 84, far: [["fullmoon", 122, 50, 36], ["baretree", 20, 86, 62, "#141a30"], ["grave", 52, 85, 20], ["grave", 140, 85, 24]], air: { fx: "stars", n: 8 } },
  stage: { bg: "#4a1f35", floor: "#a8703f", y: 84, far: [["curtain", 16, 86, 90], ["curtain", 144, 86, -90]], air: { fx: "spot", n: 1, at: [80, 86] } },
  desert: { bg: "#f6c98b", floor: "#dd9a5a", y: 84, far: [["sun", 120, 50, 34, "#ffefb5"], ["hill", 40, 88, 22, "#e8ad6c"], ["cactus", 142, 85, 30]] },
  forest: { bg: "#bcd6b4", floor: "#5f8a58", y: 84, far: [["tree", 18, 86, 74], ["tree", 54, 85, 50, "#8fb98a"], ["tree", 142, 86, 80], ["tree", 110, 85, 46, "#8fb98a"]] },
  snow: { bg: "#c9d8ea", floor: "#f4f6fb", y: 84, far: [["pine", 22, 86, 58], ["pine", 46, 85, 36], ["pine", 140, 86, 66]], air: { fx: "snow", n: 26 } },
  class: { bg: "#e7d9b8", floor: "#a97d58", y: 86, far: [["easel", 112, 70, 50, "#3d5a4c"]] },
};
