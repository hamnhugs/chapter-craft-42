import { useEffect, useState } from "react";
import type { CardLocator } from "@/lib/cardLocators";
import type { BookDocument } from "@/types/library";
import { verifyPassagePage } from "@/lib/bookPages";

export interface CheckedPage {
  /** File page the reader opens. */
  page: number;
  /** What to call it ("23", or a printed "32"). Null while looking. */
  label: string | null;
}

/**
 * The page a note's anchor is really on. Anchors saved since
 * docs/found-in-a-book were checked when saved and answer at once; older
 * ones carry an estimate, so their words are looked up in the book first
 * (a moment, once per book) — the link never shows a number it then changes.
 */
export function useCheckedPage(
  loc: CardLocator | null | undefined,
  book: BookDocument | null | undefined,
  loadBookFile: ((id: string) => Promise<string>) | undefined,
): CheckedPage | null {
  const known = loc && (loc.page_checked || !book || !String(book.fileName || "").toLowerCase().endsWith(".pdf"));
  const initial: CheckedPage | null = !loc ? null : known
    ? { page: loc.page, label: loc.page_label || String(loc.page) }
    : { page: loc.page, label: null };
  const [state, setState] = useState<CheckedPage | null>(initial);
  const key = loc ? `${book?.id}:${loc.chapter_id}:${loc.char_start}:${loc.page}:${loc.page_checked ? 1 : 0}` : "";
  useEffect(() => {
    setState(initial);
    if (!loc || known || !book) return;
    let live = true;
    const ch = book.chapters.find((c) => c.id === loc.chapter_id);
    // Give up after a short wait: the estimate is better than no link.
    const fallback = window.setTimeout(() => { if (live) setState({ page: loc.page, label: String(loc.page) }); }, 3000);
    void verifyPassagePage(book.id, loadBookFile, loc.quote, loc.page, {
      range: ch ? [ch.startPage, ch.endPage] : undefined,
      budgetMs: 8000,
    }).then((found) => {
      if (!live || !found) return;
      window.clearTimeout(fallback);
      setState({ page: found.page, label: found.label });
    });
    return () => { live = false; window.clearTimeout(fallback); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
