// "p. 1" said the way people say it: "page 1".
//
// A voice reads "p. 1" as "P. One": it takes the full stop for the end of a
// sentence, and so did our own sentence splitter, which gave it "p." and "1"
// as two separate lines. Inworld's text normalisation documents numbers,
// dates and abbreviations but not this one, and device voices have no
// normaliser at all, so the words are written out before either is asked.
//
// Read-along highlighting maps what is heard back to the page, so every
// change is recorded as an edit that `sourceOffset` can undo.

export interface SpokenEdit {
  /** Where the replacement sits in the spoken text. */
  at: number;
  len: number;
  /** What it replaced in the source. */
  from: number;
  fromLen: number;
}
export interface Spoken { text: string; edits: SpokenEdit[] }

const DASH = "[-\\u2010-\\u2015]";
// The abbreviation needs its full stop, or a space before the number: "p53"
// is a gene. A decimal is not a page ("p. 0.05"), nor is "p. 3b".
const PAGE_REF = new RegExp(
  "(?<![\\p{L}\\p{N}])" +
    "(?:((?:pp?|pgs?)\\.\\s*|(?:pp?|pgs?)\\s+)(\\d{1,5})|((?:pp?|pgs?)\\.\\s*)([ivxlc]{1,8})|(pages?\\s+)(\\d{1,5}))" +
    `(?:(\\s?${DASH}\\s?)(\\d{1,5}|[ivxlc]{1,8}))?` +
    "(?![\\p{L}\\p{N}]|[.,]\\d)",
  "giu",
);

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
const NUMERALS: Array<[number, string]> = [
  [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"],
];
/** Front matter is numbered in small roman numerals: "p. xii". Null for a word. */
export function romanPage(s: string): number | null {
  if (!/^[ivxlc]+$/.test(s)) return null;
  let n = 0;
  for (let i = 0; i < s.length; i++) n += ROMAN[s[i]] < (ROMAN[s[i + 1]] ?? 0) ? -ROMAN[s[i]] : ROMAN[s[i]];
  let left = n, back = "";
  for (const [v, r] of NUMERALS) while (left >= v) { back += r; left -= v; }
  return n > 0 && back === s ? n : null;
}

export function spokenPages(source: string): Spoken {
  const edits: SpokenEdit[] = [];
  let text = "";
  let done = 0;
  const swap = (from: number, was: string, now: string) => {
    if (was === now) return;
    text += source.slice(done, from);
    edits.push({ at: text.length, len: now.length, from, fromLen: was.length });
    text += now;
    done = from + was.length;
  };
  for (const m of source.matchAll(PAGE_REF)) {
    const label = m[1] ?? m[3] ?? m[5];
    const first = m[2] ?? m[4] ?? m[6];
    const a = /^\d/.test(first) ? first : romanPage(first)?.toString();
    if (!a) continue;
    let b = "";
    const end = !m[8] ? "" : /^\d/.test(first) ? (/^\d/.test(m[8]) ? m[8] : "") : romanPage(m[8])?.toString() ?? "";
    if (end) {
      // "pp. 101–3" is short for 101 to 103.
      b = end.length < a.length && Number(end) < Number(a) ? a.slice(0, a.length - end.length) + end : end;
    }
    let at = m.index!;
    // Already a word: only the numbers after it need help.
    if (!m[5]) swap(at, label, (b || /^(?:pp|pgs)/i.test(label) ? "pages" : "page") + " ");
    at += label.length;
    swap(at, first, a);
    at += first.length;
    if (b) {
      swap(at, m[7], " to ");
      swap(at + m[7].length, m[8], b);
    }
  }
  return { text: text + source.slice(done), edits };
}

/** A place in the spoken text → the same place in the source. */
export function sourceOffset(edits: SpokenEdit[], i: number): number {
  let shift = 0;
  for (const e of edits) {
    if (i < e.at) break;
    if (i < e.at + e.len) return e.from + Math.min(i - e.at, Math.max(0, e.fromLen - 1));
    shift = e.from + e.fromLen - (e.at + e.len);
  }
  return i + shift;
}

/** "p." with its number still to come is not the end of a sentence. */
export const endsOnPageLabel = (word: string, next: string | undefined): boolean =>
  /^[("'“‘[]*(?:pp?|pgs?)\.$/i.test(word) && !!next && /^(?:\d|[ivxlc]+(?![\p{L}]))/u.test(next);
