import React, { useMemo, useState } from "react";
import type { BookDocument } from "@/types/library";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { readingLog } from "@/lib/readingLog";
import { KEEP_DAYS, loadAsk, lookedThrough, notNow, saveAsk, shouldAsk, tidyReason, type BookUse } from "@/lib/bookUse";

export interface TidyBook { book: BookDocument; use: BookUse }

const TRACKING_IS_NEW_MS = 30 * 86_400_000;

/**
 * The library asking whether you still want the books you don't use.
 *
 * One card, not a dialog: it never gets between a reader and a book. "Not
 * now" waits longer each time (lib/bookUse.ts), "Keep" leaves one book alone
 * for months, and removing is the ordinary move to the Trash, with its Undo.
 */
const LibraryTidy: React.FC<{
  userId: string | null;
  books: TidyBook[];
  softDelete: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onRead: (book: BookDocument) => void;
  onRemove: (book: BookDocument) => void;
  art: (book: BookDocument) => React.ReactNode;
}> = ({ userId, books, softDelete, open, onOpenChange, onRead, onRemove, art }) => {
  const [ask, setAsk] = useState(() => loadAsk(userId));
  const update = (s: typeof ask) => { setAsk(s); saveAsk(userId, s); };
  const asking = useMemo(() => shouldAsk(ask, books.length), [ask, books.length]);
  const close = () => { onOpenChange(false); update(lookedThrough(ask)); };
  const newTracking = Date.now() - readingLog.since() < TRACKING_IS_NEW_MS;

  return (
    <>
      {asking && !open && (
        <section className="cc-tidy" aria-label="Tidy up suggestion">
          <span className="cc-tidy-fan" aria-hidden>
            {books.slice(0, 3).map(({ book }) => <span key={book.id}>{art(book)}</span>)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-bold text-foreground">Still want these?</p>
            <p className="text-xs text-on-surface-variant">{books.length} books you don't seem to be using.</p>
          </div>
          <div className="flex gap-2 max-sm:w-full">
            <button type="button" className="cc-btn3d max-sm:flex-1" data-tone="quiet" data-size="sm" onClick={() => update(notNow(ask))}>Not now</button>
            <button type="button" className="cc-btn3d max-sm:flex-1" data-size="sm" onClick={() => onOpenChange(true)}>Take a look</button>
          </div>
        </section>
      )}
      <Sheet open={open} onOpenChange={(o) => { if (o) onOpenChange(true); else close(); }}>
        <SheetContent side="bottom" className="cc-shelf-sheet max-h-[85dvh]" onOpenAutoFocus={(e) => e.preventDefault()}>
          <SheetTitle className="font-headline text-lg text-foreground">Books you're not using</SheetTitle>
          <SheetDescription className="text-xs text-on-surface-variant">
            {softDelete ? "Removed books wait in the Trash for 30 days." : "This library has no Trash: deleting is permanent."}
            {newTracking && ` Reading has only been counted since ${new Date(readingLog.since()).toLocaleDateString(undefined, { month: "short", day: "numeric" })}, so a book you read earlier on another device may be here.`}
          </SheetDescription>
          <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain divide-y divide-outline-variant/15">
            {books.map(({ book, use }) => (
              <li key={book.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                <button type="button" className="cc-tidy-book min-w-0 flex-1 basis-56" onClick={() => { close(); onRead(book); }} aria-label={`Open ${book.title}`}>
                  <span className="cc-tidy-thumb" aria-hidden>{art(book)}</span>
                  <span className="min-w-0 flex-1 text-left">
                    <span className="block truncate text-sm font-bold text-foreground">{book.title}</span>
                    <span className="block text-xs text-on-surface-variant">{tidyReason(use)}</span>
                  </span>
                </button>
                <span className="flex gap-2 ml-auto">
                  <button type="button" className="cc-btn3d" data-tone="quiet" data-size="sm" onClick={() => readingLog.keep(book.id, Date.now() + KEEP_DAYS * 86_400_000)} aria-label={`Keep ${book.title}`}>Keep</button>
                  <button type="button" className="cc-btn3d" data-tone="danger" data-size="sm" onClick={() => onRemove(book)} aria-label={`${softDelete ? "Move to Trash" : "Delete"}: ${book.title}`}>
                    {softDelete ? "Trash" : "Delete"}
                  </button>
                </span>
              </li>
            ))}
            {books.length === 0 && <li className="py-8 text-center text-sm text-on-surface-variant">All tidy. Nothing here is gathering dust.</li>}
          </ul>
          <label className="flex min-h-11 items-center gap-2.5 text-sm text-on-surface-variant">
            <input type="checkbox" className="h-5 w-5 accent-[hsl(var(--primary))]" checked={!ask.off} onChange={(e) => update({ ...ask, off: !e.target.checked })} />
            Ask me about unused books now and then
          </label>
        </SheetContent>
      </Sheet>
    </>
  );
};

export default LibraryTidy;
