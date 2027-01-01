import React, { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CardArt } from "@/components/LibraryDeck";
import { savedPageOf } from "@/hooks/useReaderPrefs";
import { useReadingLog } from "@/hooks/useReadingTimer";
import { isUnfinishedPaper } from "@/lib/paperBook";
import { continueReading, placeToContinue } from "@/lib/readOn";
import type { BookDocument } from "@/types/library";

/** More come as you near the end: a big library must not mount every cover at once. */
const PAGE = 60;

/** The "Covers" view: the book you are in, and all the rest, face out. */
const LibraryCovers: React.FC<{
  books: BookDocument[];
  /** A search is on: only what it found. */
  searching: boolean;
  onOpen: (b: BookDocument) => void;
  onAsk: (b: BookDocument) => void;
  onRemove: (b: BookDocument) => void;
}> = ({ books, searching, onOpen, onAsk, onRemove }) => {
  const log = useReadingLog();
  const place = useMemo(
    () => (searching ? null : placeToContinue(books.filter((b) => !isUnfinishedPaper(b)), log, { openBookId: books[0]?.id, savedPage: savedPageOf })),
    [books, log, searching],
  );
  const now = place && books.find((b) => b.id === place.bookId);
  const rest = now ? books.filter((b) => b.id !== now.id) : books;
  const [shown, setShown] = useState(PAGE);
  const end = useRef<HTMLDivElement>(null);
  const more = shown < rest.length;
  useEffect(() => {
    if (!more || !end.current) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setShown((n) => n + PAGE); }, { rootMargin: "600px" });
    io.observe(end.current);
    return () => io.disconnect();
  }, [more, shown]);
  const started = !!place && place.page > 1;

  return (
    <div className="flex flex-col gap-8">
      {now && place && (
        <section aria-labelledby="keep-reading" className="flex items-center gap-4 rounded-2xl bg-surface-container-low p-4 sm:gap-6 sm:p-5">
          <button type="button" onClick={() => onOpen(now)} aria-label={`Open ${now.title}`} className="relative aspect-[2/3] w-20 shrink-0 self-start overflow-hidden rounded-xl sm:w-28">
            <CardArt book={now} />
          </button>
          <div className="min-w-0 flex-1">
            <h2 id="keep-reading" className="text-sm text-on-surface-variant">{started ? "Keep reading" : "Start here"}</h2>
            <p className="mt-0.5 line-clamp-2 break-words font-headline text-xl font-bold leading-tight sm:text-2xl">{now.title}</p>
            {started && <p className="mt-1 text-sm text-on-surface-variant">Page {place.page}{place.pageCount ? ` of ${place.pageCount}` : ""}</p>}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button className="h-11" onClick={() => continueReading(now.id)}>
                <span className="material-symbols-outlined mr-1.5 text-xl" aria-hidden>graphic_eq</span>Read to me
              </Button>
              <Button variant="outline" className="h-11" onClick={() => onAsk(now)}>Ask this book</Button>
            </div>
          </div>
        </section>
      )}

      {rest.length > 0 && (
        <section aria-labelledby="your-books">
          <h2 id="your-books" className="mb-3 font-headline text-lg font-bold">{now ? "Your other books" : "Your books"}</h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(7.5rem,1fr))] gap-x-4 gap-y-5">
            {rest.slice(0, shown).map((b) => (
              <li key={b.id} className="relative min-w-0">
                <button type="button" onClick={() => onOpen(b)} className="group w-full rounded-xl text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
                  <span className="relative block aspect-[2/3] w-full overflow-hidden rounded-xl"><CardArt book={b} /></span>
                  <span className="mt-2 line-clamp-2 break-words text-sm font-semibold leading-snug">{b.title}</span>
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label={`More for ${b.title}`} className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center rounded-full bg-background/80 text-foreground">
                      <span className="material-symbols-outlined text-xl" aria-hidden>more_horiz</span>
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {!isUnfinishedPaper(b) && <DropdownMenuItem onSelect={() => continueReading(b.id)}>Read to me</DropdownMenuItem>}
                    <DropdownMenuItem onSelect={() => onAsk(b)}>Ask this book</DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => onRemove(b)}>Delete</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            ))}
          </ul>
        </section>
      )}

      {more && <div ref={end} className="h-8" aria-hidden />}
    </div>
  );
};

export default LibraryCovers;
