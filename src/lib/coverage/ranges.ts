// Page ranges: [[1,42],[50,50]]. Sorted, never touching. A whole book read is
// one pair, so a library's record stays small enough for localStorage.

export type Range = [number, number];

export function tidy(rs: readonly Range[]): Range[] {
  const out: Range[] = [];
  for (const [a, b] of [...rs].filter(([a, b]) => a >= 1 && b >= a).sort((x, y) => x[0] - y[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1] + 1) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export const join = (...lists: ReadonlyArray<readonly Range[]>): Range[] => tidy(lists.flat());

/** `rs` without the pages in `cut`. */
export function without(rs: readonly Range[], cut: readonly Range[]): Range[] {
  let out = tidy(rs);
  for (const [a, b] of cut) {
    out = out.flatMap(([x, y]): Range[] => (b < x || a > y ? [[x, y]] : [
      ...(x < a ? [[x, a - 1] as Range] : []),
      ...(y > b ? [[b + 1, y] as Range] : []),
    ]));
  }
  return out;
}

/** The part of `rs` between two pages. */
export const within = (rs: readonly Range[], from: number, to: number): Range[] =>
  rs.filter(([a, b]) => b >= from && a <= to).map(([a, b]) => [Math.max(a, from), Math.min(b, to)]);

export const has = (rs: readonly Range[], page: number): boolean => rs.some(([a, b]) => page >= a && page <= b);
export const count = (rs: readonly Range[]): number => rs.reduce((n, [a, b]) => n + b - a + 1, 0);

/** "1-42, 50". Past `most` pieces, the rest is counted, never dropped silently. */
export function say(rs: readonly Range[], most = 12): string {
  const shown = rs.slice(0, most).map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(", ");
  const more = rs.slice(most);
  return more.length ? `${shown} and ${count(more)} more pages` : shown;
}

/** Trust nothing read back from storage or the database. */
export function parse(v: unknown): Range[] {
  if (!Array.isArray(v)) return [];
  return tidy(v.filter((r): r is Range => Array.isArray(r) && r.length === 2 && r.every((n) => Number.isInteger(n) && n > 0 && n < 100_000)));
}
