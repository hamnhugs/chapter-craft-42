// Desolate Lab — the room's one law, as pure functions (DesolateLabRoom.tsx
// is the canvas that obeys them; src/test/desolateLabRoom.test.ts holds them
// to their word).
//
// The law is DUST. Annex 07 has been unattended for four years and a film of
// it lies on everything. The reader's hand wipes it off as it goes; what is
// wiped hangs in the air a moment, and settles again once the hand is still.

export type RGB = [number, number, number];

/**
 * The dust budget. Dust lies OVER the text, so every number here is a
 * promise about legibility, and the test composites them over the theme's
 * tokens to check it.
 *
 *  - `color`   bone-grey, a touch warm — the one thing in the annex that is
 *              not a designed grey.
 *  - `film`    the most dust any neighbourhood of the settled layer holds:
 *              alpha averaged over a BLOCK-wide square, about an x-height.
 *              Single flecks inside it are far brighter; the mean is what
 *              a word is read through.
 *  - `rim`     the most a wipe can pile up beside itself, on top of the film.
 *  - `peak`    film + rim: the thickest dust the canvas can ever show. The
 *              theme's tightest text pair (signal red on a panel, 4.76:1; 4.52:1 under it)
 *              still clears 4.5:1 under it.
 *  - `thick`   `?room=thick`, for looking at the grain. Not legible, not
 *              shipped as a state anyone reaches.
 */
export const DUST = {
  color: [207, 202, 192] as RGB,
  film: 0.028,
  rim: 0.008,
  peak: 0.036,
  thick: 0.3,
} as const;

/**
 * Steel — the theme's secondary ink — as the room re-issues it. The skin's
 * #8e9192 sits at 4.52:1 on a raised plate with nothing over it: no room for
 * so much as a fingerprint. Under dust it is lifted to this, which pays for
 * the peak film on every surface it is used on (desolate-lab-room.css sets
 * the same value; the test reads the stylesheet to make sure).
 */
export const STEEL_UNDER_DUST = "#a0a3a4";
export const STEEL_UNDER_DUST_HSL = "195 2% 64%";

/** Side of the square dust tile, canvas px. A power of two so it wraps. */
export const TILE = 512;
/** The width of a neighbourhood the budget is kept over: about an x-height. */
export const BLOCK = 12;

/** The haze's share of the film: its thickest drift, before grain. */
const HAZE = 0.006;

/** Deterministic PRNG (mulberry32) — the same dust on every load and in every test. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * One tile of settled dust, as per-pixel ALPHA (0..1) at the film budget.
 *
 * Dust on a dark screen is not a fog. It is three things, and the tile is
 * the three of them:
 *   HAZE   — a film so thin it is nearly not there, lying in soft drifts
 *            (tileable value noise) with a fine grain to it;
 *   FLECKS — discrete specks, a pixel or two across, far brighter than the
 *            haze and far apart;
 *   LINT   — the odd short fibre, curved, a pixel wide.
 * The flecks and lint are what make it read as dust, and what visibly goes
 * when a finger passes. They are sparse enough that the mean alpha of any
 * BLOCK-sized neighbourhood stays under DUST.film — a fleck may land on a
 * letter, as on any real screen, but no word is ever behind a veil. The
 * test checks every neighbourhood of the tile.
 */
