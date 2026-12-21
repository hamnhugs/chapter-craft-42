/**
 * A note's "Open page 23 →" — the third step of ask → save → open. Same
 * page number as the save card and Chat's reply (lib/bookPages.ts), and a
 * real button: big enough to hit with a thumb and to read in a muted video.
 */
import type { CardLocator } from "@/lib/cardLocators";
import type { BookDocument } from "@/types/library";
import { useApp } from "@/context/AppContext";
import { useCheckedPage } from "@/hooks/useCheckedPage";
import { shortBookTitle } from "@/components/SavedNoteCard";

export function NotePageLink({
  loc,
  book,
  onOpen,
}: {
  loc: CardLocator;
  book: BookDocument | null | undefined;
  onOpen: (loc: CardLocator) => void;
}) {
  const { loadBookFile } = useApp();
  const checked = useCheckedPage(loc, book, loadBookFile);
  const title = shortBookTitle(loc.book_title || book?.title || "");
  const label = checked?.label;
  return (
    <button
      type="button"
      onClick={() => onOpen({ ...loc, page: checked?.page ?? loc.page })}
      data-testid="note-page-link"
      aria-label={label ? `Open page ${label}${title ? ` of ${title}` : ""}` : `Open this passage${title ? ` in ${title}` : ""}`}
      className="mt-2 inline-flex max-w-full min-w-0 items-center gap-2 rounded-full bg-primary px-4 py-2 text-sm font-bold text-primary-foreground shadow-md transition-transform hover:brightness-110 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
    >
      <span className="material-symbols-outlined text-[18px]" aria-hidden>menu_book</span>
      <span className="min-w-0 truncate">
        {label ? `Open page ${label}` : "Open the page"}
        {title ? <span className="font-normal opacity-85"> · {title}</span> : null}
      </span>
      <span aria-hidden>→</span>
    </button>
  );
}

/** "p. 23" for a locator row, checked the same way. */
export function LocatorPageText({ loc, book }: { loc: CardLocator; book: BookDocument | null | undefined }) {
  const { loadBookFile } = useApp();
  const checked = useCheckedPage(loc, book, loadBookFile);
  return <>{checked?.label ? `p. ${checked.label}` : "p. …"}</>;
}
