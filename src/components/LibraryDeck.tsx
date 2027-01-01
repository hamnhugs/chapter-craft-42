import React, { startTransition, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import BookFiguresSection from "@/components/BookFiguresSection";
import * as MenuPrimitive from "@radix-ui/react-dropdown-menu";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { BookDocument } from "@/types/library";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { useApp } from "@/context/AppContext";
import { useAuth } from "@/hooks/useAuth";
import { useChatSettings } from "@/hooks/useChatSettings";
import { playSound } from "@/lib/sounds";
import { bookProfile } from "@/lib/bookProfile";
import { CardEntry, CardSort, MAX_LEVEL, readTimeLabel, readingNow, sortCards, toCard } from "@/lib/bookCard";
import { ART_H, ART_W, coverArt } from "@/lib/coverArt";
import { categoryColor } from "@/lib/categoryColors";
import { seedOf } from "@/lib/bookProfile";
import { loadLastPage } from "@/hooks/useReaderPrefs";
import type { BookFolder } from "@/lib/bookFolders";
import { BOOK_CONTEXT_MAX_BOOKS, bookContextStore, bookHasCatalog } from "@/lib/chatBooks";
import { catalogJobs } from "@/lib/catalogJobs";
import { useShelfMarks, type ShelfMark } from "@/lib/shelfMarks";
import { useCoverage, useReadingLog } from "@/hooks/useReadingTimer";
import CoverageMap from "@/components/CoverageMap";
import { coverage } from "@/lib/coverage/store";
import { openPassage } from "@/lib/openPassage";
import { NO_ACTIVITY, readingLog } from "@/lib/readingLog";
import { spanOfDays, timeSpent, idleLabel, worthAsking } from "@/lib/bookUse";
import LibraryTidy from "@/components/LibraryTidy";
import ShelfGallery, { type GalleryHandle, type GalleryShelf } from "@/components/ShelfGallery";
import { canFly, Flight, seatsOf, type Flyer } from "@/lib/bookFlight";
import { isUnfinishedPaper, paperFraction, paperMeta, paperProgressLabel } from "@/lib/paperBook";

/**
 * The library: a gallery of bookcases, and the shelf you opened.
 *
 * At rest there is one thing on the page, the gallery (ShelfGallery): swipe
 * through the shelves, tap one. It opens where it stands: its books come off
 * the planks, turn to face you and settle into a grid (lib/bookFlight.ts).
 * Closing is the same trip backwards.
 *
 * Everything else lives inside the shelf it belongs to. "All books" is a
 * bookcase like the others, and the sorting, filters and tidying-up are in
 * there. Putting books on a shelf happens on that shelf. Opening a shelf only
 * looks at it; what Chat has loaded changes only through "Ask Chat".
 *
 * While the search box has words in it the results stand here instead, and the
 * gallery (or the open shelf) comes back when it is cleared.
 */

/** Cards mounted at once. The grid grows by this much as you near the end —
 *  a thousand-book library must not mount a thousand covers up front. */
const PAGE = 60;
const SORT_KEY = "vault_deck_sort";
const DECK_KEY = "vault_deck_tab";
/** Enough to fill any window on the way in. */
const FIRST_ROWS = 24;
/** The automatic tab: books in progress. Not a book_folders row. */
const NOW_ID = "__reading_now__";
/** The other automatic tab: paper books still being scanned. Only there when
 *  there is one. */
const UNFINISHED_ID = "__unfinished__";
/** Books waiting for a shelf. Not a shelf itself, so nothing can be lost on it. */
const LOOSE_ID = "__not_sorted__";
const SLOTS = BOOK_CONTEXT_MAX_BOOKS;
const ALL_ID = "__all__";
/** The shelf that is open, for this visit: reading a book and coming back
 *  finds the shelf as it was left. */
const OPEN_KEY = "vault_deck_open";
/** Past this many shelves the "All shelves" list gets a filter box. */
const FILTER_SHELVES_FROM = 8;

const SORTS: { id: CardSort; label: string; icon: string }[] = [
  { id: "recent", label: "Newest", icon: "schedule" },
  { id: "used", label: "Last used", icon: "history" },
  { id: "level", label: "Level", icon: "trending_up" },
  { id: "tier", label: "Size", icon: "layers" },
  { id: "name", label: "A–Z", icon: "sort_by_alpha" },
];

/** Page-one cover when the book has one; otherwise generated art in the
 *  book's category colour, the same every time for the same book. */
export const CardArt: React.FC<{ book: BookDocument; className?: string }> = ({ book, className = "" }) => {
  const art = useMemo(() => (book.coverImageUrl ? null : coverArt(seedOf(book.id))), [book.coverImageUrl, book.id]);
  // A signed URL can expire or a file can go missing; the generated art is
  // always available as the stand-in.
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [book.coverImageUrl]);
  const c = categoryColor(book.category);
  if (book.coverImageUrl && !broken) {
    return (
      <img
        src={book.coverImageUrl}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setBroken(true)}
        className={`absolute inset-0 w-full h-full object-cover object-top ${className}`}
      />
    );
  }
  const shapes = art ?? coverArt(seedOf(book.id));
  const tone = {
    ground: `color-mix(in srgb, ${c} 26%, hsl(var(--surface-container-highest)))`,
    figure: `color-mix(in srgb, ${c} 62%, hsl(var(--background)))`,
    accent: c,
  };
  return (
    <svg
      viewBox={`0 0 ${ART_W} ${ART_H}`}
      preserveAspectRatio="xMidYMid slice"
      className={`absolute inset-0 w-full h-full ${className}`}
      style={{ background: tone.ground }}
      aria-hidden
    >
      {shapes.shapes.map((sh, i) =>
        sh.k === "circle" ? <circle key={i} cx={sh.cx} cy={sh.cy} r={sh.r} fill={tone[sh.tone]} />
        : sh.k === "rect" ? <rect key={i} x={sh.x} y={sh.y} width={sh.w} height={sh.h} fill={tone[sh.tone]} />
        : <path key={i} d={sh.d} fill={tone[sh.tone]} />,
      )}
    </svg>
  );
};

/** Pages really read. The odd blank page doesn't keep a finished book open. */
const cardPages = (b: BookDocument) => { const c = coverage.of(b); return c.pct === 100 ? b.pageCount : c.pagesRead; };

const LevelMeter: React.FC<{ card: CardEntry; className?: string }> = ({ card, className = "" }) => (
  <span className={`cc-meter ${className}`} data-full={card.level.maxed || undefined} aria-hidden>
    <span style={{ width: `${Math.round(card.level.fill * 100)}%` }} />
  </span>
);

type UseFilter = "all" | "unopened" | "reading" | "quiet";
const USE_FILTERS: { id: UseFilter; label: string; icon: string }[] = [
  { id: "all", label: "All", icon: "apps" },
  { id: "unopened", label: "Not opened", icon: "book" },
  { id: "reading", label: "In use", icon: "auto_stories" },
  { id: "quiet", label: "Quiet", icon: "bedtime" },
];
const passesUse = (c: CardEntry, f: UseFilter) =>
  f === "all" || (f === "reading" ? c.use?.state === "active" : c.use?.state === f);

const MENU_CLEARANCE = { top: 56, bottom: 72, left: 10, right: 10 };

/** The shelf a card can be put on or taken off from its menu. */
interface OpenShelf { id: string; name: string; mark?: ShelfMark }

interface CardActions {
  onInfo: (id: string) => void;
  onRead: (book: BookDocument) => void;
  onAskChat: (book: BookDocument) => void;
  onToggleShelf: (book: BookDocument, shelf: OpenShelf) => void;
  /** Choose its shelves; only where no shelf is open. */
  onShelves: (id: string) => void;
}

