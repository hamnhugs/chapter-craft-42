import React, { useEffect, useMemo, useState } from "react";
import Index from "./Index";
import LibraryDeck from "@/components/LibraryDeck";
import type { BookDocument } from "@/types/library";
import { saveLastPage } from "@/hooks/useReaderPrefs";
import { dayKey, readingLog } from "@/lib/readingLog";
import { AppContext, useApp } from "@/context/AppContext";
import { useChat } from "@/context/ChatContext";
import { useChatSettings } from "@/hooks/useChatSettings";
import type { BookFolder } from "@/lib/bookFolders";
import WikiLibrary from "@/components/WikiLibrary";
import PaperLab from "./PaperLab";
import BubbleLab from "./BubbleLab";
import BarLab from "./BarLab";
import WormLab from "./WormLab";
import WormholeLab from "./WormholeLab";
import WikiPanel from "@/components/WikiPanel";
import WormCoach from "@/components/onboarding/WormCoach";
import { openSetup, type SetupStep } from "@/lib/setupNav";
import { beginOnboarding, replayOnboarding } from "@/lib/onboarding";
import type { NotebookStore, WikiWithStats } from "@/lib/wikisApi";
import { setLabNotes, type KnowledgeEntry } from "@/lib/knowledgeApi";
import { saveNoteSnapshot } from "@/lib/noteMarkdown";
import type { PhoneProgram, ProgramStep } from "@/lib/phone/programTypes";

/**
 * ARENA LAB — dev-only. Route: #/arena-lab  (and #/arena-lab?deck)
 *
 * Every surface of the app is behind the sign-in wall, which makes the arena
 * shell (dock, top bar) and the card collection impossible to look at
 * in a real browser without an account. This mounts the REAL components with
 * no session:
 *
 *   #/arena-lab        the whole shell — `Index` itself, signed out. The
 *                      library is empty, which is also the honest look of
 *                      its empty state.
 *   #/arena-lab?deck   `LibraryDeck` over a fixture library covering every
 *                      tier, every level band, covers and no covers.
 *   #/arena-lab?library the shell on the Library tab over the same fixture
 *                      library, with four shelves you can edit (in memory).
 *   #/arena-lab?reader the shell on the Read tab with a real PDF open (a
 *                      document from docs/, served by the dev server), with
 *                      three chapters. `&html` opens an HTML book instead;
 *                      `&pagelinks` starts on Chat with a reply whose page
 *                      mentions open the book (lib/pageLinks.ts). `&found`
 *                      starts on Chat with the "Found in a book" loop: an
 *                      answer with pages, then a save — its card, a retried
 *                      error kept under Details (docs/found-in-a-book).
 *   #/arena-lab?chat   the shell on Chat with a reply on it that has every
 *                      kind of prose in it (heading, list, quote, rule, code).
 *   #/arena-lab?notebooks the Notebooks list and an open notebook over a
 *                      fixture tree held in memory: create, nest, move and
 *                      delete all work. `&flat` has no nesting, `&empty` none.
 *   #/arena-lab?paper  the paper-book scanning desk with a stand-in page
 *                      reader and books held in memory (pages/PaperLab.tsx).
 *   #/arena-lab?wormholes seven short public-domain books, really read and
 *                      searched on the device; `&live` compares pages with a
 *                      model running in Ollama here instead of set answers.
 *   #/arena-lab?screen   using the phone's screen: cards, auto mode, schedules.
 *   #/arena-lab?programs phone programs: every state of the card, and the
 *                      list in Settings, with a pretend phone behind them.
 *   #/arena-lab?bars   each theme's context bar with the worm on it
 *   #/arena-lab?bubbles  replies performing themselves: real scores from the
 *                      expression crew, in any theme (BubbleLab.tsx).
 *   #/arena-lab?worm   the worm with its theme effect, every mood and beat
 *                      on a button (WormLab.tsx; `?seq=` scripts a still).
 *   #/arena-lab?onboarding the shell as a brand-new account sees it: the
 *                      setup helper, then the getting-started ring and the
 *                      tab tours. `&step=1` opens the helper on a later
 *                      screen; `&tips` skips it and goes straight to the tours.
 *
 * Like WorkspaceLab it is gated on `import.meta.env.DEV` in App.tsx, so a
 * production build never emits it.
 */

const TITLES = [
  "A Mathematical Theory of Communication", "Thinking, Fast and Slow", "The Pragmatic Programmer",
  "Gödel, Escher, Bach: An Eternal Golden Braid", "Meditations", "Deep Work", "Sapiens",
  "The Art of War", "Structure and Interpretation of Computer Programs", "Dune", "On Writing Well",
  "The Design of Everyday Things", "Attention Is All You Need", "Walden", "The Feynman Lectures on Physics",
  "A Pattern Language", "Notes on the Synthesis of Form", "How to Read a Book",
];
const PAGES = [14, 512, 352, 794, 96, 304, 498, 62, 688, 612, 322, 368, 15, 222, 1552, 1171, 216, 426];
const CATS = ["science & nature", "health & psychology", "technology & computing", "philosophy & religion", "philosophy & religion", "self-improvement", "history", "history", "technology & computing", undefined, "reference & education", "arts & culture", "technology & computing", "poetry & essays", "science & nature", "arts & culture", "arts & culture", "reference & education"];
/** Fraction read, per fixture: unopened, mid-way, nearly done, finished. */
const READ = [0, 0.42, 0.9, 0.08, 1, 0.55, 0, 0.3, 0.02, 0.7, 0, 0.15, 1, 0, 0.004, 0, 0.6, 0];