export function dustTile(size: number = TILE, seed = 7): Float32Array {
  const rand = rng(seed);
  const lattice = (n: number) => Float32Array.from({ length: n * n }, () => rand());
  const sample = (g: Float32Array, n: number, x: number, y: number) => {
    const fx = (x / size) * n, fy = (y / size) * n;
    const x0 = Math.floor(fx) % n, y0 = Math.floor(fy) % n;
    const x1 = (x0 + 1) % n, y1 = (y0 + 1) % n;
    const sx = fx - Math.floor(fx), sy = fy - Math.floor(fy);
    const ux = sx * sx * (3 - 2 * sx), uy = sy * sy * (3 - 2 * sy);
    const top = g[y0 * n + x0] * (1 - ux) + g[y0 * n + x1] * ux;
    const bot = g[y1 * n + x0] * (1 - ux) + g[y1 * n + x1] * ux;
    return top * (1 - uy) + bot * uy;
  };
  const n1 = Math.max(3, Math.round(size / 52)), n2 = Math.max(5, Math.round(size / 15));
  const coarse = lattice(n1), fine = lattice(n2);
  const out = new Float32Array(size * size);
  const clump = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const c = 0.68 * sample(coarse, n1, x, y) + 0.32 * sample(fine, n2, x, y); // 0..1
      const r = rand();
      clump[y * size + x] = c;
      // Haze: 0.35..1 of its share by drift, times a grain with mean 1.
      out[y * size + x] = HAZE * (0.35 + 0.65 * c) * (0.55 + 1.8 * r * r * r);
    }
  }
  const put = (x: number, y: number, a: number) => {
    const i = (((Math.round(y) % size) + size) % size) * size + (((Math.round(x) % size) + size) % size);
    if (a > out[i]) out[i] = a;
  };
  // One candidate per cell of a jittered grid, so no two can share a
  // neighbourhood; whether the cell gets anything depends on the drift it
  // is in — dust gathers where dust already is.
  const CELL = 8;
  for (let cy = 0; cy < size; cy += CELL) {
    for (let cx = 0; cx < size; cx += CELL) {
      const x = cx + 1 + rand() * (CELL - 2), y = cy + 1 + rand() * (CELL - 2);
      const here = clump[Math.floor(y) * size + Math.floor(x)];
      const roll = rand(), kind = rand(), a = 0.18 + rand() * 0.3, turn = rand() * 6.283, bend = (rand() - 0.5) * 0.5;
      const len = 3 + rand() * 4;
      if (roll > 0.2 + 0.75 * here * here) continue;
      if (kind < 0.05) {
        // Lint: a short fibre that curls.
        let fx = x, fy = y, dir = turn;
        for (let s = 0; s < len; s++) {
          put(fx, fy, a * 0.5);
          dir += bend;
          fx += Math.cos(dir);
          fy += Math.sin(dir);
        }
      } else {
        // A fleck: one bright pixel, sometimes with a dimmer neighbour.
        put(x, y, a);
        if (kind > 0.7) put(x + (kind > 0.85 ? 1 : 0), y + (kind > 0.85 ? 0 : 1), a * 0.5);
      }
    }
  }
  return out;
}

/** The largest mean alpha of any BLOCK×BLOCK neighbourhood of a tile (wrapping). */
export function thickestBlock(tile: Float32Array, block: number = BLOCK): number {
  const size = Math.round(Math.sqrt(tile.length));
  // Summed-area table over the tile laid out twice each way, so windows wrap.
  const n = size + block;
  const sat = new Float64Array((n + 1) * (n + 1));
  for (let y = 0; y < n; y++) {
    let row = 0;
    for (let x = 0; x < n; x++) {
      row += tile[(y % size) * size + (x % size)];
      sat[(y + 1) * (n + 1) + x + 1] = sat[y * (n + 1) + x + 1] + row;
    }
  }
  let max = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const s = sat[(y + block) * (n + 1) + x + block] - sat[y * (n + 1) + x + block]
        - sat[(y + block) * (n + 1) + x] + sat[y * (n + 1) + x];
      if (s > max) max = s;
    }
  }
  return max / (block * block);
}

/**
 * How thickly dust lies at a point of the viewport, 0..1 of the film.
 * Thickest in the bottom corners, where nothing ever goes; thinner in the
 * middle of the room; thinnest on the app bar and the dock, which hands
 * have kept half clean. Never above 1 — this can only thin the budget.
 */
export function thickness(x: number, y: number, w: number, h: number, bar = 56, dock = 56): number {
  const u = Math.abs((x / w) * 2 - 1);            // 0 centre … 1 edge
  const v = y / h;                                 // 0 top … 1 bottom
  const body = 0.74 + 0.26 * Math.min(1, 0.55 * u * u + 0.75 * v * v);
  const worn = y < bar || y > h - dock ? 0.55 : 1;
  return Math.min(1, body * worn);
}

// ── Wiping ────────────────────────────────────────────────────────────────

/** A finger is wider than a pointer. Radii in CSS px. */
export const WIPE_RADIUS = { mouse: 17, touch: 22 } as const;

