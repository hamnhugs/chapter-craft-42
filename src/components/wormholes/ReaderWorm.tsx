import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useApp } from "@/context/AppContext";
import ThemedWorm from "@/components/ThemedWorm";
import type { BookWormHandle } from "@/components/BookWorm";
import { readWormLevel } from "@/hooks/useBookWorm";
import { openPassage } from "@/lib/openPassage";
import type { BookDocument } from "@/types/library";
import { libraryOwner, turnOff, turnOn } from "@/lib/wormholes/engine";
import { forgetFinds, tripStore } from "@/lib/wormholes/manners";
import type { Wormhole } from "@/lib/wormholes/types";
import { travel } from "./travel";
import { useWormholes } from "./useWormholes";
import "@/styles/wormholes.css";

/**
 * The worm in the reader (docs/wormholes/README.md).
 *
 * It sits in a hole in the corner of the page. When another of your books
 * answers the same question as the page you are on, it comes up with it: both
 * passages, word for word, and a way through. What to make of the two is left
 * to the reader; the card gives no opinion of its own.
 */

/** How long a nudge stays before it folds back into the hole. */
const NUDGE_MS = 12_000;
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";
const main = `h-11 px-4 rounded-full bg-primary text-primary-foreground font-label text-sm font-bold ${focusRing}`;
const quiet = `h-11 px-3 rounded-full font-label text-sm font-semibold text-on-surface-variant hover:text-foreground ${focusRing}`;

const titleOf = (books: readonly BookDocument[], id: string) => books.find((b) => b.id === id)?.title || "another book";
const says = (l: Wormhole) => (l.kind === "clash" ? "disagrees" : "agrees");

interface Props {
  book: BookDocument;
  page: number;
  pageText: ((page: number) => Promise<string>) | null;
  /** The phone's controls are up: sit above them. */
  raised: boolean;
  /** Phone, controls hidden: only come up with something to say. */
  shy: boolean;
  /** Light these words on the open page. */
  onShowWords: (quote: string | null) => void;
  onAsk: (text: string) => void;
}

