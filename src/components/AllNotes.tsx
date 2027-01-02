import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { CardArt } from "@/components/LibraryDeck";
import { LocatorPageText } from "@/components/NotePageLink";
import { NoteDate } from "@/components/NoteDate";
import { shortBookTitle } from "@/components/SavedNoteCard";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { useChat } from "@/context/ChatContext";
import { fetchNotes, NOTES_PAGE, type ListedNote, type NoteKind } from "@/lib/allNotes";
import { locatorBookId } from "@/lib/dailyRecall";
import { openNote, openPassage } from "@/lib/openPassage";
import { NotSetUpError } from "@/lib/setupNav";
import type { BookDocument } from "@/types/library";

/**
 * Every note, whichever notebook it is in, newest first: to browse, to jump
 * back into the book from, or to ask.
 */
export default function AllNotes({ noteBooks, load = fetchNotes }: {
  /** Books that have notes, most notes first: the filter row. */
  noteBooks: readonly BookDocument[];
  load?: typeof fetchNotes;
}) {
  const { books, wikis, setActiveBook, setActiveTab } = useApp();
  const { sendMessage, isLoading } = useChat();
  const [kind, setKind] = useState<NoteKind>("all");
  const [bookId, setBookId] = useState<string | null>(null);
  const [notes, setNotes] = useState<ListedNote[] | null>(null);
  const [more, setMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ask, setAsk] = useState("");
  const turn = useRef(0);

  const read = useCallback(async (from: number) => {
    const mine = ++turn.current;
    setFailed(false);
    if (from === 0) setNotes(null);
    try {
      const got = await load(kind, from, bookId);
      if (mine !== turn.current) return;
      setNotes((n) => (from === 0 ? got : [...(n ?? []), ...got.filter((g) => !n?.some((x) => x.id === g.id))]));
      setMore(got.length === NOTES_PAGE);
    } catch {
      if (mine === turn.current) { setFailed(true); setNotes((n) => n ?? []); }
    }
  }, [kind, bookId, load]);

  useEffect(() => { void read(0); }, [read]);
  useEffect(() => {
    const again = () => void read(0);
    window.addEventListener("knowledge-entries-changed", again);
    return () => window.removeEventListener("knowledge-entries-changed", again);
  }, [read]);

  const wikiName = useMemo(() => new Map(wikis.map((w) => [w.id, w.name])), [wikis]);
  const app = { setActiveBook, setActiveTab };

  const askNotes = async () => {
    const q = ask.trim();
    if (!q || isLoading) return;
    setAsk("");
    setActiveTab("chat");
    try {
      // The words "in my notes" are what opens every notebook for the turn
      // (lib/moments.ts asksAboutNotes), and they show in Chat as sent.
      await sendMessage(`In my notes: ${q}`);
    } catch (e) {
      if (e instanceof NotSetUpError) return; // setup has opened itself
      toast.error("Couldn't ask just now. Try again.");
    }
  };

  const chip = (on: boolean) => `shrink-0 h-9 max-w-[12rem] truncate rounded-full border px-3.5 text-sm font-semibold ${on ? "border-primary bg-primary text-primary-foreground" : "border-outline-variant/20 bg-surface-container-low text-foreground hover:bg-surface-container-high"}`;

  return (
    <section aria-label="All notes">
      <form onSubmit={(e) => { e.preventDefault(); void askNotes(); }} className="mb-3 flex gap-2">
        <input
          value={ask}
          onChange={(e) => setAsk(e.target.value)}
          placeholder="Ask your notes a question"
          aria-label="Ask your notes a question"
          className="h-11 min-w-0 flex-1 rounded-xl border border-outline-variant/20 bg-surface-container-low px-4 text-base text-foreground placeholder:text-on-surface-variant/70 focus:outline-none focus:ring-2 focus:ring-primary/50 sm:text-sm"
        />
        <Button type="submit" className="h-11 shrink-0" disabled={!ask.trim() || isLoading}>Ask</Button>
      </form>

      <div role="group" aria-label="Show" className="hide-scrollbar -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <button type="button" aria-pressed={kind === "all" && !bookId} onClick={() => { setKind("all"); setBookId(null); }} className={chip(kind === "all" && !bookId)}>All</button>
        <button type="button" aria-pressed={kind === "moments"} onClick={() => setKind((k) => (k === "moments" ? "all" : "moments"))} className={chip(kind === "moments")}>Moments</button>
        {noteBooks.slice(0, 20).map((b) => (
          <button key={b.id} type="button" aria-pressed={bookId === b.id} onClick={() => setBookId((id) => (id === b.id ? null : b.id))} className={chip(bookId === b.id)}>{shortBookTitle(b.title)}</button>
        ))}
      </div>

      {notes === null ? (
        <div className="flex justify-center py-16"><Loader2 className="h-6 w-6 animate-spin text-on-surface-variant" aria-label="Loading your notes" /></div>
      ) : notes.length === 0 ? (
        <div className="mx-auto max-w-sm py-12 text-center text-sm text-on-surface-variant">
          {failed ? <>Your notes didn't load. <button type="button" onClick={() => void read(0)} className="font-semibold text-primary underline">Try again</button></>
            : kind === "moments" ? "No moments yet. Hold any message in Chat to keep the question, the answer and the page together."
            : "No notes here yet."}
        </div>
      ) : (
        <ul className="space-y-2">
          {notes.map((n) => {
            const book = books.find((b) => b.id === (n.place ? locatorBookId(n.place, books) : n.bookId));
            return (
              <li key={n.id} className="flex items-stretch overflow-hidden rounded-xl border border-outline-variant/15 bg-surface-container-low">
                <button type="button" onClick={() => openNote({ setActiveTab }, n.id)} className="flex min-w-0 flex-1 gap-3 p-3 text-left hover:bg-surface-container-high focus-visible:bg-surface-container-high focus-visible:outline-none">
                  {book && <span aria-hidden className="relative h-16 w-11 shrink-0 overflow-hidden rounded"><CardArt book={book} /></span>}
                  <span className="min-w-0 flex-1">
                    <span className="line-clamp-2 break-words text-sm font-bold leading-snug text-foreground">{n.title}</span>
                    {n.says && <span className="mt-0.5 line-clamp-2 break-words text-[13px] leading-snug text-on-surface-variant">{n.says}</span>}
                    <span className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-on-surface-variant">
                      <span className="truncate">{(n.wikiId && wikiName.get(n.wikiId)) || "No notebook"}</span>
                      <span aria-hidden>·</span>
                      <NoteDate at={n.at} className="shrink-0 tabular-nums" />
                    </span>
                  </span>
                </button>
                {n.place && book && (
                  <button
                    type="button"
                    onClick={() => openPassage(app, book.id, n.place!.page, n.place!.quote)}
                    aria-label={`Open this spot in ${shortBookTitle(book.title)}`}
                    className="flex w-16 shrink-0 flex-col items-center justify-center gap-0.5 border-l border-outline-variant/15 text-xs font-bold text-primary hover:bg-surface-container-high focus-visible:bg-surface-container-high focus-visible:outline-none"
                  >
                    <span className="material-symbols-outlined text-xl" aria-hidden>menu_book</span>
                    <LocatorPageText loc={n.place} book={book} />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {more && notes && notes.length > 0 && (
        <div className="mt-4 text-center"><Button variant="outline" onClick={() => void read(notes.length)}>Show more</Button></div>
      )}
    </section>
  );
}