/**
 * The stamps a wipe leaves between two pointer positions: close enough
 * together that a fast move is one continuous swipe, never a row of dots.
 * Excludes the starting point (the previous segment already stamped it) and
 * includes the end. Capped so a pointer teleporting across a 4K window
 * cannot ask for thousands.
 */
export function strokeStamps(
  x0: number, y0: number, x1: number, y1: number, radius: number, max = 160,
): { x: number; y: number }[] {
  const dx = x1 - x0, dy = y1 - y0;
  const dist = Math.hypot(dx, dy);
  if (dist < 0.5) return [];
  const n = Math.min(max, Math.max(1, Math.ceil(dist / (radius * 0.35))));
  return Array.from({ length: n }, (_, i) => {
    const t = (i + 1) / n;
    return { x: x0 + dx * t, y: y0 + dy * t };
  });
}

/**
 * What a wipe heaps up beside itself. Every stamp of the stroke scrapes the
 * heap out of its own path, thins what is already lying at its rim by
 * `keep`, and drops `specks` grains there, each one canvas px at `alpha`.
 * Going over the same edge for ever therefore converges (a geometric
 * series) instead of building a wall.
 */
export const PILE = { specks: 2, alpha: 0.26, keep: 0.5, inner: 0.95, outer: 1.3 } as const;

/**
 * The most the heap can add to a BLOCK-wide neighbourhood, as mean alpha,
 * with the stroke's rim running straight through the middle of it and the
 * same edge wiped over and over.
 */
export function rimMean(radius: number, block: number = BLOCK): number {
  const spacing = radius * 0.35;                       // strokeStamps' pitch
  const stampsAcross = block / spacing;                // stamps whose rim crosses the block
  // A stamp spreads its grains round its whole rim; only the two flanks of
  // the stroke keep them (the rest is scraped by the next stamp), and one
  // flank is in the block — at most half of what was dropped.
  const perPass = (stampsAcross * PILE.specks * PILE.alpha * 0.5) / (block * block);
  return perPass / (1 - PILE.keep);
}

// ── Settling ──────────────────────────────────────────────────────────────

/**
 * Dust settles only on what is left alone. After the last wipe nothing
 * happens for `hold`; then, every `tick`, what is still clean keeps `keep`
 * of its cleanness; at `done` the last trace is gone and the room does no
 * more work until it is touched again.
 */
export const SETTLE = { tick: 2500, hold: 10_000, keep: 0.9, done: 80_000 } as const;

/** How clean a wiped spot still is, 0..1, this long after the last wipe. */
export function cleanness(msSinceWipe: number): number {
  if (msSinceWipe <= SETTLE.hold) return 1;
  if (msSinceWipe >= SETTLE.done) return 0;
  return SETTLE.keep ** Math.floor((msSinceWipe - SETTLE.hold) / SETTLE.tick);
}

// ── What a wipe throws into the air ───────────────────────────────────────

export const MOTES = { max: 70, life: [1400, 3600] as const, alpha: 0.5 } as const;

/** How many motes a move of `dist` CSS px lifts — none for a creep, a puff for a swipe. */
export function motesFor(dist: number, room: number): number {
  if (dist < 6) return 0;
  return Math.max(0, Math.min(room, Math.round(dist / 22)));
}

/** A mote's brightness over its life (0..1): up quickly, a long fall. */
export function moteAlpha(age: number, life: number): number {
  const t = age / life;
  if (t <= 0 || t >= 1) return 0;
  return t < 0.15 ? t / 0.15 : (1 - t) / 0.85;
}

// ── Emergency power ───────────────────────────────────────────────────────

/** Away at least this long and the tubes have to strike again. */
export const STRIKE_AFTER_MS = 10 * 60_000;

/**
 * The strike: a failing fluorescent catching. [time 0..1 of `ms`, darkness
 * 0..1]. Two dips, uneven, then steady — a dip, not a strobe: the darkest it
 * gets is `STRIKE.dark`, and it never changes direction more than three
 * times in any second. Mirrored as @keyframes dl-room-strike.
 */
export const STRIKE = {
  ms: 620,
  dark: 0.42,
  frames: [
    [0, 0.42], [0.16, 0.42], [0.2, 0.06], [0.36, 0.06], [0.4, 0.26], [0.52, 0.26], [0.58, 0], [1, 0],
  ] as ReadonlyArray<readonly [number, number]>,
} as const;