const ReaderWorm: React.FC<Props> = ({ book, page, pageText, raised, shy, onShowWords, onAsk }) => {
  const app = useApp();
  const { books } = app;
  const [level] = useState(readWormLevel);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const worm = useRef<BookWormHandle>(null);
  const card = useRef<HTMLDivElement>(null);
  const holeButton = useRef<HTMLButtonElement>(null);
  const w = useWormholes({ book, books, page, pageText, enabled: level !== "hidden" });
  const { reading, links, looking, nudge } = w;
  const trip = useSyncExternalStore(tripStore.subscribe, tripStore.get);

  const link = links[Math.min(at, links.length - 1)] as Wormhole | undefined;

  useEffect(() => { setOpen(false); setAt(0); }, [book.id, page]);
  // A third book ends the trip. (On the way out, `book` is still the first.)
  useEffect(() => { if (trip && trip.toBookId !== book.id && trip.from.bookId !== book.id) tripStore.set(null); }, [trip, book.id]);
  useEffect(() => {
    if (!nudge) return;
    worm.current?.glint();
    worm.current?.pop(1);
    const t = window.setTimeout(w.settle, NUDGE_MS);
    return () => window.clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nudge]);
  useEffect(() => {
    onShowWords(open && link ? link.here.quote : null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, link?.id]);
  useEffect(() => {
    if (!open) return;
    card.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      holeButton.current?.focus();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (level === "hidden") return null;

  const show = () => { w.opened(); worm.current?.pet(); setOpen(true); };
  const goThrough = (l: Wormhole) => {
    const from = { bookId: book.id, page, quote: l.here.quote, title: book.title };
    setOpen(false);
    travel(l.here.quote, l.there.quote, () => {
      tripStore.set({ from, toBookId: l.there.bookId });
      openPassage(app, l.there.bookId, l.there.page, l.there.quote);
    });
  };
  const goBack = () => {
    if (!trip) return;
    const { from } = trip;
    travel("", from.quote, () => {
      tripStore.set(null);
      openPassage(app, from.bookId, from.page, from.quote);
    });
  };
  const ask = (l: Wormhole) => {
    const other = titleOf(books, l.there.bookId);
    setOpen(false);
    onAsk(`${l.question}\n\n> ${l.here.quote}\n— ${book.title}, p. ${l.here.page}\n\n> ${l.there.quote}\n— ${other}\n\n`);
  };

  const mood = looking === "looking" ? "think" : nudge ? "cheer" : open ? "watch" : "idle";
  const up = open || !!nudge || looking === "looking" || reading.state === "off";
  const others = books.filter((b) => b.id !== book.id && b.chapters.length).length;

  return (
    <>
      {trip && trip.toBookId === book.id && (
        <div className="absolute left-3 z-20 max-w-[calc(100%-1.5rem)]" style={{ top: "calc(env(safe-area-inset-top) + 3.5rem)" }}>
          <button type="button" onClick={goBack} className={`${main} flex items-center gap-1.5 max-w-full shadow-lg`}>
            <span className="material-symbols-outlined text-[20px]" aria-hidden>undo</span>
            <span className="truncate">Back to {trip.from.title}, p. {trip.from.page}</span>
          </button>
        </div>
      )}

      <div
        className="wormhole-dock absolute right-3 z-20"
        data-up={up || undefined}
        data-kind={links.length ? links[0].kind : undefined}
        data-away={(shy && !nudge && !open) || undefined}
        style={{ bottom: raised ? "calc(var(--cc-dock-h) + env(safe-area-inset-bottom) + 5.25rem)" : "calc(env(safe-area-inset-bottom) + 0.75rem)" }}
      >
        {nudge && !open && (
          <button type="button" onClick={show} className={`wormhole-says ${focusRing}`}>
            <b>{titleOf(books, nudge.there.bookId)}</b> {says(nudge)}
          </button>
        )}
        <button
          ref={holeButton}
          type="button"
          className={`wormhole ${focusRing}`}
          aria-expanded={open}
          aria-label={links.length ? `Bookworm: ${links.length === 1 ? "one link" : `${links.length} links`} from this page to your other books` : "Bookworm: links to your other books"}
          onClick={() => (open ? setOpen(false) : show())}
        >
          <span className="wormhole-ring" aria-hidden />
          <span className="wormhole-body" aria-hidden>
            <ThemedWorm ref={worm} mood={mood} calm={level === "calm"} size={54} className="h-auto" />
          </span>
          {links.length > 0 && !nudge && <span className="wormhole-count" aria-hidden>{links.length}</span>}
        </button>
      </div>
      <div className="sr-only" role="status">{nudge ? `${titleOf(books, nudge.there.bookId)} ${says(nudge)} with this page.` : ""}</div>

      {open && (
        <div
          ref={card}
          tabIndex={-1}
          role="dialog"
          aria-label="Links to your other books"
          className="wormhole-card absolute right-3 z-30 outline-none"
          data-pair={link ? "" : undefined}
          style={{ bottom: raised ? "calc(var(--cc-dock-h) + env(safe-area-inset-bottom) + 5.25rem)" : "calc(env(safe-area-inset-bottom) + 0.75rem)" }}
        >
          <button type="button" onClick={() => setOpen(false)} className={`absolute right-1.5 top-1.5 grid h-11 w-11 place-items-center rounded-full text-on-surface-variant hover:text-foreground ${focusRing}`} aria-label="Close">
            <span className="material-symbols-outlined text-[20px]" aria-hidden>close</span>
          </button>

          {link ? (
            <>
              <h2 className="wormhole-question">{link.question}</h2>
              <div className="wormhole-sides">
              <Side label="This page" answer={link.here.answer} quote={link.here.quote} />
              <Side
                label={titleOf(books, link.there.bookId)}
                answer={link.there.answer}
                quote={link.there.quote}
                there
              />
              </div>
              <div className="wormhole-actions">
                <button type="button" className={main} onClick={() => goThrough(link)}>Go to that page</button>
                <button type="button" className={quiet} onClick={() => ask(link)}>Ask Chat</button>
                <button type="button" className={quiet} onClick={() => { w.dismiss(link); setAt(0); }}>Not a real link</button>
                {links.length > 1 && (
                  <button type="button" className={quiet} onClick={() => setAt((n) => (n + 1) % links.length)}>
                    Next ({Math.min(at, links.length - 1) + 1} of {links.length})
                  </button>
                )}
              </div>
            </>
          ) : reading.state === "off" ? (
            <>
              <h2 className="wormhole-question">Shall I read your library?</h2>
              <p>I'll read all your books once. After that, when you're on a page and another of your books answers the same question, I'll come up and show you both.</p>
              <p>The reading happens on this device, after one download of about 45 MB. To check a page I send it, with a few matching passages, to your background model: three short calls.</p>
              <div className="mt-4 flex flex-wrap gap-1">
                <button type="button" className={main} disabled={others === 0} onClick={turnOn}>Read my library</button>
                <button type="button" className={quiet} onClick={() => setOpen(false)}>Not now</button>
              </div>
              {others === 0 && <p>Add a second book with chapters first, so there is something to compare.</p>}
            </>
          ) : reading.state === "starting" || reading.state === "reading" ? (
            <>
              <h2 className="wormhole-question">{reading.state === "starting" ? "Getting ready to read" : "Reading your library"}</h2>
              <div className="my-3 h-1.5 overflow-hidden rounded-full bg-surface-container-highest" role="progressbar" aria-label="Progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent(reading)}>
                <div className="h-full bg-primary" style={{ width: `${percent(reading)}%` }} />
              </div>
              <p>{reading.state === "reading" ? `${reading.done} of ${reading.total} chapters. ` : ""}Keep the app open and carry on reading. If you leave, I'll pick up where I stopped.</p>
              <StopButton />
            </>
          ) : reading.state === "failed" ? (
            <>
              <h2 className="wormhole-question">I had to stop</h2>
              <p>{reading.message}</p>
              <button type="button" className={`${main} mt-4`} onClick={turnOn}>Try again</button>
            </>
          ) : (
            <>
              <h2 className="wormhole-question">{NOTHING[looking].title}</h2>
              <p>{NOTHING[looking].body(others)}</p>
              {(looking === "waiting" || looking === "failed") && <button type="button" className={`${main} mt-4`} onClick={w.lookNow}>Check this page</button>}
              <StopButton />
            </>
          )}
        </div>
      )}
    </>
  );
};

const percent = (r: { state: "starting"; percent: number } | { state: "reading"; done: number; total: number }) =>
  r.state === "starting" ? r.percent : Math.round((r.done / Math.max(1, r.total)) * 100);

const NOTHING: Record<ReturnType<typeof useWormholes>["looking"], { title: string; body: (n: number) => string }> = {
  waiting: { title: "I haven't checked this page yet", body: (n) => `I check a page once you've been on it for a few seconds, against your other ${n === 1 ? "book" : `${n} books`}.` },
  looking: { title: "Checking this page", body: (n) => `Comparing what it says with your other ${n === 1 ? "book" : `${n} books`}.` },
  done: { title: "Nothing for this page", body: (n) => `I compared it with your other ${n === 1 ? "book" : `${n} books`} and found no passage that answers the same question. Most pages are like that.` },
  short: { title: "Not much to go on here", body: () => "This page has too few words to compare." },
  "no-model": { title: "I need a model to compare pages", body: () => "Add a model key in Settings, under AI Models & Keys. Then come back to this page." },
  failed: { title: "That check didn't work", body: () => "Your background model didn't answer. Try again, or pick another one in Settings, under AI Models & Keys." },
};

const StopButton: React.FC = () => (
  <button
    type="button"
    className={`${quiet} mt-2 -ml-3`}
    onClick={() => { const uid = libraryOwner(); forgetFinds(uid); void turnOff(uid); }}
  >
    Stop and forget my library
  </button>
);

const Side: React.FC<{ label: string; answer: string; quote: string; there?: boolean }> = ({ label, answer, quote, there }) => (
  <figure className="wormhole-side" data-there={there || undefined}>
    <figcaption>
      <span className="truncate">{label}</span>
      <b>{answer === "yes" ? "Yes" : "No"}</b>
    </figcaption>
    <blockquote>{quote}</blockquote>
  </figure>
);

export default ReaderWorm;
