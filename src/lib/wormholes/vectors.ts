/** Small maths for the on-device index. Vectors are stored as int8: a
 *  library of 40,000 passages is 15 MB, and a full search is a few
 *  milliseconds, so there is no approximate index to build or to go stale. */

export const DIMS = 384;

/** Unit float vector → int8. Scaled by its own largest value, so nothing is
 *  clipped; `searchVectors` divides by the stored length again. */
export function quantize(v: ArrayLike<number>, out: Int8Array, at = 0): void {
  let max = 1e-9;
  for (let i = 0; i < DIMS; i++) max = Math.max(max, Math.abs(v[i]));
  for (let i = 0; i < DIMS; i++) out[at + i] = Math.round((v[i] / max) * 127);
}

export function norm(v: Int8Array, at = 0): number {
  let s = 0;
  for (let i = 0; i < DIMS; i++) s += v[at + i] * v[at + i];
  return Math.sqrt(s) || 1;
}

export interface Block {
  bookId: string;
  chapterId: string;
  vecs: Int8Array;
  norms: Float32Array;
}

export interface Hit { block: number; row: number; score: number }

/** Cosine search over every block. At most `perBook` hits from one book. */
export function searchVectors(
  blocks: readonly Block[],
  query: ArrayLike<number>,
  opts: { limit: number; perBook: number; exceptBook?: string; onlyBooks?: ReadonlySet<string> },
): Hit[] {
  let qn = 0;
  for (let i = 0; i < DIMS; i++) qn += query[i] * query[i];
  qn = Math.sqrt(qn) || 1;
  // Each book keeps its own short best list; merged at the end.
  const best = new Map<string, Hit[]>();
  blocks.forEach((b, block) => {
    if (b.bookId === opts.exceptBook || (opts.onlyBooks && !opts.onlyBooks.has(b.bookId))) return;
    let list = best.get(b.bookId);
    if (!list) best.set(b.bookId, (list = []));
    const rows = b.norms.length;
    for (let row = 0, at = 0; row < rows; row++, at += DIMS) {
      let s = 0;
      for (let i = 0; i < DIMS; i++) s += query[i] * b.vecs[at + i];
      const score = s / (qn * b.norms[row]);
      if (list.length < opts.perBook) {
        list.push({ block, row, score });
        list.sort((x, y) => y.score - x.score);
      } else if (score > list[list.length - 1].score) {
        list[list.length - 1] = { block, row, score };
        list.sort((x, y) => y.score - x.score);
      }
    }
  });
  return [...best.values()].flat().sort((a, b) => b.score - a.score).slice(0, opts.limit);
}
