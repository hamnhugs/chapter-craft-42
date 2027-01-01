// The sums behind the shelf gallery: which books stand on a bookcase and how,
// and the springs that move it. No DOM here, so all of it can be tested.

export interface ShelfBook { id: string; pages: number; seed: number }
export interface PlacedBook { id: string; face: boolean; w: number; h: number; lean: boolean }

const GAP = { face: 7, spine: 2 };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Thicker books have thicker spines; no two neighbours are quite one height. */
export function spineSize(b: ShelfBook, rowH: number): { w: number; h: number } {
  const unit = clamp(rowH / 110, 0.8, 1.35);
  return {
    w: Math.round(clamp(15 + b.pages / 32, 17, 34) * unit),
    h: Math.round(rowH * (0.76 + ((b.seed >>> 3) % 20) / 100)),
  };
}
export function faceSize(rowH: number): { w: number; h: number } {
  const h = Math.round(rowH * 0.94);
  return { w: Math.round(h * 0.78), h };
}

/**
 * Stand `books` on `rows` planks. As many as possible face outward, because a
 * cover is recognised faster than a spine; the rest stand side-on, and
 * whatever does not fit is left off (the count on the bookcase is the truth).
 * Odd rows keep their covers on the other side, so rows do not line up.
 */
export function layoutShelf(books: ShelfBook[], width: number, rows: number, rowH: number): PlacedBook[][] {
  if (books.length === 0 || width <= 0 || rows <= 0) return Array.from({ length: Math.max(0, rows) }, () => []);
  const face = faceSize(rowH);
  const perRow = Math.max(1, Math.floor((width + GAP.face) / (face.w + GAP.face)));
  const least = Math.min(books.length, rows);
  for (let faces = Math.min(books.length, perRow * rows); ; faces--) {
    const { out, left } = place(books, faces, width, rows, rowH, face);
    if (left === 0 || faces <= least) return out;
  }
}

function place(books: ShelfBook[], faces: number, width: number, rows: number, rowH: number, face: { w: number; h: number }) {
  const covers: PlacedBook[][] = Array.from({ length: rows }, () => []);
  // Every plank gets its share of covers, but one book alone on a plank
  // looks lost: a few stay together at the top.
  const perRow = Math.max(1, Math.floor((width + GAP.face) / (face.w + GAP.face)));
  const each = Math.min(perRow, Math.max(2, Math.ceil(books.length / rows)));
  for (let i = 0; i < faces; i++) {
    const r = faces === books.length ? Math.floor(i / each) : i % rows;
    covers[r].push({ id: books[i].id, face: true, ...face, lean: false });
  }
  const rest = books.slice(faces);
  const out = covers.map((cs, r) => {
    let used = cs.reduce((n, c) => n + c.w + GAP.face, 0);
    const spines: PlacedBook[] = [];
    // A thick one that will not go in the last gap lets a thinner one past.
    for (let i = 0; i < Math.min(rest.length, 8);) {
      const size = spineSize(rest[i], rowH);
      if (used + size.w > width) { i++; continue; }
      spines.push({ id: rest[i].id, face: false, ...size, lean: false });
      used += size.w + GAP.spine;
      rest.splice(i, 1);
    }
    // The last book of a loose row leans on its neighbour.
    if (spines.length > 1 && width - used > rowH * 0.3) spines[spines.length - 1].lean = true;
    return r % 2 && spines.length > 0 && !spines[spines.length - 1].lean ? [...spines, ...cs] : [...cs, ...spines];
  });
  return { out, left: rest.length };
}

/** How many planks fit a bookcase this tall. */
export const rowsFor = (insideH: number) => clamp(Math.round(insideH / 128), 1, 3);

// ── Springs ───────────────────────────────────────────────────────────────
// Described the way a designer feels them: `response` is about how long one
// swing takes (seconds), `damping` 1 settles without passing the mark and
// less than 1 passes it a little.

export interface Spring { response: number; damping: number }

/** One step of a spring from `x` at `v` px/s towards `to`. */
export function springStep(x: number, v: number, to: number, s: Spring, dt: number): { x: number; v: number } {
  const w = (2 * Math.PI) / s.response;
  // Small fixed steps: a dropped frame must not make it explode.
  for (let left = Math.min(dt, 0.064); left > 1e-6;) {
    const h = Math.min(left, 0.004);
    v += (w * w * (to - x) - 2 * s.damping * w * v) * h;
    x += v * h;
    left -= h;
  }
  return { x, v };
}

/** A spring as a CSS `linear()` easing, for animations the browser runs itself. */
export function springEasing(damping: number, samples = 28): string {
  const pts: string[] = [];
  let x = 0, v = 0;
  // Two and a half swings: settled to within a pixel for these dampings.
  const dt = 1.25 / samples;
  for (let i = 0; i <= samples; i++) {
    pts.push((i === samples ? 1 : x).toFixed(4));
    for (let k = 0; k < 20; k++) ({ x, v } = springStep(x, v, 1, { response: 0.5, damping }, dt / 20));
  }
  return `linear(${pts.join(", ")})`;
}

/** Where a throw at `v` px/s would coast to, the way a phone's own lists
 *  slow down (each millisecond keeps 99.6% of the speed). */
export const coast = (v: number, keep = 0.996) => (v / 1000) * (keep / (1 - keep));

/** Which stop to land on after letting go at `x` with `v`. A real flick always
 *  gets at least to the next one, however short it was. */
export function landOn(x: number, v: number, step: number, from: number, count: number): number {
  let i = Math.round((x + coast(v)) / step);
  if (i === from && Math.abs(v) > 250) i = from + Math.sign(v);
  return clamp(i, 0, Math.max(0, count - 1));
}
