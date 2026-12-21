/**
 * Find a saved quote in the text the reader actually rendered — the "take me
 * to that exact spot" half of a note's location link.
 *
 * A locator's quote comes from the chapter's extracted text; the reader shows
 * a pdf.js text layer (or an HTML book's DOM). The two disagree in small,
 * predictable ways: line-break hyphens ("poi- sonous"), ligatures ("ﬁ"),
 * curly quotes and dashes, spacing between spans, and the page number being
 * an estimate. So matching runs on a SKELETON — letters and digits only,
 * NFKC-folded, lower-cased — with a map back to the original offsets.
 *
 * Order of attempts (the Hypothesis / W3C TextQuoteSelector idea, cut down
 * to what a saved 8–160 char quote needs):
 *   1. the whole quote's skeleton, exact;
 *   2. its head and tail windows (a few words each), joined when the tail
 *      follows the head at about the right distance;
 *   3. the head window alone, stretched to the quote's length.
 * Anything looser would start finding passages that aren't the one saved.
 */

export interface Skeleton {
  /** Letters and digits only, folded and lower-cased. */
  s: string;
  /** For each skeleton char, the index of the source char it came from. */
  map: number[];
}

const ALNUM = /[\p{L}\p{N}]/u;

export function skeleton(text: string): Skeleton {
  let s = "";
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let ch = text[i];
    // Keep surrogate pairs together.
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) ch = text.slice(i, i + 2);
    const folded = ch.normalize("NFKD").replace(/\p{M}/gu, "").normalize("NFKC").toLowerCase();
    for (const f of folded) {
      if (ALNUM.test(f)) { s += f; map.push(i); }
    }
    if (ch.length === 2) i++;
  }
  return { s, map };
}

/** Skeleton window sizes tried for the head/tail match, longest first. */
const WINDOWS = [48, 32, 22];
/** A head/tail pair is accepted when its span is within this factor of the quote's. */
const SPAN_SLACK = 1.6;

function spanToSource(sk: Skeleton, start: number, endExclusive: number, textLength: number) {
  const s = sk.map[start];
  const e = endExclusive - 1 < sk.map.length ? sk.map[endExclusive - 1] + 1 : textLength;
  return { start: s, end: Math.min(textLength, Math.max(e, s + 1)) };
}

/** Every start of `needle` in `hay`, capped. */
function allIndexes(hay: string, needle: string, cap = 50): number[] {
  const out: number[] = [];
  for (let i = hay.indexOf(needle); i >= 0 && out.length < cap; i = hay.indexOf(needle, i + 1)) out.push(i);
  return out;
}

/**
 * Where `quote` sits in `text`, as source offsets [start, end), or null.
 * `near` (a source offset) breaks ties between repeated passages.
 */
export function locateQuote(
  text: string,
  quote: string,
  near?: number,
): { start: number; end: number; exact: boolean } | null {
  if (!text || !quote) return null;
  const q = skeleton(quote).s;
  if (q.length < 4) return null;
  const sk = skeleton(text);
  if (sk.s.length === 0) return null;

  const pick = (cands: number[]) => {
    if (cands.length <= 1 || near == null) return cands[0];
    return cands.reduce((best, c) => (Math.abs(sk.map[c] - near) < Math.abs(sk.map[best] - near) ? c : best), cands[0]);
  };

  // 1. Whole quote.
  const whole = allIndexes(sk.s, q);
  if (whole.length > 0) {
    const at = pick(whole);
    return { ...spanToSource(sk, at, at + q.length, text.length), exact: true };
  }

  // 2/3. Head and tail windows — the quote may run onto the next page, or
  // differ in the middle (an OCR slip, a footnote marker).
  const windows = WINDOWS.filter((w) => q.length >= w + 8).map((w) => ({
    w,
    heads: allIndexes(sk.s, q.slice(0, w)),
    tails: allIndexes(sk.s, q.slice(-w)),
  }));
  for (const { w, heads, tails } of windows) {
    for (const h of heads) {
      const t = tails.find((t) => t > h && t + w - h <= q.length * SPAN_SLACK);
      if (t != null) return { ...spanToSource(sk, h, t + w, text.length), exact: false };
    }
  }
  for (const { heads } of windows) {
    if (heads.length > 0) {
      const h = pick(heads);
      return { ...spanToSource(sk, h, Math.min(sk.s.length, h + q.length), text.length), exact: false };
    }
  }
  // The quote started on the previous page: light what is on this one.
  for (const { w, tails } of windows) {
    if (tails.length > 0) {
      const t = pick(tails);
      return { ...spanToSource(sk, Math.max(0, t + w - q.length), t + w, text.length), exact: false };
    }
  }
  return null;
}

/**
 * Pages to try for a quote whose page is an estimate: the estimate first,
 * then outwards (+1, −1, +2, −2 …), forwards first because estimates from a
 * chapter's page range tend to run early.
 */
export function pageSearchOrder(estimate: number, numPages: number, radius = 8): number[] {
  const out: number[] = [];
  const est = Math.min(Math.max(1, Math.round(estimate) || 1), Math.max(1, numPages));
  out.push(est);
  for (let d = 1; d <= radius; d++) {
    if (est + d <= numPages) out.push(est + d);
    if (est - d >= 1) out.push(est - d);
  }
  return out;
}

/** The plain text of one pdf.js page, as getTextContent returns it. */
export function pdfItemsText(items: ReadonlyArray<object>): string {
  let out = "";
  for (const it of items as ReadonlyArray<{ str?: unknown; hasEOL?: unknown }>) {
    if (typeof it.str === "string") out += it.str;
    out += it.hasEOL ? "\n" : " ";
  }
  return out;
}

// ── The pending jump ─────────────────────────────────────────────────────
// openPassage runs before the reader may be mounted (the tab switch mounts
// it), so the passage waits here until the reader picks it up.

export interface PendingLocate {
  bookId: string;
  page: number;
  quote: string;
  at: number;
}

let pending: PendingLocate | null = null;
/** How long a jump waits for the reader before it is dropped. */
const PENDING_TTL_MS = 30_000;

export function setPendingLocate(p: Omit<PendingLocate, "at"> | null): void {
  pending = p ? { ...p, at: Date.now() } : null;
}

/** Take the waiting jump for this book (once), if it is still fresh. */
export function takePendingLocate(bookId: string | null | undefined): PendingLocate | null {
  if (!pending || !bookId || pending.bookId !== bookId) return null;
  const p = pending;
  pending = null;
  return Date.now() - p.at <= PENDING_TTL_MS ? p : null;
}