const BookCardTile: React.FC<{
  card: CardEntry;
  busy?: string | null;
  /** A card in a shelf slot: art and title only. */
  compact?: boolean;
  /** The open shelf, when it is one you fill by hand. */
  shelf?: OpenShelf | null;
  actions: CardActions;
  highlight?: (text: string) => React.ReactNode;
}> = React.memo(({ card, busy, compact, shelf, actions, highlight }) => {
  const { book, tier, level } = card;
  const time = readTimeLabel(book.pageCount);
  const use = isUnfinishedPaper(book) ? undefined : card.use;
  const spent = card.activity ? card.activity.readMs + card.activity.listenMs : 0;
  const fresh = !compact && level.pct === 0 && use?.state !== "active" && Date.now() - book.addedAt < 3 * 86_400_000;
  const onShelf = !!shelf && book.folderIds.includes(shelf.id);
  // A paper book still being scanned: its own frame, and its own numbers —
  // pages in, not a level, because nobody knows yet how long it will be.
  const paper = isUnfinishedPaper(book) ? paperMeta(book) : null;
  const paperPart = paper ? paperFraction(paper) : null;
  // OPEN ON TAP, NOT ON TOUCH-DOWN — the same fix as PromptSwitcher, for the
  // same reason: Radix opens a DropdownMenu from `onPointerDown`, so on a
  // phone the finger that lands on a card to SCROLL THE LIBRARY had already
  // opened its menu. `preventDefault()` there skips Radix's toggle and the
  // menu is driven from `onClick`, which the browser withholds when the touch
  // turned into a scroll.
  //
  // And it is not modal: a modal menu locks scrolling and swallows the next
  // tap anywhere, which made one stray menu stop the whole Library. Open, it
  // now gets out of the way of a scroll or a tap elsewhere.
  const [menuOpen, setMenuOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest(".cc-card-menu")) return;
      setMenuOpen(false);
    };
    window.addEventListener("scroll", close, { capture: true, passive: true });
    return () => window.removeEventListener("scroll", close, { capture: true });
  }, [menuOpen]);
  return (
    <DropdownMenu open={menuOpen} onOpenChange={setMenuOpen} modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          ref={trigger}
          type="button"
          onPointerDown={(e) => e.preventDefault()}
          onClick={() => setMenuOpen((v) => !v)}
          data-deck-card
          data-book={book.id}
          data-tier={tier.id}
          data-compact={compact || undefined}
          data-paper={paper ? "open" : undefined}
          data-use={use?.state}
          className="cc-card w-full"
          aria-label={paper
            ? `${book.title} — unfinished paper book, ${paperProgressLabel(paper)}`
            : `${book.title} — ${tier.label}, level ${level.level}${level.maxed ? " (finished)" : ""}${use ? (use.state === "unopened" ? ", not opened yet" : `, last used ${idleLabel(use)}`) : ""}${onShelf ? `, on ${shelf!.name}` : ""}`}
        >
          {paper
            ? <span className="cc-card-cost" title="A paper book you are still scanning"><span className="material-symbols-outlined" aria-hidden>photo_camera</span></span>
            : time && <span className="cc-card-cost" title={`About ${time} to read`}>{time}</span>}
          {onShelf && !compact && (
            <span
              className="cc-card-onshelf"
              style={shelf!.mark ? { background: shelf!.mark.color, color: shelf!.mark.ink } : undefined}
              title={`On ${shelf!.name}`}
            >
              <span className="material-symbols-outlined" aria-hidden>check</span>
            </span>
          )}
          <span className="cc-card-face">
            <span className="cc-card-art">
              <CardArt book={book} />
              {paper ? <span className="cc-ribbon" data-paper>Unfinished</span> : fresh && <span className="cc-ribbon">New</span>}
              {!busy && use?.state === "unopened" && <span className="cc-card-band" aria-hidden>{!compact && "Not opened"}</span>}
              {!busy && use?.state === "quiet" && <span className="cc-card-moon" aria-hidden><span className="material-symbols-outlined">bedtime</span></span>}
              {busy && (
                <span className="absolute inset-x-0 bottom-0 px-1.5 py-1 text-[10px] font-bold text-center text-white bg-black/65 backdrop-blur-sm">
                  {busy}
                </span>
              )}
            </span>
            <span className="cc-card-name">{highlight ? highlight(book.title) : book.title}</span>
            {!compact && (paper ? (
              <span className="cc-card-level" data-paper>
                <span className="truncate">{paperProgressLabel(paper)}</span>
                {paperPart !== null && (
                  <span className="cc-meter" aria-hidden><span style={{ width: `${Math.round(paperPart * 100)}%` }} /></span>
                )}
              </span>
            ) : (
              <span className="cc-card-level">
                <span className="shrink-0">{level.maxed ? "MAX" : `Lv ${level.level}`}</span>
                <LevelMeter card={card} />
              </span>
            ))}
            {!compact && use && (
              <span className="cc-card-use" data-use={use.state}>
                <span className="truncate">{use.state === "unopened" ? `Added ${use.idleDays === 0 ? "today" : `${spanOfDays(Math.floor((Date.now() - book.addedAt) / 86_400_000))} ago`}` : idleLabel(use)}</span>
                {spent >= 60_000 && <span className="shrink-0">{spent >= 36_000_000 ? `${Math.floor(spent / 3_600_000)}h` : timeSpent(spent)}</span>}
              </span>
            )}
          </span>
        </button>
      </DropdownMenuTrigger>
      {/* Beside the card where there is width for it, under it on a phone —
          and never under the app bar or the dock. */}
      <DropdownMenuContent
        side={typeof window !== "undefined" && window.innerWidth >= 640 ? "right" : "bottom"}
        align="center"
        sideOffset={10}
        collisionPadding={MENU_CLEARANCE}
        className="cc-card-menu"
        aria-label={`Actions for ${book.title}`}
        // A tap on the card that owns the menu is the card's own toggle; left
        // to dismiss as well, it would close and immediately reopen.
        onInteractOutside={(e) => {
          const target = e.detail.originalEvent.target;
          if (target instanceof Node && trigger.current?.contains(target)) e.preventDefault();
        }}
      >
        <MenuPrimitive.Item asChild onSelect={() => actions.onInfo(book.id)}>
          <button type="button" className="cc-btn3d" data-tone="quiet">
            <span className="material-symbols-outlined" aria-hidden>info</span> Info
          </button>
        </MenuPrimitive.Item>
        <MenuPrimitive.Item asChild onSelect={() => actions.onRead(book)}>
          <button type="button" className="cc-btn3d">
            <span className="material-symbols-outlined" aria-hidden>{paper ? "photo_camera" : "auto_stories"}</span>
            {paper ? "Keep scanning" : level.pct > 0 && !level.maxed ? "Continue" : "Read"}
          </button>
        </MenuPrimitive.Item>
        <MenuPrimitive.Item asChild onSelect={() => actions.onAskChat(book)}>
          <button type="button" className="cc-btn3d" data-tone="accent">
            <span className="material-symbols-outlined" aria-hidden>psychology</span> Ask Chat
          </button>
        </MenuPrimitive.Item>
        {!shelf && !paper && (
          <MenuPrimitive.Item asChild onSelect={() => actions.onShelves(book.id)}>
            <button type="button" className="cc-btn3d" data-tone="quiet">
              <span className="material-symbols-outlined" aria-hidden>shelves</span> Shelves
            </button>
          </MenuPrimitive.Item>
        )}
        {shelf && (
          <MenuPrimitive.Item asChild onSelect={() => actions.onToggleShelf(book, shelf)}>
            <button type="button" className="cc-btn3d" data-tone="quiet">
              <span className="material-symbols-outlined" aria-hidden>{onShelf ? "remove" : "add"}</span>
              <span className="truncate">{onShelf ? `Take off ${shelf.name}` : `Add to ${shelf.name}`}</span>
            </button>
          </MenuPrimitive.Item>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
});
BookCardTile.displayName = "BookCardTile";

/**
 * A shelf card while books are being chosen for Chat: one tap toggles it in
 * or out. It is a toggle button (aria-pressed), not a checkbox in a form —
 * the whole card is the target, so a thumb never has to find a small box.
 * `--i` staggers the deal-in; `data-burst` replays the pick flourish.
 */
const PickTile: React.FC<{
  card: CardEntry;
  index: number;
  picked: boolean;
  /** Set for a moment when a pick was refused (the shelf is full). */
  refused: boolean;
  onToggle: (id: string) => void;
  /** What picked and not picked mean here, read out. */
  says?: [string, string];
}> = React.memo(({ card, index, picked, refused, onToggle, says = ["going to Chat", "left out"] }) => {
  const { book, tier } = card;
  return (
    <button
      type="button"
      className="cc-card cc-pick w-full"
      data-tier={tier.id}
      data-compact
      data-picked={picked || undefined}
      data-refused={refused || undefined}
      aria-pressed={picked}
      aria-label={`${book.title}${picked ? ` — ${says[0]}` : ` — ${says[1]}`}`}
      style={{ "--i": index } as React.CSSProperties}
      onClick={() => onToggle(book.id)}
    >
      <span className="cc-pick-badge" aria-hidden>
        <span className="material-symbols-outlined">check</span>
      </span>
      <span className="cc-card-face">
        <span className="cc-card-art"><CardArt book={book} /></span>
        <span className="cc-card-name">{book.title}</span>
      </span>
    </button>
  );
});
PickTile.displayName = "PickTile";

/** A short buzz under the thumb where the device has one (Android); a no-op
 *  everywhere else, and never when motion is turned down. */
function tick(ms = 8) {
  try {
    if (typeof window === "undefined" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    navigator.vibrate?.(ms);
  } catch { /* not allowed here */ }
}

/** Downscale a picked image to a cover-sized JPEG. */
async function imageToCover(file: File): Promise<Blob | null> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 420 / bitmap.width);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    return await new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
  } catch {
    return null;
  }
}

export interface DeckHandlers {
  onRead: (book: BookDocument) => void;
  onDetect: (book: BookDocument) => void;
  onExtractFigures: (book: BookDocument) => void;
  onRemove: (book: BookDocument) => void;
  onRename: (book: BookDocument, title: string) => void;
}

