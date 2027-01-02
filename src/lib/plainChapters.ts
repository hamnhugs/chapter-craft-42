// Enough of a book for Chat to answer about it, with no chapter detection.
//
// Chat reads the text saved with a book's chapters; a book with none gives it
// nothing. Finding real chapters is a Pro feature, so on a free account the
// first book anyone added answered "no text available" to their first
// question. The walkthrough saves that one book in plain blocks of pages.

import { openPdfBlob } from "@/lib/pdfjsLazy";
import { pdfItemsText } from "@/lib/locatePassage";
import type { Chapter } from "@/types/library";

const BLOCK = 20;
const MAX_PAGES = 300;

/** Only those blocks, so real chapters may take their place. */
export const arePlainChapters = (chapters: { name: string }[]): boolean =>
  chapters.every((c) => /^(?:Whole (?:book|text)|Pages \d+–\d+)$/.test(c.name));

export async function plainChapters(file: File): Promise<Chapter[]> {
  const chapter = (name: string, startPage: number, endPage: number, textContent: string): Chapter =>
    ({ id: crypto.randomUUID(), name, startPage, endPage, textContent });
  if (/\.txt$/i.test(file.name)) {
    const text = (await file.text()).trim();
    return text ? [chapter("Whole text", 1, 1, text)] : [];
  }
  if (!/\.pdf$/i.test(file.name)) return [];
  const pdf = await openPdfBlob(file);
  const last = Math.min(pdf.numPages, MAX_PAGES);
  const out: Chapter[] = [];
  for (let from = 1; from <= last; from += BLOCK) {
    const to = Math.min(last, from + BLOCK - 1);
    const pages = await Promise.all(Array.from({ length: to - from + 1 }, async (_, i) => {
      try { return pdfItemsText((await (await pdf.getPage(from + i)).getTextContent()).items); } catch { return ""; }
    }));
    const text = pages.join("\n\n").trim();
    if (text) out.push(chapter(from === 1 && to === last ? "Whole book" : `Pages ${from}–${to}`, from, to, text));
  }
  return out;
}
