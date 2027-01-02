/**
 * The one thing a reply shows when Chat saved a note: what it's called,
 * which notebook it went to, the book and page it points at, and a tap that
 * opens it. Built to read in a glance on a phone (and in a muted 3-second
 * shot of a video ad). The steps behind it — searches, the prompt, books in
 * context, retries — sit under the reply's "Details" (ReplyDetails).
 * docs/found-in-a-book/README.md
 */
import type { ReactNode } from "react";
import { pageText, type SavedNoteEvent } from "@/lib/toolEventView";
import type { ToolEvent } from "@/lib/chatTools";
import { NoteDate } from "@/components/NoteDate";
import { exactDate } from "@/lib/noteDates";

/** "Toxic Superfoods (Sally K. Norton)" → "Toxic Superfoods": the author in
 *  brackets is the library's filing, not the title a reader says. */
export function shortBookTitle(t: string | null | undefined): string {
  const s = String(t || "").trim();
  const cut = s.replace(/\s*\([^()]{2,60}\)\s*$/, "").trim();
  return cut || s;
}

function headline(n: SavedNoteEvent, count: number): string {
  const where = n.notebookName ? n.notebookName : "your notebook";
  if (count > 1) return `Saved ${count} notes to ${where}`;
  if (n.kind === "exists") return `Already in ${where}`;
  if (n.kind === "updated") return `Added to a note in ${where}`;
  return `Saved to ${where}`;
}

function Source({ n }: { n: SavedNoteEvent }) {
  const page = pageText(n.pageLabel, n.page);
  if (!n.bookTitle && !page) return null;
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-[13px] text-on-surface-variant">
      <span className="material-symbols-outlined text-[16px] text-secondary" aria-hidden>menu_book</span>
      {n.bookTitle && <span className="min-w-0 truncate">{shortBookTitle(n.bookTitle)}</span>}
      {n.bookTitle && page && <span aria-hidden>·</span>}
      {page && <span className="shrink-0 font-semibold text-foreground tabular-nums" data-testid="saved-note-page">{page}</span>}
    </span>
  );
}

export function SavedNoteCard({
  notes,
  onOpenNote,
  onOpenNotebook,
  onOpenPage,
}: {
  notes: SavedNoteEvent[];
  onOpenNote: (entryId: string) => void;
  onOpenNotebook?: (notebookId: string) => void;
  /** Straight to the spot in the book, without going through the note. */
  onOpenPage?: (bookId: string, page: number, quote: string | null) => void;
}) {
  if (notes.length === 0) return null;
  const first = notes[0];
  const many = notes.length > 1;
  const open = () => {
    if (many && first.notebookId && onOpenNotebook) onOpenNotebook(first.notebookId);
    else onOpenNote(first.entryId);
  };
  const label = many ? `${headline(first, notes.length)}. Open the notebook.` : `${headline(first, 1)}: ${first.title}.${first.at ? ` Added ${exactDate(first.at)}.` : ""} Open the note.`;
  const page = pageText(first.pageLabel, first.page);
  return (
    <div className="w-full max-w-[26rem] min-w-0">
    <button
      type="button"
      onClick={open}
      aria-label={label}
      data-testid="saved-note-card"
      className="saved-note-card group/card mt-2 w-full min-w-0 text-left rounded-2xl border border-primary/30 bg-surface-container-high px-4 py-3 shadow-md transition-colors hover:border-primary/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary motion-safe:animate-in motion-safe:fade-in-0 motion-safe:slide-in-from-bottom-2 motion-safe:duration-300"
    >
      <span className="flex items-center gap-2">
        <span className="saved-note-check grid h-7 w-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground" aria-hidden>
          <span className="material-symbols-outlined text-[18px]">{first.kind === "exists" ? "bookmark" : "bookmark_added"}</span>
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-bold uppercase tracking-wider text-primary">{headline(first, notes.length)}</span>
        <span className="material-symbols-outlined shrink-0 text-xl text-on-surface-variant transition-transform group-hover/card:translate-x-0.5" aria-hidden>chevron_right</span>
      </span>
      {many ? (
        <ul className="mt-2 space-y-1.5">
          {notes.slice(0, 3).map((n) => (
            <li key={n.entryId} className="min-w-0">
              <span className="block truncate font-headline text-[15px] font-bold leading-snug text-foreground">{n.title}</span>
              <Source n={n} />
              <NoteDate at={n.at} className="block text-xs text-on-surface-variant tabular-nums" />
            </li>
          ))}
          {notes.length > 3 && <li className="text-[13px] text-on-surface-variant">and {notes.length - 3} more</li>}
        </ul>
      ) : (
        <>
          <span className="mt-2 block font-headline text-[17px] font-bold leading-snug text-foreground line-clamp-2">{first.title}</span>
          <span className="mt-1 block"><Source n={first} /></span>
          <NoteDate at={first.at} className="mt-1 block text-xs text-on-surface-variant tabular-nums" />
        </>
      )}
    </button>
    {!many && onOpenPage && first.bookId && first.page ? (
      <button
        type="button"
        onClick={() => onOpenPage(first.bookId!, first.page!, first.quote ?? null)}
        className="mt-2 inline-flex h-11 max-w-full items-center gap-2 rounded-full bg-primary px-4 text-sm font-bold text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden>menu_book</span>
        <span className="truncate">Open {page || "the page"}</span>
      </button>
    ) : null}
    </div>
  );
}

/** The steps behind a reply, one tap away. Collapsed by default. */
export function ReplyDetails({ children }: { children: ReactNode }) {
  return (
    <details className="reply-details mt-2 ml-1 max-w-full min-w-0">
      <summary className="inline-flex cursor-pointer list-none items-center gap-1 rounded-md px-2 py-1 text-[11px] text-on-surface-variant/80 hover:bg-surface-container-high hover:text-on-surface-variant">
        <span className="material-symbols-outlined text-sm" aria-hidden>tune</span>
        Details
      </summary>
      <div className="mt-1.5 pl-2 border-l border-outline-variant/20">{children}</div>
    </details>
  );
}

interface ReceiptsLike {
  toolEvents?: ToolEvent[];
  usedMemories?: unknown[];
  usedFocus?: Array<{ state?: string }>;
  usedPrompt?: { id?: string | null; source?: string } | null;
  usedBooks?: unknown[];
}

/** Anything to show under Details? */
export function hasReplyDetails(msg: ReceiptsLike): boolean {
  return (
    (msg.toolEvents?.some((e) => !e.widget) ?? false) ||
    (msg.usedMemories?.length ?? 0) > 0 ||
    (msg.usedFocus?.some((f) => f.state !== "omitted") ?? false) ||
    !!(msg.usedPrompt && (msg.usedPrompt.id || msg.usedPrompt.source === "manual")) ||
    (msg.usedBooks?.length ?? 0) > 0
  );
}
