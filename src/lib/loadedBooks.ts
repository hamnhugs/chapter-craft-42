// What the chat screen says is loaded, and what the model is told is loaded,
// from ONE answer. They used to differ: with nothing hand-picked the screen
// said "Now discussing: Walden", while the request carried no word of it, so
// Chat asked for a book that was already open. docs/chat-fixes/books.md.

import { isEmptySelection, selectContextBooks, type BookContextSelection } from "@/lib/chatBooks";
import type { BookDocument } from "@/types/library";

/** The loaded books, or, with none, the book open in the reader (which is what
 *  the "Now discussing" line names). */
export function discussedSelection(
  sel: BookContextSelection,
  readerId: string | null,
): { sel: BookContextSelection; viaReader: boolean } {
  if (!isEmptySelection(sel) || !readerId) return { sel, viaReader: false };
  return { sel: { ...sel, shelfId: null, bookIds: [readerId], excludedIds: [] }, viaReader: true };
}

/** What the prompt must add beyond the names: which loaded books cannot be
 *  read yet, and which book is open in the reader but not loaded. */
export function focusExtras(
  books: BookDocument[],
  sel: BookContextSelection,
  readerId: string | null,
): { viaReader?: boolean; unreadable?: string[]; chaptersUnknown?: boolean; readerOnly?: { id: string; title: string } } {
  const d = discussedSelection(sel, readerId);
  const riding = selectContextBooks(books, d.sel, readerId);
  if (riding.length === 0) return {};
  const unreadable = riding.filter((b) => b.chapters.length === 0).map((b) => b.title || "Untitled");
  const reader = readerId && !riding.some((b) => b.id === readerId) ? books.find((b) => b.id === readerId) : undefined;
  return {
    ...(d.viaReader ? { viaReader: true } : {}),
    ...(unreadable.length ? { unreadable } : {}),
    // Not "this book has none": the list itself never came.
    ...(unreadable.length && libraryArrival.get("chapters") !== "here" ? { chaptersUnknown: true } : {}),
    ...(reader ? { readerOnly: { id: reader.id, title: reader.title || "Untitled" } } : {}),
  };
}

/** Why a book's text is missing from the request, said to the model. */
export const TEXT_NOT_FETCHED =
  "Its text could not be fetched for this message (a connection problem), so only the chapter map is here. Read a chapter before answering from it; if that fails too, tell the user the text could not be downloaded.";
export const TEXT_IS_BLANK =
  "Its chapters hold no readable text (usually a scan with no text layer). Tell the user that plainly instead of answering as if you had read it.";

/** Books whose text WAS fetched and came back with nothing in it. */
export function blankBooks(hydrated: BookDocument[]): BookDocument[] {
  return hydrated.filter((b) => b.chapters.length > 0 && b.chapters.every((c) => !(c.textContent || "").trim()));
}

type Part = "books" | "chapters" | "shelves";
type State = "pending" | "here" | "failed";
const parts: Record<Part, State> = { books: "here", chapters: "here", shelves: "here" };

/** How much of the library has arrived. It comes in three reads (books, then
 *  chapters and shelf membership), and until the second one lands EVERY book
 *  looks as if it had no chapters. AppContext marks each as it settles; a
 *  module value, not React state, so a send in flight sees it change. */
export const libraryArrival = {
  begin(): void { parts.books = parts.chapters = parts.shelves = "pending"; },
  mark(part: Part, state: Exclude<State, "pending">): void { parts[part] = state; },
  /** Nothing further is coming (signed out, or the books themselves failed). */
  settle(): void { for (const k of Object.keys(parts) as Part[]) if (parts[k] === "pending") parts[k] = "failed"; },
  get(part: Part): State { return parts[part]; },
};

/** Right after the app opens (or wakes into hands-free) a question can beat
 *  the library's own download. Wait for it, briefly, instead of sending a
 *  question about a loaded book without the book. */
export async function waitForLibrary(sel: BookContextSelection, signal: AbortSignal, maxMs = 8000): Promise<void> {
  const end = Date.now() + maxMs;
  const waiting = () => parts.books === "pending" || parts.chapters === "pending" || (!!sel.shelfId && parts.shelves === "pending");
  while (waiting() && !signal.aborted && Date.now() < end) await new Promise((r) => setTimeout(r, 80));
}
