import type { Passage } from "./types";

/**
 * Cut a chapter into ~60-word passages on sentence ends. Every passage is a
 * plain slice of the chapter (offsets are exact), so a quote found in one can
 * be found again by the reader.
 */
export const PASSAGE_WORDS = 60;
/** A sentence longer than this is cut on a space: tables and OCR soup. */
const MAX_WORDS = 130;
const MIN_WORDS = 12;

const words = (s: string) => (s.match(/\S+/g) || []).length;

/** Page furniture, contents lists and tables make bad passages: they match
 *  each other, not ideas. */
export function readsLikeProse(text: string): boolean {
  const w = text.match(/\S+/g) || [];
  if (w.length < MIN_WORDS) return false;
  const lower = w.filter((x) => /^[("'“‘]*\p{Ll}/u.test(x)).length;
  const digits = w.filter((x) => /\d/.test(x)).length;
  // Scripts without case (Arabic, Chinese …) have no lower-case words at all.
  const cased = /\p{Lu}|\p{Ll}/u.test(text);
  if (digits / w.length > 0.25) return false;
  if (/\.{5,}|(?:\. ){4,}/.test(text)) return false;
  return !cased || lower / w.length > 0.5;
}

export function cutPassages(text: string, target = PASSAGE_WORDS): Array<{ start: number; text: string }> {
  const out: Array<{ start: number; text: string }> = [];
  let start = 0;
  let count = 0;
  const push = (end: number) => {
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const body = raw.trim();
    if (readsLikeProse(body)) out.push({ start: start + lead, text: body });
    start = end;
    count = 0;
  };
  // Sentence ends, or a hard stop every MAX_WORDS.
  const re = /[.!?。！？…]+["'”’)\]]*(?=\s|$)|\S+(?=\s|$)/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const end = m.index + m[0].length;
    const isEnd = /[.!?。！？…]["'”’)\]]*$/.test(m[0]) && !/^(?:[A-Z]|Mr|Mrs|Ms|Dr|St|vs|etc|e\.g|i\.e|cf|ch|vol|No|p|pp)\.$/.test(m[0]);
    count++;
    if ((isEnd && count >= target) || count >= MAX_WORDS) push(end);
  }
  if (start < text.length) push(text.length);
  return out;
}

export function chapterPassages(
  bookId: string,
  ch: { id: string; startPage: number; endPage: number },
  text: string,
): Passage[] {
  const span = Math.max(0, ch.endPage - ch.startPage);
  return cutPassages(text).map((p) => ({
    bookId,
    chapterId: ch.id,
    start: p.start,
    text: p.text,
    page: ch.startPage + Math.min(span, Math.floor((p.start / Math.max(1, text.length)) * (span + 1))),
  }));
}

export const countWords = words;