const BookProfileDialog: React.FC<{
  card: CardEntry | null;
  shelves: BookFolder[];
  softDelete: boolean;
  busy?: string | null;
  handlers: DeckHandlers;
  onClose: () => void;
}> = ({ card, shelves, softDelete, busy, handlers, onClose }) => {
  const app = useApp();
  const { toggleBookShelf, setBookCover, loadFocus } = app;
  const covered = useCoverage();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const coverInput = useRef<HTMLInputElement>(null);
  const book = card?.book ?? null;

  useEffect(() => { setRenaming(false); }, [book?.id]);

  const profile = useMemo(() => {
    void covered; // a new number whenever the record changes
    if (!book) return null;
    return bookProfile({
      book,
      shelfNames: new Map(shelves.map((s) => [s.id, s.name])),
      lastPage: Math.max(loadLastPage(book.id), 0) > 1 ? loadLastPage(book.id) : card?.activity?.lastPage ?? 0,
      readPct: coverage.of(book).pct,
    });
  }, [book, shelves, card?.activity?.lastPage, covered]);

  if (!card || !book || !profile) {
    return <Dialog open={false} onOpenChange={() => onClose()}><DialogContent /></Dialog>;
  }
  const { tier, level } = card;
  const isPdf = book.fileName.toLowerCase().endsWith(".pdf");
  const time = readTimeLabel(book.pageCount);

  const commitRename = () => {
    const next = draft.trim();
    if (next && next !== book.title) handlers.onRename(book, next);
    setRenaming(false);
  };

  const pickCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    const blob = await imageToCover(file);
    if (!blob) { toast.error("That image couldn't be read."); return; }
    const ok = await setBookCover(book.id, blob);
    if (ok) toast.success("Cover updated");
    else toast.error("Couldn't save the cover — try again in a moment.");
  };

  // "Ask Chat" means the same on a book as on a shelf: take this to the
  // chat. It used to point the reader at the book and switch tabs, which left
  // Chat discussing whatever shelf was loaded instead.
  const askCounsel = () => {
    onClose();
    void loadFocus({ kind: "books", bookIds: [book.id], neurons: { kind: "keep" } });
  };

  const stats: { label: string; value: string; icon: string }[] = [
    ...profile.stats,
    ...(time ? [{ label: "to read", value: time, icon: "hourglass_top" }] : []),
  ];

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent
        className="max-w-2xl max-h-[min(92dvh,calc(100dvh-1.5rem))] overflow-y-auto p-0 gap-0"
        // Opening must not drop focus (and a focus ring) on the rename pencil.
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        {/* Phone: a small card beside the title, everything else full width
            under it. Wider: the card large in its own column. */}
        <div className="grid grid-cols-[5.5rem_minmax(0,1fr)] sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)] sm:grid-rows-[auto_1fr] items-start gap-x-4 gap-y-3 sm:gap-x-5 p-4 sm:p-5">
          <div className="sm:row-span-2">
            <div className="cc-card pointer-events-none" data-tier={tier.id}>
              {time && <span className="cc-card-cost">{time}</span>}
              <span className="cc-card-face">
                <span className="cc-card-art"><CardArt book={book} /></span>
                <span className="cc-card-level !pt-2">
                  <span className="shrink-0">{level.maxed ? "MAX" : `Lv ${level.level}`}</span>
                  <LevelMeter card={card} />
                </span>
              </span>
            </div>
          </div>

          {/* pr: clear of the close button on a phone. */}
          <div className="min-w-0 flex flex-col gap-2 sm:gap-3 pr-6 sm:pr-4">
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest">
              <span className="px-2 py-0.5 rounded-full bg-accent/15 text-accent">{tier.label}</span>
              {profile.category && (
                <span className="px-2 py-0.5 rounded-full bg-surface-container-highest text-on-surface-variant inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full" style={{ background: categoryColor(profile.category) }} aria-hidden />
                  {profile.category}
                </span>
              )}
              {profile.provenance && (
                <span className="px-2 py-0.5 rounded-full bg-surface-container-highest text-on-surface-variant normal-case tracking-normal font-medium">
                  {profile.provenance}
                </span>
              )}
            </div>

            {renaming ? (
              <form onSubmit={(e) => { e.preventDefault(); commitRename(); }} className="flex gap-2">
                <input
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onBlur={commitRename}
                  onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setRenaming(false); } }}
                  aria-label="Book title"
                  className="flex-1 min-w-0 rounded-lg bg-surface-container-high border border-outline-variant/30 px-3 py-1.5 text-lg font-bold text-foreground"
                />
              </form>
            ) : (
              <DialogTitle className="font-headline text-lg sm:text-2xl leading-tight text-foreground">
                {book.title}
                <button
                  type="button"
                  onClick={() => { setDraft(book.title); setRenaming(true); }}
                  className="ml-2 align-middle text-on-surface-variant hover:text-primary"
                  aria-label="Rename this book"
                  title="Rename"
                >
                  <span className="material-symbols-outlined text-[18px]">edit</span>
                </button>
              </DialogTitle>
            )}
            <DialogDescription className="sr-only">
              Profile for {book.title}: level, stats, summary and actions.
            </DialogDescription>
          </div>

          <div className="min-w-0 flex flex-col gap-3 col-span-2 sm:col-span-1 sm:col-start-2">
            {/* The two things people open a profile to do, before anything
                that needs scrolling to on a short screen. */}
            <div className="flex flex-wrap gap-2 pb-1">
              <button type="button" className="cc-btn3d flex-1 min-w-[7rem] whitespace-nowrap max-sm:!px-3" data-size="lg" onClick={() => { onClose(); handlers.onRead(book); }}>
                <span className="material-symbols-outlined" aria-hidden>auto_stories</span>
                {profile.progress ? "Continue" : "Read"}
              </button>
              <button type="button" className="cc-btn3d flex-1 sm:flex-none whitespace-nowrap max-sm:!px-3" data-tone="accent" data-size="lg" onClick={askCounsel}>
                <span className="material-symbols-outlined" aria-hidden>psychology</span>
                Ask Chat
              </button>
              {/* Chapters are what Listen, Chat and the catalog all stand on, so
                  finding them sits with the main actions, not in the foot. */}
              {isPdf && (
                <button type="button" className="cc-btn3d flex-1 min-w-[12rem] whitespace-nowrap max-sm:!px-3" data-tone="quiet" data-size="lg" disabled={!!busy} onClick={() => handlers.onDetect(book)}>
                  <span className="material-symbols-outlined" aria-hidden>account_tree</span>
                  {book.chapters.length > 0 ? "Re-detect chapters" : "Detect chapters"}
                </button>
              )}
            </div>
            {/* Right under the button that started it. */}
            {busy && (
              <div className="rounded-lg bg-surface-container-high px-3 py-2 text-xs text-on-surface-variant flex items-center gap-2" role="status">
                <span className="material-symbols-outlined text-[16px] animate-spin" aria-hidden>progress_activity</span>
                {busy}
              </div>
            )}
            {/* Level: what it is, and what gets you the next one. */}
            <div className="rounded-xl bg-surface-container-high p-3">
              <div className="flex items-center justify-between text-xs font-bold text-foreground">
                <span>{level.maxed ? "Finished — max level" : `Level ${level.level} of ${MAX_LEVEL}`}</span>
                <span className="text-on-surface-variant font-medium">
                  {profile.progress ? `page ${profile.progress.page} of ${profile.progress.pages}` : card.use && card.use.state !== "unopened" ? "opened" : "not started"}
                </span>
              </div>
              <LevelMeter card={card} className="mt-2 !h-3 block" />
              {!level.maxed && level.pagesToNext > 0 && (
                <p className="mt-1.5 text-[11px] text-on-surface-variant">
                  Read {level.pagesToNext} more page{level.pagesToNext === 1 ? "" : "s"} to level {level.level + 1}.
                </p>
              )}
            </div>

            <CoverageMap key={book.id} book={book} place={profile.progress?.page ?? 0} onOpen={(page) => { onClose(); openPassage(app, book.id, page); }} />

            {card.activity && card.use && (
              <div className="rounded-xl bg-surface-container-high p-3">
                <p className="text-xs font-bold text-foreground">
                  {card.use.state === "unopened" ? "You haven't opened this yet"
                    : card.use.undated ? "Opened before the app kept count"
                    : card.use.idleDays === 0 ? "Used today" : `Last used ${spanOfDays(card.use.idleDays)} ago`}
                </p>
                {card.activity.opens > 0 && (
                  <dl className="mt-2 grid grid-cols-3 gap-2 text-center">
                    {([
                      ["reading", timeSpent(card.activity.readMs)],
                      ["listening", timeSpent(card.activity.listenMs)],
                      [card.activity.opens === 1 ? "time opened" : "times opened", String(card.activity.opens)],
                    ] as const).map(([label, value]) => (
                      <div key={label} className="flex min-w-0 flex-col-reverse">
                        <dt className="text-[11px] text-on-surface-variant">{label}</dt>
                        <dd className="text-sm font-bold tabular-nums text-foreground">{value}</dd>
                      </div>
                    ))}
                  </dl>
                )}
                {card.activity.openedBefore && card.activity.opens > 0 && (
                  <p className="mt-1.5 text-[11px] text-on-surface-variant">Counted since {new Date(readingLog.since()).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })}. You read some of it before then.</p>
                )}
              </div>
            )}

            <div className={`grid gap-2 ${stats.length === 4 ? "grid-cols-4" : "grid-cols-3"}`}>
              {stats.slice(0, 6).map((s) => (
                <div key={s.label} className="min-w-0 rounded-xl bg-surface-container-high px-1.5 py-2 text-center">
                  <span className="material-symbols-outlined text-[18px] text-primary" aria-hidden>{s.icon}</span>
                  <div className="text-sm font-bold text-foreground leading-tight truncate">{s.value}</div>
                  <div className="text-[9px] sm:text-[10px] uppercase tracking-wide sm:tracking-widest text-on-surface-variant truncate">{s.label}</div>
                </div>
              ))}
            </div>

          </div>
        </div>

        <div className="px-4 pb-4 sm:px-5 sm:pb-5 flex flex-col gap-4">
          {profile.summary && (
            <section>
              <h3 className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant mb-1">About</h3>
              <p className="text-sm text-foreground/90 leading-relaxed">{profile.summary}</p>
              {profile.summaryModel && (
                <p className="mt-1 text-[10px] text-on-surface-variant">Summary written by {profile.summaryModel}</p>
              )}
            </section>
          )}

          {profile.highlights.length > 0 && (
            <section>
              <h3 className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant mb-1">Inside</h3>
              <ul className="space-y-1.5">
                {profile.highlights.map((h, i) => (
                  <li key={i} className="text-sm">
                    <span className="font-semibold text-foreground">{h.name}</span>
                    {h.gist && <span className="text-on-surface-variant"> — {h.gist}</span>}
                  </li>
                ))}
                {book.chapters.length > profile.highlights.length && (
                  <li className="text-xs text-on-surface-variant">
                    …and {book.chapters.length - profile.highlights.length} more chapter{book.chapters.length - profile.highlights.length === 1 ? "" : "s"}
                  </li>
                )}
              </ul>
            </section>
          )}

          <BookFiguresSection book={book} />

          {profile.tags.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {profile.tags.map((t) => (
                <span key={t} className="px-2 py-0.5 rounded-full text-[11px] bg-surface-container-high text-on-surface-variant">{t}</span>
              ))}
            </div>
          )}

          {shelves.length > 0 && (
            <section>
              <h3 className="text-[10px] font-bold uppercase tracking-widest text-on-surface-variant mb-1.5">Shelves</h3>
              <div className="flex flex-wrap gap-1.5">
                {shelves.map((s) => {
                  const on = book.folderIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggleBookShelf(book.id, s.id).catch(() => toast.error("Couldn't change that shelf"))}
                      className={`px-2.5 py-1 rounded-full text-xs font-medium border transition-colors ${
                        on
                          ? "bg-accent/15 border-accent/50 text-accent"
                          : "bg-surface-container-high border-outline-variant/25 text-on-surface-variant hover:text-foreground"
                      }`}
                    >
                      {on && <span className="material-symbols-outlined text-[13px] align-[-2px] mr-0.5" aria-hidden>check</span>}
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          <div className="flex flex-wrap gap-2 border-t border-outline-variant/15 pt-4">
            <input ref={coverInput} type="file" accept="image/*" className="hidden" onChange={pickCover} />
            <button type="button" className="cc-btn3d" data-tone="quiet" data-size="sm" onClick={() => coverInput.current?.click()}>
              <span className="material-symbols-outlined text-[16px]" aria-hidden>image</span> Change cover
            </button>
            {isPdf && (
              <button type="button" className="cc-btn3d" data-tone="quiet" data-size="sm" onClick={() => handlers.onExtractFigures(book)}>
                <span className="material-symbols-outlined text-[16px]" aria-hidden>imagesmode</span> Extract figures
              </button>
            )}
            <button
              type="button"
              className="cc-btn3d ml-auto"
              data-tone="danger"
              data-size="sm"
              onClick={() => { onClose(); handlers.onRemove(book); }}
            >
              <span className="material-symbols-outlined text-[16px]" aria-hidden>delete</span>
              {softDelete ? "Move to Trash" : "Delete"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

const LibraryDeck: React.FC<{
  /** What search leaves on screen — the collection. */
  books: BookDocument[];
  /** The whole library — what a shelf really holds, whatever is being searched. */
  allBooks: BookDocument[];
  shelves: BookFolder[];
  /** True while a search is narrowing the list — the slots step aside so
   *  results are the first thing on screen. */
  filtered: boolean;
  softDelete: boolean;
  /** Book id → a short line about a job running on it ("Finding chapters…"). */
  busyByBook: Map<string, string>;
  handlers: DeckHandlers;
  highlight?: (text: string) => React.ReactNode;
}> = ({ books, allBooks, shelves, filtered, softDelete, busyByBook, handlers, highlight }) => {
  const {
    toggleBookShelf, createShelf, renameShelf, deleteShelf, loadFocus, activeBookId, activeWikis, membershipLoaded,
    applyChapterGists, applyBookSummary, applyShelfDigest,
  } = useApp();
  const { user } = useAuth();
  const { selectedModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 } = useChatSettings();
  const marks = useShelfMarks();
  // "Ask Chat" writes the book-context store; on a cold start straight to
  // the Library nothing else has initialised it yet.
  useEffect(() => { bookContextStore.init(user?.id ?? null); }, [user?.id]);
  const loaded = useSyncExternalStore(bookContextStore.subscribe, bookContextStore.get);

  const [sort, setSort] = useState<CardSort>(() => {
    try {
      const v = localStorage.getItem(SORT_KEY) as CardSort | null;
      return v && SORTS.some((s) => s.id === v) ? v : "recent";
    } catch { return "recent"; }
  });
  useEffect(() => { try { localStorage.setItem(SORT_KEY, sort); } catch { /* private mode */ } }, [sort]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [shown, setShown] = useState(PAGE);
  const [looseOnly, setLooseOnly] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  // Reading positions live in localStorage per book; read them once per list
  // rather than once per card per render.
  const log = useReadingLog();
  const covered = useCoverage();
  const allCards = useMemo(() => {
    void covered; // a new number whenever the record changes
    const since = readingLog.since();
    return allBooks.map((b) => toCard(b, loadLastPage(b.id), { activity: log.get(b.id) ?? NO_ACTIVITY, since, pagesRead: cardPages(b) }));
  }, [allBooks, log, covered]);
  const cardById = useMemo(() => new Map(allCards.map((c) => [c.book.id, c])), [allCards]);
  const cards = useMemo(
    () => books.map((b) => cardById.get(b.id) ?? toCard(b, loadLastPage(b.id))),
    [books, cardById],
  );
  const loose = useMemo(() => cards.filter((c) => c.book.folderIds.length === 0), [cards]);
  // A search looks through everything, whatever was being shown before it.
  const showLoose = !filtered && looseOnly && shelves.length > 0 && loose.length > 0;
  const [useFilter, setUseFilter] = useState<UseFilter>("all");
  const pool = showLoose ? loose : cards;
  const useCounts = useMemo(
    () => new Map(USE_FILTERS.map((f) => [f.id, pool.filter((c) => passesUse(c, f.id)).length])),
    [pool],
  );
  // A filter that has run out of books steps aside rather than show nothing.
  const activeUse: UseFilter = !filtered && (useCounts.get(useFilter) ?? 0) > 0 ? useFilter : "all";
  const sorted = useMemo(() => sortCards(pool.filter((c) => passesUse(c, activeUse)), sort), [pool, activeUse, sort]);
  // Books worth asking about. Never the one being read, one Chat has loaded,
  // one still being scanned, or one the user said to keep.
  const [tidyOpen, setTidyOpen] = useState(false);
  const tidy = useMemo(() => {
    const t = Date.now();
    return allCards
      .filter((c) => c.use && worthAsking(c.use) && readingLog.keptUntil(c.book.id) < t
        && c.book.id !== activeBookId && !isUnfinishedPaper(c.book) && !loaded.bookIds.includes(c.book.id)
        && !(loaded.shelfId && c.book.folderIds.includes(loaded.shelfId)))
      .sort((a, b) => b.use!.idleDays - a.use!.idleDays)
      .map((c) => ({ book: c.book, use: c.use! }));
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `log` carries the "keep" choices
  }, [allCards, log, activeBookId, loaded]);
  const now = useMemo(() => readingNow(allCards, SLOTS), [allCards]);
  const unfinished = useMemo(
    () => allCards.filter((c) => isUnfinishedPaper(c.book))
      .sort((a, b) => (paperMeta(b.book)?.updated_at ?? b.book.addedAt) - (paperMeta(a.book)?.updated_at ?? a.book.addedAt)),
    [allCards],
  );
  const unsorted = useMemo(
    () => (membershipLoaded && shelves.length > 0 ? sortCards(allCards, "recent").filter((c) => c.book.folderIds.length === 0 && !isUnfinishedPaper(c.book)) : []),
    [allCards, membershipLoaded, shelves.length],
  );
  const openCard = openId ? cardById.get(openId) ?? null : null;

  // ── Where you are: the gallery, or inside a shelf ─────────────────────
  const [tab, setTab] = useState<string>(() => {
    try { return sessionStorage.getItem(OPEN_KEY) || localStorage.getItem(DECK_KEY) || ""; } catch { return ""; }
  });
  const exists = (id: string) => id === ALL_ID || (id === NOW_ID && now.length > 0) || (id === UNFINISHED_ID && unfinished.length > 0) || (id === LOOSE_ID && unsorted.length > 0) || shelves.some((s) => s.id === id);
  // The shelf in question. Remembered; one that is gone falls back to the
  // shelf Chat has loaded, then to whatever has books in it.
  const deckId = exists(tab) ? tab
    : loaded.shelfId && exists(loaded.shelfId) ? loaded.shelfId
    : now.length > 0 ? NOW_ID : shelves[0]?.id ?? ALL_ID;
  const [wantsOpen, setWantsOpen] = useState(() => { try { return !!sessionStorage.getItem(OPEN_KEY); } catch { return false; } });
  // Deleting the open shelf, or finishing its last book, lands in the gallery.
  const mode: "gallery" | "shelf" = wantsOpen && tab === deckId ? "shelf" : "gallery";
  const goTo = (id: string, open: boolean) => {
    setTab(id);
    setWantsOpen(open);
    try {
      localStorage.setItem(DECK_KEY, id);
      if (open) sessionStorage.setItem(OPEN_KEY, id); else sessionStorage.removeItem(OPEN_KEY);
    } catch { /* private mode */ }
  };
  const shelf = shelves.find((s) => s.id === deckId) ?? null;
  const openShelf = useMemo<OpenShelf | null>(
    () => (shelf ? { id: shelf.id, name: shelf.name, mark: marks.get(shelf.id) } : null),
    [shelf, marks],
  );
  const cardsByShelf = useMemo(() => {
    const m = new Map<string, CardEntry[]>();
    for (const c of sortCards(allCards, "recent")) for (const id of c.book.folderIds) m.set(id, [...(m.get(id) ?? []), c]);
    return m;
  }, [allCards]);
  const gallery = useMemo<GalleryShelf[]>(() => [
    ...(now.length > 0 ? [{ id: NOW_ID, name: "Reading now", icon: "local_fire_department", cards: now, count: now.length }] : []),
    { id: ALL_ID, name: "All books", icon: "style", cards: sortCards(allCards, "recent"), count: allCards.length },
    ...(unfinished.length > 0 ? [{ id: UNFINISHED_ID, name: "Unfinished", icon: "photo_camera", cards: unfinished, count: unfinished.length }] : []),
    ...shelves.map((s) => {
      const on = cardsByShelf.get(s.id) ?? [];
      // No count until membership has loaded: "0" would be a guess.
      return { id: s.id, name: s.name, icon: "shelves", mark: marks.get(s.id), cards: on, count: membershipLoaded ? on.length : null, empty: "Empty. Open it to add books.", inChat: loaded.shelfId === s.id };
    }),
    ...(unsorted.length > 0 ? [{ id: LOOSE_ID, name: "Not sorted yet", icon: "inbox", cards: unsorted, count: unsorted.length }] : []),
  ], [now, allCards, unfinished, unsorted, shelves, cardsByShelf, marks, membershipLoaded, loaded.shelfId]);
  const here = gallery.find((g) => g.id === deckId)!;
  const deckCards = here.cards;
  const inCounsel = !!shelf && loaded.shelfId === shelf.id;

  useEffect(() => { setShown(PAGE); }, [sort, books.length, showLoose, activeUse, deckId]);
  useEffect(() => {
    const el = sentinel.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setShown((n) => n + PAGE);
    }, { rootMargin: "600px" });
    io.observe(el);
    return () => io.disconnect();
  }, [sorted.length, deckCards.length, mode]);

  // ── Opening and closing ───────────────────────────────────────────────
  const stageRef = useRef<HTMLDivElement>(null);
  const openRef = useRef<HTMLElement>(null);
  const galleryRef = useRef<GalleryHandle>(null);
  const flight = useRef<Flight | null>(null);
  /** What the bookcase looked like at the tap, for the flight that follows. */
  const takeOff = useRef<{ seats: ReturnType<typeof seatsOf>; cabinet: DOMRect; mark?: DOMRect } | null>(null);
  const [flying, setFlying] = useState(false);
  /** Books put in place for the flight; the rest follow once it has landed. */
  const room = mode === "shelf" && (takeOff.current || flying) ? FIRST_ROWS : shown;
  const scroller = () => {
    let el = stageRef.current?.parentElement ?? null;
    while (el && !/auto|scroll/.test(getComputedStyle(el).overflowY)) el = el.parentElement;
    return el;
  };
  const fly = (opening: boolean, seats: ReturnType<typeof seatsOf>, cabinet: DOMRect, mark?: DOMRect, from?: Map<HTMLElement, DOMRect>) => {
    const root = openRef.current, scene = galleryRef.current?.scene();
    if (!root || !scene) return;
    const flyers: Flyer[] = Array.from(root.querySelectorAll<HTMLElement>("[data-book]"))
      .map((el) => ({ el, seat: seats.get(el.dataset.book!) ?? null, from: from?.get(el) }));
    const title = root.querySelector<HTMLElement>("[data-open-title]");
    flight.current?.cancel();
    flight.current = new Flight({
      opening, flyers, scene, cabinet,
      title: title && mark ? { el: title, from: mark, plaque: galleryRef.current?.cabinet(deckId)?.querySelector<HTMLElement>("[data-plaque]") ?? null } : null,
      fade: Array.from(root.querySelectorAll<HTMLElement>("[data-fade]")),
      onEnd: (open) => {
        flight.current = null;
        // In this same frame: one later, and the books would be seen back in
        // the open shelf for a moment after landing on the planks.
        flushSync(() => { setFlying(false); if (!open) goTo(deckId, false); });
        if (!open) { requestAnimationFrame(() => galleryRef.current?.focus(deckId)); }
      },
    });
    setFlying(true);
  };
  const openDeck = (id: string) => {
    playSound("shelf-open");
    const cab = galleryRef.current?.cabinet(id);
    if (cab && canFly()) {
      takeOff.current = { seats: seatsOf(cab), cabinet: cab.getBoundingClientRect(), mark: cab.querySelector(".cc-case-mark")?.getBoundingClientRect() };
      tick(14);
    }
    goTo(id, true);
  };
  const closeDeck = () => {
    if (flight.current) { if (flight.current.opening) { playSound("shelf-close"); flight.current.reverse(); } return; }
    playSound("shelf-close");
    const cab = galleryRef.current?.cabinet(deckId);
    if (!cab || !canFly()) { goTo(deckId, false); requestAnimationFrame(() => galleryRef.current?.focus(deckId)); return; }
    const from = new Map<HTMLElement, DOMRect>();
    openRef.current?.querySelectorAll<HTMLElement>("[data-book]").forEach((el) => from.set(el, el.getBoundingClientRect()));
    const box = scroller();
    if (box) box.scrollTop = 0;
    galleryRef.current?.jump(deckId);
    tick(8);
    fly(false, seatsOf(cab), cab.getBoundingClientRect(), cab.querySelector(".cc-case-mark")?.getBoundingClientRect(), from);
  };
  useLayoutEffect(() => {
    const t = takeOff.current;
    takeOff.current = null;
    if (mode !== "shelf") return;
    if (t) {
      const box = scroller();
      if (box) box.scrollTop = 0;
      fly(true, t.seats, t.cabinet, t.mark);
      // Where the keyboard and a screen reader carry on from.
      openRef.current?.querySelector<HTMLElement>("[data-back]")?.focus({ preventScroll: true });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps -- a flight starts only when the mode turns
  }, [mode, deckId]);
  useEffect(() => () => { flight.current?.cancel(); flight.current = null; }, []);
  // A search puts results where the stage was, in the middle of a flight or not.
  useLayoutEffect(() => { if (filtered && flight.current) { flight.current.cancel(); flight.current = null; setFlying(false); } }, [filtered]);

  // ── Putting books on the shelf ────────────────────────────────────────
  const [adding, setAdding] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [shelvesFor, setShelvesFor] = useState<string | null>(null);
  const shelvesBook = shelvesFor ? cardById.get(shelvesFor)?.book ?? null : null;
  // The order stands still while you tap, or a book would jump from under the thumb.
  const addable = useMemo(() => {
    if (!adding) return [];
    const q = addQuery.trim().toLowerCase();
    return sortCards(allCards, "recent").filter((c) => !isUnfinishedPaper(c.book) && (!q || c.book.title.toLowerCase().includes(q)));
  }, [adding, addQuery, allCards]);

  // One stable set of card actions, so a memoised tile does not re-render
  // (and close its open menu) every time this component does.
  const latest = useRef({ handlers, toggleBookShelf, loadFocus, cardById });
  latest.current = { handlers, toggleBookShelf, loadFocus, cardById };
  const actions = useMemo<CardActions>(() => ({
    onInfo: setOpenId,
    onShelves: setShelvesFor,
    onRead: (book) => latest.current.handlers.onRead(book),
    onAskChat: (book) => { void latest.current.loadFocus({ kind: "books", bookIds: [book.id], neurons: { kind: "keep" } }); },
    onToggleShelf: (book, target) => {
      const adding = !book.folderIds.includes(target.id);
      latest.current.toggleBookShelf(book.id, target.id).then(
        () => toast(adding ? `Added to ${target.name}` : `Taken off ${target.name}`, {
          action: { label: "Undo", onClick: () => { void latest.current.toggleBookShelf(book.id, target.id); } },
        }),
        (e) => toast.error(e instanceof Error ? e.message : "Couldn't change that shelf"),
      );
    },
  }), []);

  const toggleOn = useCallback((id: string) => {
    if (!openShelf) return;
    tick();
    if (!latest.current.cardById.get(id)?.book.folderIds.includes(openShelf.id)) playSound("kept");
    latest.current.toggleBookShelf(id, openShelf.id).catch((e) => toast.error(e instanceof Error ? e.message : "Couldn't change that shelf"));
  }, [openShelf]);

  // ── Shelf housekeeping ───────────────────────────────────────────────
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  useEffect(() => { setRenaming(false); setAddQuery(""); }, [deckId, mode]);

  // Every shelf as a list, for when there are too many to swipe through.
  const [listOpen, setListOpen] = useState(false);
  const [shelfQuery, setShelfQuery] = useState("");
  const filterShelves = shelves.length > FILTER_SHELVES_FROM;
  const listedShelves = useMemo(() => {
    const q = shelfQuery.trim().toLowerCase();
    return q ? shelves.filter((s) => s.name.toLowerCase().includes(q)) : shelves;
  }, [shelves, shelfQuery]);
  const countByShelf = { get: (id: string) => cardsByShelf.get(id)?.length };
  const pickFromList = (id: string) => {
    setListOpen(false);
    setShelfQuery("");
    galleryRef.current?.jump(id);
    goTo(id, false);
  };

  /** A new shelf opens straight away, ready for its first books. */
  const startAdding = useRef<string | null>(null);
  const makeShelf = async (name: string) => {
    try {
      const made = await createShelf(name);
      startAdding.current = made.id;
      playSound("shelf-open");
      goTo(made.id, true);
      return true;
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not create the shelf");
      return false;
    }
  };
  useEffect(() => {
    setAdding(mode === "shelf" && startAdding.current === deckId);
    if (startAdding.current === deckId) startAdding.current = null;
  }, [mode, deckId]);
  const commitRename = async () => {
    const name = renameDraft.trim();
    setRenaming(false);
    if (!shelf || !name || name === shelf.name) return;
    try { await renameShelf(shelf.id, name); } catch (e) { toast.error(e instanceof Error ? e.message : "Rename failed"); }
  };
  const removeShelf = async () => {
    if (!shelf) return;
    if (!window.confirm(`Delete shelf "${shelf.name}"? Its books stay in your library.`)) return;
    try {
      await deleteShelf(shelf.id);
      toast.success("Shelf deleted");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Delete failed");
    }
  };
  const keys = { apiKey: apiKey || undefined, geminiApiKey: geminiApiKey || undefined, vercelApiKey: vercelApiKey || undefined, nvidiaKeyLast4: nvidiaKeyLast4 || undefined };
  const allBooksRef = useRef(allBooks);
  useEffect(() => { allBooksRef.current = allBooks; }, [allBooks]);
  /** Chapter and book summaries for the books here that have none — what
   *  lets Chat carry a shelf as a map instead of its full text. */
  const summarizeBooks = () => {
    const missing = deckCards.map((c) => c.book).filter((b) => !bookHasCatalog(b) && b.chapters.length > 0);
    if (missing.length === 0) { toast("Every book here that has chapters already has summaries."); return; }
    for (const b of missing) {
      catalogJobs.enqueue({
        bookId: b.id,
        getBook: () => allBooksRef.current.find((x) => x.id === b.id),
        settings: { model: selectedModel, keys },
        onGists: applyChapterGists,
        onSummary: applyBookSummary,
      });
    }
    toast.success(`Summarizing ${missing.length} book${missing.length === 1 ? "" : "s"} — one at a time; progress shows on each card.`);
  };

  // ── Choosing which of the shelf's books go to Chat ───────────────────
  // "Ask Chat" opens the choice on the shelf itself: the books stay where
  // they are and become toggles, and the button becomes "Ask Chat · n".
  // Nothing loads until that is pressed. A one-book shelf has nothing to
  // choose, so it goes straight.
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const [refusedId, setRefusedId] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const pickedSet = useMemo(() => new Set(picked), [picked]);
  const deckIds = useMemo(() => deckCards.map((c) => c.book.id), [deckCards]);
  const pickLimit = Math.min(SLOTS, deckIds.length);
  // Leaving the shelf (or searching) ends the choice — it belonged to that shelf.
  useEffect(() => { setPicking(false); setLaunching(false); }, [deckId, filtered, mode]);
  useEffect(() => {
    if (!refusedId) return;
    const t = window.setTimeout(() => setRefusedId(null), 420);
    return () => window.clearTimeout(t);
  }, [refusedId]);

  const send = (ids: string[]) => {
    if (!shelf) return;
    const keep = new Set(ids);
    const excludedIds = deckIds.filter((id) => !keep.has(id));
    void loadFocus(excludedIds.length > 0
      ? { kind: "shelf", shelfId: shelf.id, neurons: { kind: "keep" }, excludedIds }
      : { kind: "shelf", shelfId: shelf.id, neurons: { kind: "keep" } });
  };
  const askCounsel = () => {
    if (!shelf) return;
    if (deckIds.length <= 1) { send(deckIds); return; }
    // Start from what Chat already has of this shelf; otherwise the first
    // eight, which is every book on most shelves.
    const excluded = new Set(loaded.excludedIds);
    const start = inCounsel ? deckIds.filter((id) => !excluded.has(id)) : deckIds;
    setPicked(start.slice(0, SLOTS));
    setLaunching(false);
    setPicking(true);
    tick(6);
  };
  const togglePick = (id: string) => {
    if (launching) return;
    if (pickedSet.has(id)) { setPicked((p) => p.filter((x) => x !== id)); tick(); return; }
    if (picked.length >= SLOTS) { setRefusedId(id); tick(24); return; }
    setPicked((p) => [...p, id]);
    tick();
  };
  const allPicked = picked.length >= pickLimit;
  const pickAll = () => { setPicked(allPicked ? [] : deckIds.slice(0, SLOTS)); tick(); };
  const confirmPick = () => {
    if (picked.length === 0 || launching) return;
    const ids = picked;
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // The picked cards lift off the shelf, then Chat opens. Short enough to
    // feel like one gesture, long enough to see where the books went.
    if (reduce || typeof window === "undefined") { setPicking(false); send(ids); return; }
    setLaunching(true);
    tick(12);
    window.setTimeout(() => { setPicking(false); setLaunching(false); send(ids); }, 260);
  };
  const pickedChanged = inCounsel
    ? (() => {
        const excluded = new Set(loaded.excludedIds);
        const now = deckIds.filter((id) => !excluded.has(id));
        return now.length !== picked.length || now.some((id) => !pickedSet.has(id));
      })()
    : true;
  // Back out one step at a time: out of choosing, then out of the shelf.
  const back = () => { if (picking) setPicking(false); else if (adding) setAdding(false); else closeDeck(); };
  const backRef = useRef(back);
  backRef.current = back;
  useEffect(() => {
    if (mode !== "shelf" || filtered) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || document.querySelector("[role=dialog], [role=menu]")) return;
      if (e.target instanceof HTMLInputElement && e.target.type !== "search") return;
      backRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, filtered]);
  // A phone's Back button closes the shelf instead of leaving the app.
  const backStop = useRef(false);
  useEffect(() => {
    if (!window.matchMedia?.("(pointer: coarse)").matches) return;
    if (mode === "shelf" && !backStop.current) {
      try {
        if (!history.state?.ccShelf) history.pushState({ ...(history.state ?? {}), ccShelf: 1 }, "");
        backStop.current = true;
      } catch { /* a sandboxed frame: Back does what it did */ }
    } else if (mode !== "shelf" && backStop.current) {
      backStop.current = false;
      try { if (history.state?.ccShelf) history.back(); } catch { /* noop */ }
    }
    const onPop = () => {
      if (!backStop.current || history.state?.ccShelf) return;
      backStop.current = false;
      closeRef.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [mode]);
  const closeRef = useRef(closeDeck);
  closeRef.current = closeDeck;

  // One plank under every row, so the page has to know how many there are.
  const [cols, setCols] = useState(3);
  const [wide, setWide] = useState(false);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth, rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      if (!w) return;
      setWide(w >= 420);
      setCols(Math.max(3, Math.min(8, Math.floor(w / (w < 640 ? 6.4 * rem : 8.2 * rem)))));
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [filtered]);
  const planks = (n: number) => Array.from({ length: Math.ceil(n / cols) }, (_, i) => (
    <span key={`plank-${i}`} className="cc-plank" data-fade style={{ gridRow: `${i + 1} / ${i + 2}` }} aria-hidden />
  ));

  const finished = cards.filter((c) => c.level.maxed).length;
  const notebookNames = activeWikis.map((w) => w.name);
  const withNotebook = notebookNames.length === 0 ? "" : ` · with ${notebookNames.length === 1 ? `“${notebookNames[0]}”` : `${notebookNames.length} notebooks`}`;
  const grid = "grid gap-x-3 gap-y-5 grid-cols-3 sm:grid-cols-5 md:grid-cols-6 lg:grid-cols-7 xl:grid-cols-8";
  const art = useCallback((c: CardEntry) => <CardArt book={c.book} />, []);

  /** Every book, with the tools for a long list. Also what a search shows. */
  const collection = (
    <section aria-label="Collection">
      <div className="cc-collection-tools" data-fade>
        {filtered ? <span className="flex-1" /> : (
          <div className="cc-use-row" role="group" aria-label="Show books by use">
            {USE_FILTERS.map((f) => {
              const n = useCounts.get(f.id) ?? 0;
              return (
                <button key={f.id} type="button" className="cc-use-chip" data-use={f.id} aria-pressed={activeUse === f.id} disabled={n === 0} onClick={() => setUseFilter(f.id)}>
                  <span className="material-symbols-outlined" aria-hidden>{f.icon}</span>
                  {f.label} <span className="tabular-nums opacity-75">{n}</span>
                </button>
              );
            })}
            {shelves.length > 0 && loose.length > 0 && (
              <button type="button" className="cc-use-chip" aria-pressed={showLoose} onClick={() => setLooseOnly((v) => !v)}>
                <span className="material-symbols-outlined" aria-hidden>shelves</span>
                Not on a shelf · {loose.length}
              </button>
            )}
            {!filtered && tidy.length > 0 && (
              <button type="button" className="cc-use-chip" data-tidy onClick={() => setTidyOpen(true)}>
                <span className="material-symbols-outlined" aria-hidden>cleaning_services</span>
                Tidy up <span className="tabular-nums opacity-75">{tidy.length}</span>
              </button>
            )}
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="cc-sort" aria-label={`Sort books: ${SORTS.find((x) => x.id === sort)!.label}`}>
              <span className="material-symbols-outlined" aria-hidden>swap_vert</span>
              {SORTS.find((x) => x.id === sort)!.label}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="min-w-44">
            {SORTS.map((x) => (
              <DropdownMenuItem key={x.id} className="min-h-11" onSelect={() => setSort(x.id)}>
                <span className="material-symbols-outlined text-base mr-2" aria-hidden>{x.icon}</span>
                <span className="flex-1">{x.label}</span>
                {sort === x.id && <span className="material-symbols-outlined text-base text-accent" aria-label="Chosen">check</span>}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {sorted.length === 0 ? (
        <p className="py-10 text-center text-sm text-on-surface-variant">No books match.</p>
      ) : (
        <div className={`${grid} pl-1.5 pt-1.5`}>
          {sorted.slice(0, room).map((c) => (
            <BookCardTile key={c.book.id} card={c} busy={busyByBook.get(c.book.id)} shelf={null} actions={actions} highlight={highlight} />
          ))}
        </div>
      )}
      {shown < sorted.length && <div ref={sentinel} className="h-8" aria-hidden />}
    </section>
  );

  const slot = !!shelf && !picking && deckCards.length <= shown;
  const line = picking
    ? refusedId ? `Chat reads ${SLOTS} at a time. Take one out first.` : `Tap books to choose · ${picked.length} of ${pickLimit}${withNotebook}`
    : adding ? "Tap books to put them on this shelf."
    : deckId === ALL_ID && finished > 0 ? `${finished} finished`
    : inCounsel ? "Chat has this shelf." : null;

  /** The one thing to do with a whole shelf: in the bar where there is room,
   *  under the thumb on a phone. */
  const go = shelf && (adding || picking || deckCards.length > 0) && (
    <div className="cc-open-go" data-foot={wide ? undefined : ""} data-fade>
      {picking ? (
        <>
          <button type="button" className="cc-btn3d" data-tone="quiet" onClick={pickAll} disabled={launching}>
            {allPicked ? "None" : deckIds.length > SLOTS ? `First ${SLOTS}` : "All"}
          </button>
          <button
            type="button"
            className="cc-btn3d cc-pick-go"
            data-tone="accent"
            data-size="lg"
            disabled={picked.length === 0 || launching}
            onClick={confirmPick}
            aria-label={`Ask Chat about ${picked.length} book${picked.length === 1 ? "" : "s"}`}
          >
            <span className="material-symbols-outlined" aria-hidden>psychology</span>
            {inCounsel && !pickedChanged ? "Open Chat" : "Ask Chat"}
            {/* Keyed by the count so every change replays the bump. */}
            <span key={picked.length} className="cc-pick-count" aria-hidden>{picked.length}</span>
          </button>
        </>
      ) : adding ? (
        <button type="button" className="cc-btn3d" data-size="lg" onClick={() => setAdding(false)}>
          <span className="material-symbols-outlined" aria-hidden>check</span> Done
        </button>
      ) : (
        <button type="button" className="cc-btn3d" data-tone="accent" data-size="lg" onClick={askCounsel}>
          <span className="material-symbols-outlined" aria-hidden>psychology</span>
          {inCounsel ? "Open Chat" : "Ask Chat"}
        </button>
      )}
    </div>
  );

  return (
    <div>
      {filtered ? collection : (
        <div ref={stageRef} className="cc-stage" data-flying={flying || undefined}>
          <ShelfGallery
            ref={galleryRef}
            shelves={gallery}
            at={deckId}
            onAt={(id) => { if (mode === "gallery" && id !== deckId && exists(id)) startTransition(() => goTo(id, false)); }}
            onOpen={openDeck}
            onCreate={makeShelf}
            onList={() => setListOpen(true)}
            art={art}
            tick={tick}
            covered={mode === "shelf"}
          />
          {mode === "shelf" && (
            <section ref={openRef} className="cc-open" data-open-shelf={deckId} aria-label={here.name} style={{ "--cols": cols } as React.CSSProperties}>
              <header className="cc-open-bar">
                <span className="cc-open-bar-back" data-fade aria-hidden />
                <button type="button" className="cc-open-icon" data-back data-fade aria-label={picking ? "Stop choosing" : adding ? "Done adding" : "Back to the shelves"} onClick={back}>
                  <span className="material-symbols-outlined" aria-hidden>{picking || adding ? "close" : "arrow_back"}</span>
                </button>
                <div className="min-w-0 flex-1">
                  {renaming && shelf ? (
                    <form onSubmit={(e) => { e.preventDefault(); void commitRename(); }}>
                      <input
                        autoFocus
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onBlur={() => void commitRename()}
                        onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); setRenaming(false); } }}
                        aria-label="Shelf name"
                        className="h-11 w-full max-w-xs rounded-xl bg-surface-container-high border border-outline-variant/40 px-3 font-bold text-foreground"
                      />
                    </form>
                  ) : (
                    <h2 className="cc-open-title" data-open-title>
                      <span className="cc-case-mark" style={here.mark ? { background: here.mark.color, color: here.mark.ink } : undefined} aria-hidden>
                        <span className="material-symbols-outlined">{here.mark?.glyph ?? here.icon}</span>
                      </span>
                      <span className="truncate">{here.name}</span>
                      {here.count !== null && <span className="cc-case-count">{here.count}</span>}
                    </h2>
                  )}
                  {line && <p className="cc-open-line" data-fade data-refused={refusedId ? true : undefined} aria-live="polite">{line}</p>}
                </div>
                {wide && !renaming && go}
                {shelf && !picking && !adding && !renaming && (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <button type="button" className="cc-open-icon" data-fade aria-label={`More for shelf ${shelf.name}`} title="Shelf options">
                          <span className="material-symbols-outlined" aria-hidden>more_horiz</span>
                        </button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-60">
                        <DropdownMenuItem onSelect={() => { setRenameDraft(shelf.name); setRenaming(true); }}>
                          <span className="material-symbols-outlined text-base mr-2" aria-hidden>edit</span> Rename
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={deckCards.length === 0} onSelect={summarizeBooks}>
                          <span className="material-symbols-outlined text-base mr-2" aria-hidden>summarize</span>
                          <span className="flex flex-col">
                            <span>Summarize its books</span>
                            <span className="text-[11px] text-on-surface-variant">Helps Chat find the right chapter. Uses your AI key.</span>
                          </span>
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => void removeShelf()} className="text-destructive focus:text-destructive">
                          <span className="material-symbols-outlined text-base mr-2" aria-hidden>delete</span> Delete shelf
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                )}
              </header>

              {deckId === ALL_ID ? (
                <>
                  {collection}
                  <div data-fade>
                    <LibraryTidy
                      userId={user?.id ?? null}
                      books={tidy}
                      softDelete={softDelete}
                      open={tidyOpen}
                      onOpenChange={setTidyOpen}
                      onRead={handlers.onRead}
                      onRemove={handlers.onRemove}
                      art={(b) => <CardArt book={b} />}
                    />
                  </div>
                </>
              ) : adding && shelf ? (
                <>
                  {allCards.length > 12 && (
                    <input
                      type="search"
                      value={addQuery}
                      onChange={(e) => setAddQuery(e.target.value)}
                      placeholder="Find a book"
                      aria-label="Find a book to add"
                      className="h-11 w-full max-w-sm rounded-xl bg-surface-container-high border border-outline-variant/40 px-3 text-sm text-foreground"
                    />
                  )}
                  <div className="cc-open-rows" data-picking role="group" aria-label={`Books to put on ${shelf.name}`}>
                    {planks(Math.min(addable.length, shown))}
                    {addable.slice(0, shown).map((c, i) => (
                      <PickTile key={c.book.id} card={c} index={Math.min(i, 12)} picked={c.book.folderIds.includes(shelf.id)} refused={false} onToggle={toggleOn} says={["on this shelf", "not on this shelf"]} />
                    ))}
                  </div>
                  {addable.length === 0 && <p className="py-8 text-center text-sm text-on-surface-variant">{addQuery.trim() ? `No book called “${addQuery.trim()}”.` : "Add a book to your library first."}</p>}
                  {shown < addable.length && <div ref={sentinel} className="h-8" aria-hidden />}
                </>
              ) : deckCards.length === 0 ? (
                <div className="cc-open-none" data-fade>
                  <p>{here.count === null ? "Getting its books…" : "Nothing on this shelf yet."}</p>
                  {here.count !== null && (
                    <button type="button" className="cc-btn3d" data-tone="accent" data-size="lg" onClick={() => setAdding(true)}>
                      <span className="material-symbols-outlined" aria-hidden>add</span> Add books
                    </button>
                  )}
                </div>
              ) : (
                <div
                  className="cc-open-rows"
                  data-picking={picking || undefined}
                  data-launching={launching || undefined}
                  role={picking ? "group" : undefined}
                  aria-label={picking ? `Books on ${here.name}. Tap to choose which go to Chat` : undefined}
                >
                  {planks(Math.min(deckCards.length, room) + (slot ? 1 : 0))}
                  {deckCards.slice(0, room).map((c, i) => (picking ? (
                    <PickTile key={c.book.id} card={c} index={Math.min(i, 12)} picked={pickedSet.has(c.book.id)} refused={refusedId === c.book.id} onToggle={togglePick} />
                  ) : (
                    <BookCardTile key={c.book.id} card={c} compact busy={busyByBook.get(c.book.id)} shelf={openShelf} actions={actions} />
                  )))}
                  {slot && (
                    <button type="button" className="cc-open-slot" data-fade aria-label={`Add books to ${here.name}`} onClick={() => setAdding(true)}>
                      <span className="material-symbols-outlined" aria-hidden>add</span>
                      Add
                    </button>
                  )}
                </div>
              )}
              {deckId !== ALL_ID && !adding && shown < deckCards.length && <div ref={sentinel} className="h-8" aria-hidden />}

              {!wide && go}
            </section>
          )}
        </div>
      )}

      {/* Which shelves one book is on. */}
      <Sheet open={!!shelvesBook} onOpenChange={(o) => { if (!o) setShelvesFor(null); }}>
        <SheetContent side="bottom" className="cc-shelf-sheet max-h-[80dvh]" onOpenAutoFocus={(e) => e.preventDefault()}>
          <SheetTitle className="font-headline text-lg text-foreground truncate pr-8">{shelvesBook?.title}</SheetTitle>
          <SheetDescription className="text-xs text-on-surface-variant">{shelves.length > 0 ? "Tap the shelves it belongs on." : "You have no shelves yet. Swipe to the end of the gallery to make one."}</SheetDescription>
          <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain -mx-2">
            {shelvesBook && shelves.map((s) => {
              const mark = marks.get(s.id), on = shelvesBook.folderIds.includes(s.id);
              return (
                <li key={s.id}>
                  <button type="button" className="cc-shelf-row" aria-pressed={on} onClick={() => { tick(); if (!on) playSound("kept"); toggleBookShelf(shelvesBook.id, s.id).catch((e) => toast.error(e instanceof Error ? e.message : "Couldn't change that shelf")); }}>
                    <span className="cc-deck-mark" style={mark ? { background: mark.color, color: mark.ink } : undefined} aria-hidden>
                      <span className="material-symbols-outlined">{mark?.glyph ?? "shelves"}</span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-left">{s.name}</span>
                    <span className={`material-symbols-outlined ${on ? "text-accent" : "opacity-40"}`} aria-hidden>{on ? "check_circle" : "add_circle"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </SheetContent>
      </Sheet>

      <Sheet open={listOpen} onOpenChange={(o) => { setListOpen(o); if (!o) setShelfQuery(""); }}>
        <SheetContent
          side="bottom"
          // A filtered list must not shrink the sheet: it is anchored to the
          // bottom, so a short one would drop the filter box behind the keyboard.
          className={`cc-shelf-sheet ${filterShelves ? "h-[80dvh]" : "max-h-[80dvh]"}`}
          // Opening must not raise the keyboard over the list.
          onOpenAutoFocus={(e) => e.preventDefault()}
        >
          <SheetTitle className="font-headline text-lg text-foreground">Shelves</SheetTitle>
          <SheetDescription className="sr-only">Every shelf. Choose one to go to it.</SheetDescription>
          {filterShelves && (
            <input
              type="search"
              value={shelfQuery}
              onChange={(e) => setShelfQuery(e.target.value)}
              placeholder="Find a shelf"
              aria-label="Find a shelf"
              className="h-11 w-full rounded-xl bg-surface-container-high border border-outline-variant/40 px-3 text-sm text-foreground"
            />
          )}
          <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain -mx-2">
            {!shelfQuery.trim() && (
              <li>
                {now.length > 0 && <button type="button" className="cc-shelf-row" aria-current={deckId === NOW_ID || undefined} onClick={() => pickFromList(NOW_ID)}>
                  <span className="cc-deck-mark" aria-hidden>
                    <span className="material-symbols-outlined text-accent">local_fire_department</span>
                  </span>
                  <span className="min-w-0 flex-1 truncate text-left">Reading now</span>
                  <span className="cc-deck-count">{now.length}</span>
                </button>}
                <button type="button" className="cc-shelf-row" aria-current={deckId === ALL_ID || undefined} onClick={() => pickFromList(ALL_ID)}>
                  <span className="cc-deck-mark" aria-hidden><span className="material-symbols-outlined text-accent">style</span></span>
                  <span className="min-w-0 flex-1 truncate text-left">All books</span>
                  <span className="cc-deck-count">{allBooks.length}</span>
                </button>
                {unfinished.length > 0 && (
                  <button type="button" className="cc-shelf-row" aria-current={deckId === UNFINISHED_ID || undefined} onClick={() => pickFromList(UNFINISHED_ID)}>
                    <span className="cc-deck-mark" aria-hidden>
                      <span className="material-symbols-outlined text-accent">photo_camera</span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-left">Unfinished</span>
                    <span className="cc-deck-count">{unfinished.length}</span>
                  </button>
                )}
                {unsorted.length > 0 && (
                  <button type="button" className="cc-shelf-row" aria-current={deckId === LOOSE_ID || undefined} onClick={() => pickFromList(LOOSE_ID)}>
                    <span className="cc-deck-mark" aria-hidden><span className="material-symbols-outlined text-accent">inbox</span></span>
                    <span className="min-w-0 flex-1 truncate text-left">Not sorted yet</span>
                    <span className="cc-deck-count">{unsorted.length}</span>
                  </button>
                )}
              </li>
            )}
            {listedShelves.map((s) => {
              const mark = marks.get(s.id);
              return (
                <li key={s.id}>
                  <button type="button" className="cc-shelf-row" aria-current={deckId === s.id || undefined} onClick={() => pickFromList(s.id)}>
                    <span className="cc-deck-mark" style={mark ? { background: mark.color, color: mark.ink } : undefined} aria-hidden>
                      <span className="material-symbols-outlined">{mark?.glyph ?? "shelves"}</span>
                    </span>
                    <span className="min-w-0 flex-1 truncate text-left">{s.name}</span>
                    {loaded.shelfId === s.id && (
                      <span className="material-symbols-outlined text-[16px] text-accent" title="Chat has this shelf" aria-label="Chat has this shelf">psychology</span>
                    )}
                    {membershipLoaded && <span className="cc-deck-count">{countByShelf.get(s.id) || 0}</span>}
                  </button>
                </li>
              );
            })}
            {listedShelves.length === 0 && (
              <li className="px-3 py-6 text-center text-sm text-on-surface-variant">No shelf matches “{shelfQuery.trim()}”.</li>
            )}
          </ul>
        </SheetContent>
      </Sheet>

      <BookProfileDialog
        card={openCard}
        shelves={shelves}
        softDelete={softDelete}
        busy={openCard ? busyByBook.get(openCard.book.id) : null}
        handlers={handlers}
        onClose={() => setOpenId(null)}
      />
    </div>
  );
};

export default LibraryDeck;