function cover(i: number): string | undefined {
  // Every third fixture has a "real" cover, drawn here so the lab needs no network.
  if (i % 3 !== 0) return undefined;
  const hue = (i * 47) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="560"><rect width="420" height="560" fill="hsl(${hue} 45% 92%)"/><rect x="40" y="60" width="340" height="8" fill="hsl(${hue} 50% 30%)"/><text x="40" y="150" font-family="Georgia,serif" font-size="34" fill="hsl(${hue} 50% 22%)">${TITLES[i].split(" ").slice(0, 3).join(" ").replace(/&/g, "and")}</text><rect x="40" y="430" width="180" height="6" fill="hsl(${hue} 50% 30%)"/></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function fixtureBooks(): BookDocument[] {
  return TITLES.map((title, i) => {
    const id = `lab-book-${i}`;
    const lastPage = Math.round(PAGES[i] * READ[i]);
    if (lastPage > 0) saveLastPage(id, lastPage);
    return {
      id, title, fileName: `${id}.pdf`, fileData: "", pageCount: PAGES[i],
      chapters: Array.from({ length: (i % 5) + 2 }, (_, c) => ({
        id: `${id}-c${c}`, name: `Chapter ${c + 1}`, startPage: 1 + c * 10, endPage: 10 + c * 10, textContent: "",
        gist: c < 2 ? "What this part argues, in a line." : null,
      })),
      addedAt: Date.now() - i * 4 * 86_400_000,
      coverImageUrl: cover(i),
      category: CATS[i],
      tags: i % 2 ? ["classic", "reread"] : [],
      summary: i % 4 === 0 ? "A short model-written summary of what the book covers and why it is worth the time." : null,
      summaryModel: i % 4 === 0 ? "example/model" : null,
      folderIds: [],
    };
  });
}

/** A reading log to match the fixtures: some in use, some gone quiet, some
 *  never opened. Books with a saved page but no days here are "opened before". */
function seedActivity(): void {
  const now = Date.now();
  const DAY = 86_400_000;
  // book → [days since it was last used, minutes read, minutes listened, times opened]
  const USED: Record<number, [number, number, number, number]> = {
    1: [0, 340, 45, 12], 2: [3, 610, 0, 21], 3: [130, 25, 0, 2], 4: [200, 95, 0, 5], 5: [9, 130, 220, 9], 7: [75, 18, 0, 1], 9: [1, 480, 60, 17], 12: [400, 40, 0, 3],
  };
  const books = Object.fromEntries(Object.entries(USED).map(([i, [ago, read, listen, opens]]) => {
    const at = now - ago * DAY;
    return [`lab-book-${i}`, { [dayKey(at)]: { opens, readMs: read * 60_000, listenMs: listen * 60_000, firstAt: at, lastAt: at, rev: 1 } }];
  }));
  try { localStorage.setItem("cc_reading_log_anon", JSON.stringify({ v: 1, device: "lab", since: now - 10 * DAY, books, keeps: {} })); } catch { /* storage blocked */ }
  readingLog.init(null);
}

const DeckLab: React.FC = () => {
  const books = useMemo<BookDocument[]>(fixtureBooks, []);
  const noop = () => {};
  return (
    <div className="h-app overflow-auto bg-background">
      <main className="max-w-7xl mx-auto px-6 py-8">
        <LibraryDeck
          books={books}
          allBooks={books}
          shelves={[]}
          filtered={false}
          softDelete
          busyByBook={new Map([[books[6].id, "Finding chapters…"]])}
          handlers={{ onRead: noop, onDetect: noop, onExtractFigures: noop, onRemove: noop, onRename: noop }}
        />
      </main>
    </div>
  );
};

const READER_HTML = `<!doctype html><meta charset="utf-8"><body style="font:18px/1.6 Georgia,serif;max-width:40rem;margin:2rem auto;padding:0 1rem">${Array.from({ length: 6 }, (_, i) => `<h2 id="section-${i + 1}">Section ${i + 1}</h2>${"<p>The quick brown fox jumps over the lazy dog, and then considers at some length what it has done and why it mattered to anyone at all.</p>".repeat(5)}`).join("")}</body>`;

/** `Index` on the Read tab over one fixture book, by overriding just the
 *  book-facing parts of the real (signed-out) app state. */
const ReaderLab: React.FC<{ html: boolean }> = ({ html }) => {
  const real = useApp();
  const book = useMemo<BookDocument>(() => ({
    id: "lab-reader-book",
    title: "Program Sandbox Reference",
    fileName: html ? "lab-reader-book.html" : "lab-reader-book.pdf",
    fileData: html ? URL.createObjectURL(new Blob([READER_HTML], { type: "text/html" })) : "/docs/program-sandbox-reference.pdf",
    pageCount: 5,
    chapters: [1, 2, 4].map((start, c) => ({
      id: `lab-reader-c${c}`, name: ["Overview", "The sandbox contract", "Limits and errors"][c], startPage: start, endPage: start + 1, textContent: "",
    })),
    addedAt: Date.now(),
    folderIds: [],
  }), [html]);
  const pageLinks = window.location.hash.includes("pagelinks");
  const found = window.location.hash.includes("found");
  const [tab, setTab] = React.useState<typeof real.activeTab>(pageLinks || found ? "chat" : "viewer");
  const { injectDisplayMessage } = useChat();
  useEffect(() => {
    if (found) {
      // The note the card opens, anchored in the lab book (page 3).
      setLabNotes([{
        ...LAB_NOTE("lab-found-note", "Pointer: Network rules in Program Sandbox Reference", "Outbound traffic goes through the proxy; only persist programs get durable storage.\n\n- **Book ID:** lab-reader-book 8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a"),
        wiki_id: null,
        locators: [{ chapter_id: "lab-reader-c1", char_start: 0, char_end: 60, page: 3, page_checked: true, quote: "Outbound HTTP/HTTPS only, and only through the sandbox's proxy", book_id: "lab-reader-book", book_title: "Program Sandbox Reference" }],
      } as unknown as KnowledgeEntry]);
      const t = setTimeout(() => {
        injectDisplayMessage(FOUND_ANSWER, [
          { name: "search_book_text", summary: 'Searched 3 chapter(s) across 1 book(s) for "proxy" — 2 match(es)', ok: true },
          { name: "search_book_text", summary: 'Searched 3 chapter(s) across 1 book(s) for "durable storage" — 1 match(es)', ok: true },
        ]);
        setTimeout(() => injectDisplayMessage(FOUND_SAVED, [
          { name: "create_memory_entry", summary: 'create_memory_entry failed: new row for relation "knowledge_entries" violates check constraint "knowledge_entries_entry_type_check"', ok: false },
          {
            name: "create_memory_entry", summary: 'Created memory "Network rules in Program Sandbox Reference" anchored to 1 passage(s)', ok: true,
            saved: {
              entryId: "lab-found-note", kind: "saved", title: "Network rules in Program Sandbox Reference",
              notebookId: "n-my", notebookName: "Life Extension", bookId: "lab-reader-book",
              bookTitle: "Program Sandbox Reference (Lab Press)", page: 3, pageLabel: null,
              quote: "Outbound HTTP/HTTPS only, and only through the sandbox's proxy",
              at: new Date().toISOString(),
            },
          },
          { name: "link_memory_entries", summary: "link_memory_entries failed: entry not owned by current user", ok: false },
        ]), 40);
      }, 50);
      return () => clearTimeout(t);
    }
    if (!pageLinks) return;
    const t = setTimeout(() => injectDisplayMessage(PAGE_LINKS_REPLY), 50);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const value = useMemo(() => ({
    ...real,
    books: [book],
    activeBookId: book.id,
    getActiveBook: () => book,
    getActiveBookId: () => book.id,
    loadBookFile: async () => book.fileData,
    activeTab: tab,
    setActiveTab: setTab,
  }), [real, book, tab]);
  return <AppContext.Provider value={value as typeof real}><Index /></AppContext.Provider>;
};

/** `?reader&pagelinks` — Chat on a reply that lists pages of the lab book
 *  (written links with quotes, a wrong page estimate, plain "page N" text in
 *  a table). Tapping one opens the reader there and lights the words. */
const PAGE_LINKS_REPLY = `Here is where the book covers networking and state:

- Network access goes through a proxy [p. 1](page:1 "Outbound HTTP/HTTPS only, and only through the sandbox's proxy") — the estimate is off, the words are on page 3.
- Durable storage is only for persist programs [p. 2](page:2 "is durable storage for persist programs only").

| Topic | Where |
|---|---|
| Deterministic output | page 4 |
| Persist state size | p. 5 |`;

/** `?reader&found` — the ask and save steps of the "Found in a book" loop. */
const FOUND_ANSWER = `The book's network rules:

| Rule | Page |
|---|---|
| Outbound HTTP/HTTPS only, through the proxy | [p. 3](page:3 "Outbound HTTP/HTTPS only, and only through the sandbox's proxy") |
| Durable storage is for persist programs only | [p. 2](page:2 "is durable storage for persist programs only") |

Want me to save this to your notebook?`;
const FOUND_SAVED = "Saved to **Life Extension**. Tap the card to open the note; it opens the book on [p. 3](page:3 \"Outbound HTTP/HTTPS only, and only through the sandbox's proxy\").";

const LAB_SHELVES = ["Information theory", "Stoics", "Programming craft", "Design"];
/** Fixture index → the shelves it sits on. Index 3 is on two; half are on none. */
const LAB_MEMBERS: Record<number, number[]> = { 0: [0], 12: [0], 14: [0], 4: [1], 7: [1], 2: [2], 8: [2], 3: [2, 3], 11: [3], 15: [3], 16: [3] };

/** `Index` on the Library tab over the fixture library, with shelves that can
 *  be created, renamed, deleted and filled — all in memory. */
const LibraryLab: React.FC = () => {
  const real = useApp();
  React.useState(seedActivity);
  // `&many`: a library far bigger than most, for timing the gallery.
  const many = window.location.hash.includes("many");
  const [shelves, setShelves] = React.useState<BookFolder[]>(() => (many ? Array.from({ length: 40 }, (_, i) => `${LAB_SHELVES[i % 4]} ${i + 1}`) : LAB_SHELVES).map((name, i) => ({
    id: `lab-shelf-${i}`, user_id: "lab", name, sort_index: i, created_at: "", updated_at: "",
  })));
  const [books, setBooks] = React.useState<BookDocument[]>(() => {
    const some = fixtureBooks();
    if (many) return Array.from({ length: 600 }, (_, i) => ({ ...some[i % some.length], id: `lab-book-${i}`, folderIds: [`lab-shelf-${i % 40}`, `lab-shelf-${(i * 7) % 11}`] }));
    return some.map((b, i) => ({ ...b, folderIds: (LAB_MEMBERS[i] ?? []).map((s) => `lab-shelf-${s}`) }));
  });
  const [tab, setTab] = React.useState<typeof real.activeTab>("library");
  const value = useMemo(() => ({
    ...real,
    books, shelves,
    booksLoading: false, shelvesLoading: false, multiShelf: true, membershipLoaded: true,
    getBooks: () => books,
    getShelves: () => shelves,
    activeTab: tab,
    setActiveTab: setTab,
    toggleBookShelf: async (bookId: string, shelfId: string) => {
      setBooks((prev) => prev.map((b) => b.id !== bookId ? b : {
        ...b, folderIds: b.folderIds.includes(shelfId) ? b.folderIds.filter((x) => x !== shelfId) : [...b.folderIds, shelfId],
      }));
    },
    createShelf: async (name: string) => {
      const shelf: BookFolder = { id: `lab-shelf-${Date.now()}`, user_id: "lab", name, sort_index: 99, created_at: "", updated_at: "" };
      setShelves((prev) => [...prev, shelf]);
      return shelf;
    },
    renameShelf: async (id: string, name: string) => { setShelves((prev) => prev.map((s) => (s.id === id ? { ...s, name } : s))); },
    deleteShelf: async (id: string) => {
      setShelves((prev) => prev.filter((s) => s.id !== id));
      setBooks((prev) => prev.map((b) => ({ ...b, folderIds: b.folderIds.filter((x) => x !== id) })));
    },
    trashAvailable: true,
    removeBook: async (id: string) => { setBooks((prev) => prev.filter((b) => b.id !== id)); return { ok: true as const, trashed: true } as Awaited<ReturnType<typeof real.removeBook>>; },
    updateBookTitle: (id: string, title: string) => setBooks((prev) => prev.map((b) => (b.id === id ? { ...b, title } : b))),
    // The real loader navigates the real (signed-out) shell; point it at the lab's tab.
    loadFocus: async (action: Parameters<typeof real.loadFocus>[0]) => {
      const report = await real.loadFocus(action, { navigate: false });
      setTab(action.kind === "book" ? "viewer" : "chat");
      return report;
    },
  }), [real, books, shelves, tab]);
  return <AppContext.Provider value={value as typeof real}><Index /></AppContext.Provider>;
};

/**
 * `&open` clicks the first card (the profile), `?tab=<Label>` clicks a dock
 * tab — so a headless screenshot can reach states that need a tap.
 */
/** A reply with every kind of prose in it, so a theme's typesetting can be looked at. */
const SAMPLE_REPLY = `## On the measure of a line

Shannon's opening move is to throw the meaning away. A message is one selected from a set of possible messages, and what matters to the engineer is only how *many* there were to choose from — which is why the measure is logarithmic.

That single decision is what lets the rest of the paper exist. Three things follow from it:

- **Entropy** is the average surprise of a source, in bits per symbol.
- **Redundancy** is what a language spends on being robust; English spends about half.
- **Capacity** is a property of the channel alone, whatever is sent down it.

> The fundamental problem of communication is that of reproducing at one point either exactly or approximately a message selected at another point.

1. Read section 1 for the discrete noiseless case.
2. Skip to section 12 if you only want the theorem.

---

The entropy itself is \`H = -Σ p log p\`. See [the paper](https://example.com) for the proof.`;

/** `?chat` — the Chat tab with a reply already on it. */
const ChatLab: React.FC = () => {
  const { injectDisplayMessage } = useChat();
  const { chooseModel } = useChatSettings();
  useEffect(() => {
    // The app has no built-in model, so the lab picks one, as a reader would.
    chooseModel("google/gemini-3.5-flash");
    injectDisplayMessage("Good evening. Which book shall we open?");
    const t = setTimeout(() => injectDisplayMessage(SAMPLE_REPLY), 50);
    return () => clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Index />;
};

/** A made-up week around the real today, in Equilibrium's own wording, so the
 *  lab draws exactly what the app would for a linked calendar. */
function labWeek() {
  const now = new Date();
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const mon = new Date(now);
  mon.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
  const hm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
  const todayIdx = (now.getDay() + 6) % 7;
  const done = new Set<string>();
  const dune = { app: "bookworm", kind: "book", id: "lab-dune", label: "Dune" };
  const meditations = { app: "bookworm", kind: "book", id: "lab-med", label: "Meditations" };
  const build = () =>
    names.map((weekday, i) => {
      const d = new Date(mon);
      d.setDate(mon.getDate() + i);
      const date = ymd(d);
      const t = (id: string, title: string, min: number, block: string, link?: unknown) => ({
        id: `${id}:${date}`, title, estimated_minutes: min, block_id: block, date, priority: "medium", running: false,
        status: done.has(`${id}:${date}`) || i < todayIdx ? "done" : "pending", ...(link ? { link } : {}),
      });
      const b = (id: string, title: string, start: number, end: number, kind: string, tasks: unknown[]) => ({
        id, title, kind, category: 4, start, end, start_time: hm(start), end_time: hm(end), skipped: false, moved: false, tasks,
      });
      const blocks = [
        b("wake", "Morning pages", 7 * 60, 7 * 60 + 30, "ritual", [t("med", "Read Meditations", 30, "wake", meditations)]),
        ...(i < 5 ? [b("work", "Work at Grifols", 9 * 60, 17 * 60, "fixed", [])] : [b("write", "Writing block", 10 * 60, 12 * 60, "work", [t("draft", "Draft chapter four", 60, "write"), t("edit", "Tidy the outline", 30, "write")])]),
        ...(i % 2 === 0 ? [b("gym", "Gym", 18 * 60, 19 * 60, "work", [t("lift", "Lift", 45, "gym")])] : []),
        b("bed", "Bedtime reading", 21 * 60 + 30, 22 * 60, "ritual", [t("dune", "Read Dune", 30, "bed", dune)]),
      ];
      return { date, weekday, blocks, loose_tasks: i === todayIdx ? [{ id: "bank", title: "Call the bank", estimated_minutes: 20, block_id: null, date, priority: "high", running: false, status: done.has("bank") ? "done" : "pending" }] : [] };
    });
  const today = ymd(now);
  const timeNow = hm(now.getHours() * 60 + now.getMinutes());
  const answer = async (method: string, path: string) => {
    const days = build();
    if (method === "PATCH") {
      done.add(decodeURIComponent(path.split("/").pop() ?? ""));
      return { ok: true as const, status: 200, data: { task: {} } };
    }
    if (path.startsWith("/today")) return { ok: true as const, status: 200, data: { ...days[todayIdx], today, time_now: timeNow } };
    return { ok: true as const, status: 200, data: { week: days[0].date, days } };
  };
  return { answer, days: build(), today, timeNow, todayIdx };
}

/**
 * `?widgets` — the calendar plugin in Chat over a made-up week: an older day
 * card (folded), a receipt, and the live week card. `&peek`, `&half`, `&full`
 * open the live view at that size; without one it is put away.
 */
const WidgetsLab: React.FC = () => {
  const { injectDisplayMessage } = useChat();
  useEffect(() => {
    const hash = window.location.hash;
    let alive = true;
    void (async () => {
      const [{ setCalendarTransport, toDay, weekCard, minutesOf }, { calendarLive }, { widgetSurface }] = await Promise.all([
        import("@/plugins/calendar/calendarData"),
        import("@/plugins/calendar/calendarLive"),
        import("@/lib/widgetSurface"),
      ]);
      if (!alive) return;
      const lab = labWeek();
      setCalendarTransport(lab.answer);
      calendarLive.reset();
      const days = lab.days.map(toDay);
      const now = minutesOf(lab.timeNow);
      const card = (kind: string, data: unknown, ago = 0) => ({ name: "calendar", summary: "", ok: true, widget: { plugin: "calendar", kind, data, at: Date.now() - ago } });
      injectDisplayMessage("Here is today. The bank call is the one with a deadline.", [card("day", { day: days[lab.todayIdx], today: lab.today, now }, 600_000)]);
      setTimeout(() => injectDisplayMessage("Done. Half an hour of Dune before bed, every night.", [card("change", { verb: "added", what: "block", title: "Bedtime reading", when: "9:30pm–10pm", book: { id: "lab-dune", title: "Dune" }, count: 7, focusId: "bed" }, 300_000)]), 40);
      setTimeout(() => injectDisplayMessage(hash.includes("day") ? "Today again, as it stands now." : "Your week is up. Thursday is the busy one.", [hash.includes("day") ? card("day", { day: days[lab.todayIdx], today: lab.today, now }) : card("week", weekCard(days, days[0].date, lab.today, now))]), 80);
      if (hash.includes("peek")) widgetSurface.open("calendar", "peek");
      else if (hash.includes("half")) widgetSurface.open("calendar", "half");
      else if (hash.includes("full")) widgetSurface.open("calendar", "full");
      else widgetSurface.close();
    })();
    return () => { alive = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Index />;
};

/**
 * `?richchat` — rich Chat replies (see RichChatLab).
 *
 * `?richnotes` — the Meditations notebook with notes Chat might write: a
 * table, callouts, a checklist (tick it), footnotes, math, code, a diagram,
 * a broken diagram and blocked HTML/images. Press and hold a note to pick it.
 *
 * `?tables` — tables in Chat at any width: a 4-column table (cards on a phone,
 * a table when wide), a wide 6-column one, and a 2-column one that always
 * stays a table. Open Chat (`&tab=Chat` on a phone) to see them.
 */
const TablesLab: React.FC = () => {
  const { injectDisplayMessage } = useChat();
  useEffect(() => {
    injectDisplayMessage(`Here's how the three books compare:

| Book | Author | Pages | Best for |
|---|---|---|---|
| Meditations | Marcus Aurelius | 254 | Short daily reflections before work |
| Letters from a Stoic | Seneca | 254 | Practical advice on time, money and friendship |
| The Obstacle Is the Way | Ryan Holiday | 224 | Turning setbacks into a plan |`);
    setTimeout(() => injectDisplayMessage(`Chapter by chapter:

| Ch. | Title | Main idea | Key quote | Pages | Read time |
|---|---|---|---|---|---|
| 1 | Debts and Lessons | Gratitude to the people who shaped him | "From my grandfather Verus I learned good morals" | 12 | 9 min |
| 2 | On the River Gran | Act now, life is short | "Do every act of your life as if it were your last" | 10 | 7 min |
| 5 | Rising Early | Getting out of bed to do your work | "At dawn, when you have trouble getting out of bed…" | 14 | 11 min |`), 40);
    setTimeout(() => injectDisplayMessage(`Quick key:

| Word | Meaning |
|---|---|
| Logos | The reason that orders the world |
| Apatheia | Freedom from destructive passions |`), 80);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Index />;
};

const NB = (id: string, name: string, color: string, notes: number, parent?: string, due = 0): WikiWithStats => ({
  id, user_id: "lab", name, description: "", cover_color: color, tags: parent ? [`in:${parent}`] : [],
  is_default: false, is_meta: false, last_loaded_at: null, created_at: "", updated_at: "",
  entry_count: notes, due_count: due,
});
const LAB_NOTEBOOKS: WikiWithStats[] = [
  NB("n-my", "My notes", "#7C3AED", 42, undefined, 3),
  NB("n-stoics", "Stoics", "#10B981", 18),
  NB("n-med", "Meditations", "#0EA5E9", 31, "n-stoics", 2),
  NB("n-med-5", "Book 5 — on rising early", "#2563EB", 6, "n-med"),
  NB("n-seneca", "Seneca's letters", "#F59E0B", 12, "n-stoics"),
  NB("n-prog", "Programming craft", "#EF4444", 9),
  NB("n-sicp", "SICP exercises", "#EC4899", 27, "n-prog", 1),
  NB("n-prag", "Pragmatic Programmer", "#8B5CF6", 14, "n-prog"),
  NB("n-dune", "Dune lore", "#F59E0B", 57),
  NB("n-startup", "Startup strategy", "#2563EB", 0),
];

/** Lab notes spread over time, so every wording of a date is on show. */
const LAB_AGES_DAYS = [0, 1, 7, 40, 400];
let labNoteCount = 0;
const labStamp = () => new Date(Date.now() - LAB_AGES_DAYS[labNoteCount++ % LAB_AGES_DAYS.length] * 86_400_000).toISOString();
const LAB_NOTE = (id: string, title: string, content: string, hook: string | null = null): KnowledgeEntry => ({
  id, user_id: "lab", wiki_id: "n-med", title, content, hook, entry_type: "concept", source_book_id: null, tags: [],
  confidence: 0.9, valid_from: null, valid_to: null, created_at: labStamp(), updated_at: "2026-12-21T09:00:00Z",
  author: "assistant",
} as unknown as KnowledgeEntry);

const FOUND_NOTE: KnowledgeEntry = {
  ...LAB_NOTE("note-found", "Document Pointer: High-Oxalate Superfoods Catalog (Toxic Superfoods)", `Spinach, almonds and beets lead the book's list of worst offenders.

- **Book Identification:** Toxic Superfoods by Sally K. Norton (Book identification number: 8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a)
- **Book ID:** 8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a
- **Anchored Locator:** Directly verified and linked to the table.
- **Worst offenders:** spinach, almonds, beets, rhubarb, sweet potatoes`),
  locators: [{ chapter_id: "lab-ch", char_start: 100, char_end: 180, page: 23, page_checked: true, quote: "Table 3.1 is a list of typical servings of high-oxalate foods", book_id: "lab-toxic", book_title: "Toxic Superfoods (Sally K. Norton)", chapter_name: "How Much Is Too Much?" }],
} as unknown as KnowledgeEntry;

const RICH_NOTES: KnowledgeEntry[] = [
  FOUND_NOTE,
  LAB_NOTE("note-compare", "The three Stoics compared", `## At a glance

| Writer | Role | Best book | Read it for |
|---|---|---|---|
| Marcus Aurelius | Emperor | *Meditations* | Calm in a crowded day |
| Seneca | Statesman, playwright | *Letters from a Stoic* | Time, money, friendship |
| Epictetus | Freed slave, teacher | *Discourses* | What is up to you |

> [!TIP]
> Start with Seneca: the letters are short and each one stands alone.

### Reading plan

- [x] Letters 1–10
- [ ] Meditations, book 2
- [ ] Discourses, book 1 ch. 1

Seneca wrote 124 letters to Lucilius.[^1] Tickets to the talk cost $5 and $10.

[^1]: Some count 124; a few manuscripts are lost.`),
  LAB_NOTE("note-math", "Compound interest in Seneca's terms", `Seneca's point about time works like interest: small daily losses add up.

The growth after $n$ years at rate $r$ is

$$
A = P\\left(1 + \\frac{r}{n}\\right)^{nt}
$$

> [!WARNING] Not financial advice
> The numbers only show the shape of the curve.

\`\`\`py
def grow(p, r, years):
    return p * (1 + r) ** years  # a very long line to check that code scrolls sideways inside its own box on a phone
\`\`\``),
  LAB_NOTE("note-diagram", "How a Stoic judges an event", `\`\`\`mermaid
flowchart LR
  E[Something happens] --> Q{Is it up to me?}
  Q -- Yes --> A[Act well]
  Q -- No --> B[Accept it]
  A --> P[Peace of mind]
  B --> P
\`\`\`

> [!NOTE]
> From Epictetus, *Enchiridion* 1.

See https://en.wikipedia.org/wiki/Enchiridion_of_Epictetus_and_its_very_long_url_that_must_wrap_on_a_phone_screen for more.`),
  LAB_NOTE("note-plain", "Memento mori", "Remember you will die — not as gloom, but as a reason to spend today well."),
  LAB_NOTE("note-broken", "A diagram that will not draw", "```mermaid\nflowchart LR\n  A -->\n```\n\n<b>raw html shows as text</b> and ![tracker](https://evil.example/x.png) is blocked."),
];

/**
 * `?richchat` — Chat replies with callouts, math, code colours and a diagram,
 * then a reply "still streaming" with its diagram fence not yet closed.
 * `&tab=Chat` on a phone.
 */
const RichChatLab: React.FC = () => {
  const { injectDisplayMessage } = useChat();
  useEffect(() => {
    injectDisplayMessage(`## How a Stoic judges an event

> [!TIP]
> Ask one question first: *is this up to me?*

\`\`\`mermaid
flowchart LR
  E[Something happens] --> Q{Up to me?}
  Q -- Yes --> A[Act well]
  Q -- No --> B[Accept it]
\`\`\`

Growth after $t$ years: $$A = P(1+r)^t$$

\`\`\`py
def grow(p: float, r: float, t: int) -> float:
    """Seneca's interest on time."""
    return p * (1 + r) ** t  # small losses add up
\`\`\`

- [x] Letters 1–10
- [ ] Meditations, book 2`);
    setTimeout(() => injectDisplayMessage(`Here's the plan as a diagram:

\`\`\`mermaid
flowchart TD
  A[Read a letter] --> B[Write one line`), 60);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Index />;
};

/** The Notebooks list and an open notebook over a tree held in memory. */
const NotebooksLab: React.FC<{ variant: "tree" | "flat" | "empty"; openId?: string }> = ({ variant, openId }) => {
  const real = useApp();
  const [list, setList] = React.useState<WikiWithStats[]>(() =>
    variant === "empty" ? [] : variant === "flat" ? LAB_NOTEBOOKS.slice(0, 4).map((w) => ({ ...w, tags: [] })) : LAB_NOTEBOOKS);
  const listRef = React.useRef(list);
  listRef.current = list;
  const store = useMemo<NotebookStore>(() => ({
    list: async () => listRef.current,
    create: async (input) => {
      const w = { ...NB(`n-${Date.now()}`, input.name, input.cover_color || "#7C3AED", 0), tags: input.tags || [] };
      setList((l) => (listRef.current = [...l, w]));
      return w;
    },
    update: async (id, updates) => setList((l) => (listRef.current = l.map((w) => (w.id === id ? { ...w, ...updates } : w)))),
    remove: async (id) => setList((l) => (listRef.current = l.filter((w) => w.id !== id))),
  }), []);
  const [tab, setTab] = React.useState<typeof real.activeTab>(openId ? "wiki" : "wikis");
  const [viewed, setViewed] = React.useState<string | null>(openId ?? null);
  const value = useMemo(() => ({
    ...real,
    wikis: list,
    activeWikiId: "n-my",
    activeWikiIds: ["n-my"],
    viewedWikiId: viewed,
    activeTab: tab,
    setActiveTab: setTab,
    openNotebook: (id: string) => { setViewed(id); setTab("wiki"); },
    refreshWikis: async () => {},
  }), [real, list, tab, viewed]);
  useEffect(() => {
    // `&tips` runs Bookworm's Notebooks tour over the list.
    beginOnboarding("lab-notebooks", "veteran");
    if (window.location.hash.includes("tips")) replayOnboarding();
  }, []);
  return (
    <AppContext.Provider value={value as typeof real}>
      <div className="h-app bg-background">
        {tab === "wiki" ? <WikiPanel /> : <WikiLibrary store={store} />}
        <WormCoach />
      </div>
    </AppContext.Provider>
  );
};

/** The shell as a brand-new account meets it. */
const OnboardingLab: React.FC = () => {
  useEffect(() => {
    const hash = window.location.hash;
    beginOnboarding("lab", "new");
    replayOnboarding();
    if (!hash.includes("tips")) openSetup((/step=(\w+)/.exec(hash)?.[1] as SetupStep) ?? null);
  }, []);
  return <Index />;
};

/**
 * `?phone` — acting on the phone, with a pretend phone behind it: something
 * done (with Undo), an offer from a book page, and a recipe being walked
 * through. `&offer` ends on the offer, `&start` starts the steps.
 */
const PhoneLab: React.FC = () => {
  const { injectDisplayMessage } = useChat();
  useEffect(() => {
    const hash = window.location.hash;
    void Promise.all([import("@/lib/phone/phoneLink"), import("@/lib/phoneTool")]).then(async ([link, tool]) => {
      link.setPhoneStandIn(tool.PHONE_ACTIONS, async (f) => ({ ok: true, shown: "opened", before: 93, now: typeof f.percent === "number" ? f.percent : 40 }));
      const ctx = (said: string) => ({ said, resolveBook: () => ({ id: "lab-kyoto", title: "Kyoto: A Walking Guide" }) });
      const show = async (text: string, args: unknown, said: string) => injectDisplayMessage(text, [(await tool.executePhoneTool(args, ctx(said))).event]);
      await show("Turned it down.", { action: "volume", percent: 40 }, "volume to 40");
      const offer = () => show("The page is about Kinkaku-ji. Want the way there?", { action: "directions", to: "Kinkaku-ji, 1 Kinkakujicho, Kita Ward, Kyoto", book_id: "k", page: 29 }, "take me there");
      const steps = () => show("Starting now.", { action: "walk", title: "Miso soup for two", book_id: "k", page: 112, steps: [
        { say: "Warm three cups of dashi until it steams, not boils." }, { say: "Add the tofu and simmer gently for 3 minutes.", seconds: 180 }, { say: "Take it off the heat and stir in two spoons of miso." }] }, hash.includes("start") ? "walk me through it" : "what is this");
      if (hash.includes("offer")) { await steps(); setTimeout(offer, 60); } else { await offer(); setTimeout(steps, 60); }
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return <Index />;
};

/**
 * `?programs` — phone programs, with a pretend phone: a new one, one that
 * replaces a saved one, a saved one, a running one, one that went wrong, and
 * the list in Settings. `&empty` has none saved. `&chat` puts them in the real
 * Chat instead (`&chat=run` ends on the running one, `&chat=saved` on the
 * saved one), `&wrong` shows a run with a problem. Replaces whatever is saved
 * on this dev server.
 */
const ProgramsLab: React.FC = () => {
  const { injectDisplayMessage } = useChat();
  const [cards, setCards] = useState<React.ReactNode>(null);
  useEffect(() => {
    const hash = window.location.hash;
    let stop = () => {};
    void Promise.all([import("@/lib/phone/phoneLink"), import("@/lib/phoneTool"), import("@/lib/phone/programs"), import("@/lib/phone/programRunner"), import("@/plugins/phone/PhoneCard"), import("@/components/PhoneProgramsSettings")]).then(([link, tool, { programStore, describeProgram }, { programRunner }, { default: Card }, { default: Settings }]) => {
      link.setPhoneStandIn([...new Set([...tool.PHONE_ACTIONS, "youtube", "screenshot", "pin"])], async (f) => (f.action === "open_app" ? { ok: false, code: "not_found", error: "Notes is not on this phone." } : { ok: true, shown: "asked", before: 60, now: 20 }));
      const set = (list: readonly PhoneProgram[]) => { for (const p of programStore.get()) programStore.remove(p.id); for (const p of list) programStore.save(p); };
      stop = () => programRunner.stop();
      const make = (id: string, name: string, steps: ProgramStep[]): PhoneProgram => ({ id: `lab-${id}`, name, steps, savedAt: Date.now() });
      const wait = (minutes: number): ProgramStep => ({ act: "wait", seconds: minutes * 60 });
      const volume = (percent: number): ProgramStep => ({ act: "volume", fields: { percent } });
      const light = (on: boolean): ProgramStep => ({ act: "flashlight", fields: { on } });
      const lofi = make("lofi", "Lofi wind-down", [{ act: "youtube", fields: { query: "lofi hip hop" } }, wait(30), volume(20)]);
      const bed = make("bed", "Bedtime", [volume(10), { act: "if", when: { battery_below: 30 }, then: [{ act: "say", text: "Plug me in before you sleep." }], else: [{ act: "say", text: "Good night." }] }, light(false), { act: "alarm", fields: { hour: 7, minute: 0 } }]);
      const long = make("long", "Pomodoro with a flashing light at the end of every round", [{ act: "repeat", times: 4, steps: [{ act: "say", text: "Time to focus." }, wait(25), { act: "repeat", times: 3, steps: [light(true), { act: "wait", seconds: 1 }, light(false)] }, { act: "say", text: "Take a break." }, wait(5)] }, volume(60), { act: "play", fields: { query: "something cheerful" } }, { act: "say", text: "All four rounds are done." }]);
      const tea = make("tea", "Tea timer", [light(true), wait(4), { act: "say", text: "Your tea is ready." }]);
      const notes = make("notes", "Morning notes", [volume(40), { act: "open_app", fields: { app: "Notes" } }]);
      set(hash.includes("empty") ? [] : [bed, tea, long]);
      const card = (kind: string, data: object) => ({ plugin: "phone", kind, data, at: Date.now() });
      const offer = (p: PhoneProgram, extra = {}) => card("program", { program: p, ...describeProgram(p), ...extra });
      const run = (p: PhoneProgram) => { programRunner.run(p); return card("program-run", { runId: programRunner.get()?.runId ?? "", program: p }); };
      const newer = { ...bed, steps: [...bed.steps, volume(0)] };
      if (hash.includes("&chat")) {
        const show = (text: string, widget: ReturnType<typeof card>) => injectDisplayMessage(text, [{ name: "phone", summary: "", ok: true, widget }]);
        show("Here it is. Look it over, then tap Save.", offer(lofi));
        if (hash.includes("chat=saved")) setTimeout(() => show("You saved this one already.", offer(bed)), 60);
        if (hash.includes("chat=run")) setTimeout(() => show("Starting Tea timer.", run(tea)), 60);
        return;
      }
      const host = { openBook: () => {}, openSurface: () => {} };
      const wrong = hash.includes("wrong");
      const sheet: [string, ReturnType<typeof card>, boolean][] = [
        ["New", offer(lofi), true], ["New, long, with something it cannot do", offer({ ...long, id: "lab-long-2" }, { cannot: ["YouTube", "screenshots"] }), true],
        ["A new version", offer(newer, { replaces: true }), true], ["Saved", offer(bed), true], ["Older", offer(lofi), false],
        [wrong ? "Went wrong" : "Running", run(wrong ? notes : tea), true],
      ];
      setCards(
        <main className="h-screen overflow-auto bg-background text-foreground p-3">
          <div className="grid gap-x-4 gap-y-5 items-start [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
            <div data-lab="Settings"><Settings /></div>
            {sheet.map(([title, record, live]) => <section key={title} data-lab={title} className="pr-4"><h2 className="text-xs text-on-surface-variant">{title}</h2><Card record={record} live={live} host={host} /></section>)}
          </div>
        </main>,
      );
    });
    return () => stop();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return window.location.hash.includes("&chat") ? <Index /> : <>{cards}</>;
};

/**
 * `?screen` — using the phone's screen, with a pretend phone and a pretend
 * model: a task waiting to start, a question before posting, something to be
 * scheduled, and Settings. `&off` has Android's switch off, `&empty` nothing
 * scheduled, `&chat` a task in the real Chat (type "start", "yes", "stop").
 */
const ScreenLab: React.FC = () => {
  const { injectDisplayMessage } = useChat();
  const [cards, setCards] = useState<React.ReactNode>(null);
  useEffect(() => {
    const hash = window.location.hash;
    let stop = () => {};
    void Promise.all([import("@/lib/phone/phoneLink"), import("@/lib/phone/screenLink"), import("@/lib/phone/screenAgent"), import("@/lib/phoneScreenTool"), import("@/lib/phone/schedules"), import("@/plugins/phone/PhoneCard"), import("@/components/PhoneScreenSettings")]).then(([link, hands, { screenAgent }, tool, { schedules }, { default: Card }, { default: Settings }]) => {
      const text = "Good morning from the trail. Minus twelve and not a cloud.";
      const names = [["Clock"], ["Create", "Follow"], ["Write a caption…", "Post"], ["Your post is up"]];
      let at = 0, stamp = 1;
      const look = () => ({ stamp: stamp++, app: at ? "Instagram" : "Home", pkg: at ? "com.instagram.android" : "com.launcher", changed: true, els: names[at].map((t, i) => ({ i, k: at === 2 && i === 0 ? "field" : at === 3 ? "text" : "button", t, b: [0, i * 100, 1000, 90] })) });
      const isOff = hash.includes("&off");
      link.setPhoneStandIn(["open_app", "screen", "schedule", "screenshot"], async (f) => {
        await new Promise((r) => setTimeout(r, 500));
        if (f.action === "open_app") at = 1;
        if (f.op === "begin") at = 0;
        if (f.op === "tap") at = Math.min(3, at + 1);
        if (f.op === "status") return { ok: true, on: !isOff };
        return { ok: true, exact: true, ...(["look", "tap", "type"].includes(String(f.op)) ? look() : {}) };
      });
      hands.setHandsOn(!isOff);
      const script = [{ do: "open_app", app: "Instagram" }, { do: "tap", n: 0 }, { do: "type", n: 0, text }, { do: "tap", n: 1 }, { do: "done", text: "Posted. Instagram says your post is up." }];
      const next = async () => {
        await new Promise((r) => setTimeout(r, 700));
        const done = screenAgent.get()?.log.filter((l) => l.worked).length ?? 0;
        return { args: script[Math.min(done, script.length - 1)], text: "" };
      };
      // VoiceProvider lends the real model whenever it mounts; this one stays.
      const brain = window.setInterval(() => screenAgent.setBrain({ ready: () => true, sees: () => false, next }), 100);
      stop = () => { clearInterval(brain); screenAgent.stop(); };
      const said = "post good morning from the trail on instagram";
      const ai = "If a picture or video was made with AI and looks real, these apps want it labelled.";
      if (hash.includes("&chat")) {
        window.setTimeout(() => void tool.executePhoneScreenTool({ action: "do", task: "Open Instagram and post the text.", text }, { said }).then((o) => injectDisplayMessage("Say start, or tap Start.", [o.event])), 300);
        return;
      }
      for (const s of schedules.get()) schedules.cancel(s.id);
      const when = { hour: 18, minute: 0, days: [2, 3, 4, 5, 6] };
      const run = { said: "post this to X every weekday at 6 pm", hint: "Post the text on X.", text };
      if (!hash.includes("empty")) schedules.approve({ id: "lab-s", name: "Trail post", when, run });
      if (!isOff) screenAgent.start({ id: "lab-run", said, text, mode: "ask" });
      const card = tool.screenCard;
      const sheet: [string, ReturnType<typeof card>][] = [
        ["Waiting to start", card("screen-offer", { offerId: "lab-offer", said, hint: "Open Instagram and post the text.", text, warn: [ai] })],
        ["Going, then a question", card("screen-run", { taskId: "lab-run", said })],
        ["To be scheduled", card("screen-schedule", { schedule: { id: "lab-plan", name: "Trail post", when, run }, time: "Every weekday at 6:00 PM", warn: ["X does not allow this kind of automatic posting and could limit your account. Its own scheduler is safer."] })],
        ["Auto mode, or the switch", card("screen-auto", {})], ["Over", card("screen-run", { taskId: "gone", said })],
      ];
      const host = { openBook: () => {}, openSurface: () => {} };
      setCards(
        <main className="h-screen overflow-auto bg-background text-foreground p-3">
          <div className="grid gap-x-4 gap-y-5 items-start [grid-template-columns:repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
            <div data-lab="Settings"><Settings /></div>
            {sheet.map(([title, record]) => <section key={title} data-lab={title} className="pr-4"><h2 className="text-xs text-on-surface-variant">{title}</h2><Card record={record} live host={host} /></section>)}
          </div>
        </main>,
      );
    });
    return () => stop();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return window.location.hash.includes("&chat") ? <Index /> : <>{cards}</>;
};

const ArenaLab: React.FC = () => {
  const hash = window.location.hash;
  useEffect(() => {
    const t = setTimeout(() => {
      if (hash.includes("open")) document.querySelector<HTMLElement>("[data-deck-card]")?.click();
      const tab = /tab=([A-Za-z]+)/.exec(hash)?.[1];
      if (tab) document.querySelector<HTMLElement>(`[data-mobile-nav] button[aria-label="${tab}"]`)?.click();
    }, 600);
    return () => clearTimeout(t);
  }, [hash]);
  if (hash.includes("?wormholes")) return <WormholeLab live={hash.includes("live")} />;
  if (hash.includes("?worm")) return <WormLab />;
  if (hash.includes("?bubbles")) return <BubbleLab />;
  if (hash.includes("?bars")) return <BarLab />;
  if (hash.includes("?phone")) return <PhoneLab />;
  if (hash.includes("?programs")) return <ProgramsLab />;
  if (hash.includes("?screen")) return <ScreenLab />;
  if (hash.includes("?paper")) return <PaperLab resume={hash.includes("resume")} />;
  if (hash.includes("?library")) return <LibraryLab />;
  if (hash.includes("?reader")) return <ReaderLab html={hash.includes("html")} />;
  if (hash.includes("?chat")) return <ChatLab />;
  if (hash.includes("?widgets")) return <WidgetsLab />;
  if (hash.includes("?tables")) return <TablesLab />;
  if (hash.includes("?richchat")) return <RichChatLab />;
  if (hash.includes("?richnotes")) {
    setLabNotes(RICH_NOTES);
    // Chat "just edited" the math note: its Undo bar shows.
    saveNoteSnapshot("note-math", "Seneca's point about time works like interest.", RICH_NOTES[1].content);
    return <NotebooksLab variant="tree" openId="n-med" />;
  }
  if (hash.includes("?notebooks")) return <NotebooksLab variant={hash.includes("empty") ? "empty" : hash.includes("flat") ? "flat" : "tree"} />;
  if (hash.includes("?onboarding")) return <OnboardingLab />;
  return hash.includes("?deck") ? <DeckLab /> : <Index />;
};

export default ArenaLab;
