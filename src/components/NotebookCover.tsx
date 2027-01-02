import { CardArt } from "@/components/LibraryDeck";
import { COVERS_SHOWN } from "@/lib/notebookCovers";
import type { BookDocument } from "@/types/library";

/** A notebook's face: the covers of the books its notes come from, fanned
 *  like a small stack. No books yet: a plain notebook in its own colour. */
export function NotebookCover({ books, color }: { books: readonly BookDocument[]; color: string }) {
  const shown = books.slice(0, COVERS_SHOWN);
  return (
    <span aria-hidden className="relative block h-11 w-12 shrink-0" data-covers={shown.length}>
      {shown.length === 0 ? (
        <span className="absolute left-2 top-0.5 block h-10 w-8 overflow-hidden rounded-[3px] rounded-r-md shadow-sm" style={{ backgroundColor: color }}>
          <span className="absolute inset-y-0 left-1 w-px bg-black/25" />
          <span className="absolute left-2.5 right-1.5 top-2.5 h-1 rounded-full bg-white/50" />
        </span>
      ) : shown.map((b, i) => (
        <span
          key={b.id}
          className="absolute top-0.5 block h-10 w-7 overflow-hidden rounded-[3px] shadow-md ring-1 ring-background"
          // The book with the most notes stands in front, on the left.
          style={{ left: shown.length === 1 ? 10 : i * (shown.length === 2 ? 12 : 9), zIndex: COVERS_SHOWN - i, transform: shown.length === 1 ? undefined : `rotate(${i * 4}deg)` }}
        >
          <CardArt book={b} />
        </span>
      ))}
    </span>
  );
}
