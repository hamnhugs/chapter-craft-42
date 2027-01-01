// "Continue my book."
//
// Said out loud or typed, matched on the device, free. It finds the last book,
// opens it where the person stopped and starts reading aloud. The reader may
// not even be mounted yet, so what is wanted waits here until the Listen
// button (components/ReadAlong.tsx) can take it.

import type { BookActivity } from "@/lib/readingLog";
import type { BookDocument } from "@/types/library";

// ── What was said ───────────────────────────────────────────────────────────

const plain = (s: string) => String(s || "").toLowerCase().replace(/[’‘']/g, "").normalize("NFKD").replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const LEAD = /^(?:(?:please|hey|hi|ok|okay|alright|now|so|bookworm|counsel|can you|could you|would you|will you|lets|just|go ahead and|i want you to|i want to|id like to) )+/;
const TAIL = /(?: (?:please|now|again|for me|to me|aloud|out loud|thanks|thank you|bookworm))+$/;
const BOOK = "(?:(?:my|the|our|this|that) )?(?:last )?(?:book|story|novel|audiobook|reading)";
const LEFT_OFF = "where (?:i|we|you) (?:left off|stopped|were|was)";
const ON = [
  new RegExp(`^(?:continue|resume|carry on|go on|keep going|keep on)(?: with| reading| listening to)* ${BOOK}(?: from)?(?: ${LEFT_OFF})?$`),
  new RegExp(`^(?:continue|resume|keep|keep on|carry on|go on|go back to|get back to|start) (?:reading|listening)(?: ${BOOK})?(?: from)?(?: ${LEFT_OFF})?$`),
  new RegExp(`^(?:read|play|open)(?: me)? ${BOOK}(?: from)? ${LEFT_OFF}$`),
  new RegExp(`^(?:read|play|put on|start)(?: me)? (?:my|our) (?:last )?(?:book|story|novel|audiobook)$`),
  new RegExp(`^(?:pick up|start|continue|resume|go back to|carry on)(?: ${BOOK})?(?: from)? ${LEFT_OFF}(?: in ${BOOK})?$`),
  /^read on$/, /^read to$/, /^read$/,
];
const NAMED = /^(?:(?:(?:go|get|take me) )?back to|continue reading|keep reading|go back to reading|resume reading|carry on reading|carry on with|continue|resume|read me|read) (.{3,80})$/;

const titleKeys = (title: string): string[] => {
  const whole = plain(title), short = plain(title.split(/[:;([]| [-–—] /)[0]);
  return [...new Set([whole, short].flatMap((k) => [k, k.replace(/^(?:the|a|an) /, "")]))].filter((k) => k.length >= 3);
};

/** Null: not this. `book`: they named one of theirs. */
export function parseReadOn(said: string, books: ReadonlyArray<Pick<BookDocument, "id" | "title">> = []): { book: string | null } | null {
  const text = plain(said);
  if (!text || text.length > 100) return null;
  const lead = text.replace(LEAD, "");
  const core = lead.replace(TAIL, "").trim();
  // "Read" alone is no request; "read to me" and "read aloud" are.
  if (core === "read" ? /\bto me\b|\baloud\b|\bout loud\b/.test(lead) : ON.some((re) => re.test(core))) return { book: null };
  const named = NAMED.exec(core);
  if (!named) return null;
  const want = named[1].replace(/^(?:the|a|an) /, "").replace(new RegExp(` ?(?:from )?${LEFT_OFF}$`), "");
  const hits = books.filter((b) => titleKeys(b.title).includes(want));
  return hits.length === 1 ? { book: hits[0].id } : null;
}

// ── Which book, which page ─────────────────────────────────────────────────

export interface Place { bookId: string; title: string; page: number; pageCount: number }

/** The book used last, and the page it was left on. `savedPage` is this
 *  device's own memory (0 = none); the reading log follows the account. */
export function placeToContinue(
  books: ReadonlyArray<BookDocument>,
  activity: ReadonlyMap<string, BookActivity>,
  opts: { bookId?: string | null; openBookId?: string | null; savedPage: (id: string) => number },
): Place | null {
  const last = (b: BookDocument) => activity.get(b.id)?.lastOpenedAt ?? 0;
  const opened = (b: BookDocument) => last(b) > 0 || opts.savedPage(b.id) > 1;
  const book = books.find((b) => b.id === opts.bookId)
    ?? [...books].filter(opened).sort((a, b) => last(b) - last(a))[0]
    ?? books.find((b) => b.id === opts.openBookId)
    ?? (books.length === 1 ? books[0] : undefined);
  if (!book) return null;
  const page = opts.savedPage(book.id) || activity.get(book.id)?.lastPage || 1;
  return { bookId: book.id, title: book.title, page: book.pageCount ? Math.min(page, book.pageCount) : page, pageCount: book.pageCount };
}

// ── Starting the voice ──────────────────────────────────────────────────────

/** What VoiceProvider lends: a voice, whether the room is quiet, and whether a
 *  hands-free session is on. */
export interface Room { speak: (text: string, done: () => void) => void; stop: () => void; quiet: () => boolean; handsFree: () => boolean }
let room: Room | null = null;
export const lendRoom = (r: Room | null) => { room = r; };
export const theRoom = () => room;

/** The Listen button, while a book is on screen. */
export interface ReaderControl { pause: () => void; resume: () => void; playing: () => boolean }
let control: ReaderControl | null = null;
export function registerReader(c: ReaderControl): () => void {
  control = c;
  return () => { if (control === c) control = null; };
}
export const reader = () => control;

/** A big book can take a while to arrive on a phone. */
const WAIT_MS = 90_000;
let want: { bookId: string; page: number; until: number } | null = null;
const subs = new Set<() => void>();
export const readOn = {
  request(bookId: string, page: number) { want = { bookId, page, until: Date.now() + WAIT_MS }; for (const cb of [...subs]) cb(); },
  cancel() { want = null; },
  wanted() { if (want && Date.now() > want.until) want = null; return want; },
  subscribe(cb: () => void) { subs.add(cb); return () => { subs.delete(cb); }; },
};
/** Chat asked for it (open_view). VoiceProvider listens. */
export const CONTINUE_READING_EVENT = "cc-continue-reading";
export function continueReading(bookId?: string) {
  window.dispatchEvent(new CustomEvent(CONTINUE_READING_EVENT, { detail: { bookId } }));
}
