import React from "react";
import { createRoot, type Root } from "react-dom/client";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { BookDocument } from "@/types/library";
import type { BookFolder } from "@/lib/bookFolders";

/**
 * The library: a gallery of bookcases you swipe through, and the shelf you
 * open from it. (The motion itself is checked in a real browser:
 * docs/shelf-gallery/behave.mjs.)
 *
 * What is pinned here is the contract between books, shelves and Chat:
 *   - at rest there is the gallery and nothing else to read or work;
 *   - looking at a shelf must not load it;
 *   - "Ask Chat" lets you choose which of the open shelf's books go, then
 *     loads that shelf and KEEPS the notebook;
 *   - a shelf's contents are the truth, whatever is typed in the search box;
 *   - opening a book to read leaves what Chat has loaded alone.
 */

const app = vi.hoisted(() => ({
  loadFocus: vi.fn(async () => ({})),
  toggleBookShelf: vi.fn(async () => {}),
  createShelf: vi.fn(),
  activeWikis: [] as { id: string; name: string }[],
  loaded: { shelfId: null as string | null, bookIds: [] as string[], excludedIds: [] as string[] },
}));

vi.mock("@/context/AppContext", () => ({
  useApp: () => ({
    toggleBookShelf: app.toggleBookShelf, createShelf: app.createShelf, renameShelf: vi.fn(), deleteShelf: vi.fn(),
    loadFocus: app.loadFocus, activeWikis: app.activeWikis, membershipLoaded: true,
    applyChapterGists: vi.fn(), applyBookSummary: vi.fn(), applyShelfDigest: vi.fn(), setBookCover: vi.fn(),
  }),
}));
vi.mock("@/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("@/hooks/useChatSettings", () => ({
  useChatSettings: () => ({ apiKey: "k", selectedModel: "m", geminiApiKey: "", nvidiaKeyLast4: "" }),
}));
vi.mock("@/lib/chatBooks", () => ({
  bookContextStore: { init: vi.fn(), subscribe: () => () => {}, get: () => app.loaded },
  bookHasCatalog: () => false,
  BOOK_CONTEXT_MAX_BOOKS: 8,
}));
vi.mock("@/lib/catalogJobs", () => ({ catalogJobs: { enqueue: vi.fn() } }));
vi.mock("@/lib/shelfDigest", () => ({ acquireDigestRun: () => true, releaseDigestRun: vi.fn(), generateShelfDigest: vi.fn() }));
vi.mock("@/lib/shelfMarks", () => ({ useShelfMarks: () => new Map() }));
vi.mock("@/components/WikiQuickSwitcher", () => ({ OPEN_NEURON_SWITCHER_EVENT: "open-neuron-switcher" }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import LibraryDeck from "@/components/LibraryDeck";

const act = React.act as unknown as (cb: () => void | Promise<void>) => Promise<void>;

const book = (id: string, folderIds: string[] = []): BookDocument => ({
  id, title: `Book ${id}`, fileName: `${id}.pdf`, fileData: "", pageCount: 100,
  chapters: [], addedAt: 1_000 - Number(id.replace(/\D/g, "")), folderIds,
});
const shelf = (id: string, name: string): BookFolder => ({ id, user_id: "u1", name, sort_index: 0, created_at: "", updated_at: "" });

const SHELVES = [shelf("s1", "Stoics"), shelf("s2", "Design")];
const BOOKS = [book("b1", ["s1"]), book("b2", ["s1"]), book("b3", ["s2"]), book("b4")];

let host: HTMLDivElement;
let root: Root;

const mount = async (props: Partial<React.ComponentProps<typeof LibraryDeck>> = {}) => {
  await act(async () => {
    root.render(
      <LibraryDeck
        books={BOOKS}
        allBooks={BOOKS}
        shelves={SHELVES}
        filtered={false}
        softDelete
        busyByBook={new Map()}
        handlers={{ onRead: vi.fn(), onDetect: vi.fn(), onExtractFigures: vi.fn(), onRemove: vi.fn(), onRename: vi.fn() }}
        {...props}
      />,
    );
  });
};
const cases = () => Array.from(host.querySelectorAll<HTMLElement>(".cc-case"));
const caseNamed = (name: string) => cases().find((c) => c.querySelector(".cc-case-name")?.textContent === name)!;
const open = () => host.querySelector<HTMLElement>(".cc-open");
const tiles = () => Array.from(open()!.querySelectorAll<HTMLElement>("[data-deck-card]"));
const back = async () => { await act(async () => { open()!.querySelector<HTMLElement>("[data-back]")!.click(); }); };
/** Open a shelf the way a person does: from the gallery, by tapping it. */
const openShelf = async (name: string) => {
  while (open()) await back();
  await act(async () => { caseNamed(name).click(); });
};
const button = (name: string) => Array.from(open()!.querySelectorAll("button")).find((b) => b.textContent!.includes(name))!;
const pickTiles = () => Array.from(host.querySelectorAll<HTMLButtonElement>(".cc-pick"));
/** Press the confirm button and let the lift-off finish. */
const confirm = async () => {
  vi.useFakeTimers();
  try {
    await act(async () => { host.querySelector<HTMLButtonElement>(".cc-pick-go")!.click(); });
    await act(async () => { vi.advanceTimersByTime(400); });
  } finally { vi.useRealTimers(); }
};

beforeEach(() => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  app.loadFocus.mockClear();
  app.toggleBookShelf.mockClear();
  app.createShelf.mockReset();
  app.activeWikis = [];
  app.loaded = { shelfId: null, bookIds: [], excludedIds: [] };
  localStorage.clear();
  sessionStorage.clear();
  Element.prototype.scrollIntoView = vi.fn();
  // Calm: opening a shelf at the side is a step, not a glide to wait for.
  window.matchMedia = ((q: string) => ({ matches: q.includes("reduced-motion"), media: q, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {} })) as unknown as typeof window.matchMedia;
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => { root.unmount(); });
  host.remove();
});

describe("the gallery of shelves", () => {
  it("is all there is until a shelf is opened", async () => {
    await mount();
    expect(cases().map((c) => c.querySelector(".cc-case-name")!.textContent)).toEqual(["All books", "Stoics", "Design", "Not sorted yet", "New shelf"]);
    expect(open()).toBeNull();
    expect(host.querySelector('[aria-label^="Sort books"]')).toBeNull();
    expect(host.querySelector('[aria-roledescription="carousel"]')).toBeTruthy();
  });

  it("says each shelf's true size, and only the middle one is in the tab order", async () => {
    await mount();
    expect(caseNamed("Stoics").getAttribute("aria-label")).toBe("Open Stoics, 2 books");
    expect(caseNamed("Design").getAttribute("aria-label")).toBe("Open Design, 1 book");
    expect(cases().filter((c) => c.tabIndex === 0)).toHaveLength(1);
  });

  it("opens a shelf on its own books, with a place for the next one", async () => {
    await mount();
    await openShelf("Stoics");
    expect(open()!.querySelector("h2")!.textContent).toContain("Stoics");
    expect(tiles()).toHaveLength(2);
    expect(open()!.querySelector(".cc-open-slot")).toBeTruthy();
    // The gallery behind is out of reach of a finger, a key and a reader.
    expect(host.querySelector(".cc-gallery")!.hasAttribute("inert")).toBe(true);
  });

  it("looking at shelves does not load them", async () => {
    await mount();
    await openShelf("Stoics");
    await openShelf("Design");
    await back();
    expect(app.loadFocus).not.toHaveBeenCalled();
  });

  it("closes with the arrow and with Escape", async () => {
    await mount();
    await openShelf("Stoics");
    await back();
    expect(open()).toBeNull();
    await openShelf("Stoics");
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(open()).toBeNull();
  });

  it("finds the shelf still open after reading a book, and the gallery when it is gone", async () => {
    await mount();
    await openShelf("Design");
    await act(async () => { root.unmount(); });
    root = createRoot(host);
    await mount();
    expect(open()!.dataset.openShelf).toBe("s2");
    await mount({ shelves: [SHELVES[0]] });
    expect(open()).toBeNull();
  });

  it("starts on the shelf Chat has, when none is remembered", async () => {
    app.loaded = { shelfId: "s2", bookIds: [], excludedIds: [] };
    await mount();
    expect(host.querySelector(".cc-case[data-active]")!.getAttribute("data-case")).toBe("s2");
    expect(caseNamed("Design").getAttribute("aria-label")).toContain("Chat has this shelf");
  });

  it("offers a list once there are too many to swipe through", async () => {
    await mount();
    expect(host.querySelector("[data-list]")).toBeNull();
    await mount({ shelves: Array.from({ length: 9 }, (_, i) => shelf(`m${i}`, `Shelf ${i}`)) });
    await act(async () => { host.querySelector<HTMLElement>("[data-list]")!.click(); });
    expect(document.querySelector('[aria-label="Find a shelf"]')).toBeTruthy();
    const rows = Array.from(document.querySelectorAll<HTMLElement>(".cc-shelf-row"));
    await act(async () => { rows.find((r) => r.textContent!.includes("Shelf 7"))!.click(); });
    expect(host.querySelector(".cc-case[data-active]")!.getAttribute("data-case")).toBe("m7");
    expect(app.loadFocus).not.toHaveBeenCalled();
  });
});

describe("filling a shelf", () => {
  it("puts a tapped book on the open shelf, and takes it off again", async () => {
    await mount();
    await openShelf("Design");
    await act(async () => { open()!.querySelector<HTMLElement>(".cc-open-slot")!.click(); });
    expect(pickTiles()).toHaveLength(4);
    const pressed = pickTiles().filter((t) => t.getAttribute("aria-pressed") === "true");
    expect(pressed).toHaveLength(1);
    expect(pressed[0].getAttribute("aria-label")).toContain("on this shelf");
    await act(async () => { pickTiles().find((t) => t.textContent!.includes("Book b4"))!.click(); });
    expect(app.toggleBookShelf).toHaveBeenCalledWith("b4", "s2");
  });

  it("opens a new shelf straight away, ready for its first books", async () => {
    const made = shelf("s3", "Physics");
    app.createShelf.mockResolvedValue(made);
    await mount();
    await act(async () => { caseNamed("New shelf").click(); });
    const input = host.querySelector<HTMLInputElement>('[aria-label="New shelf name"]')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "Physics");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { input.form!.requestSubmit(); });
    expect(app.createShelf).toHaveBeenCalledWith("Physics");
    await mount({ shelves: [...SHELVES, made] });
    expect(open()!.dataset.openShelf).toBe("s3");
    expect(pickTiles().length).toBeGreaterThan(0);
  });
});

describe("All books and search", () => {
  it("keeps the sorting and filters inside All books", async () => {
    await mount();
    await openShelf("All books");
    expect(tiles()).toHaveLength(4);
    expect(open()!.querySelector('[aria-label^="Sort books"]')).toBeTruthy();
    expect(open()!.textContent).toContain("Not on a shelf · 1");
  });

  it("shows matches instead of the gallery, and gives the open shelf back after", async () => {
    await mount();
    await openShelf("Stoics");
    await mount({ books: [BOOKS[3]], filtered: true });
    expect(host.querySelector(".cc-stage")).toBeNull();
    expect(host.querySelectorAll("[data-deck-card]")).toHaveLength(1);
    expect(host.querySelector(".cc-use-row")).toBeNull();
    await mount();
    expect(open()!.dataset.openShelf).toBe("s1");
    expect(tiles()).toHaveLength(2);
  });
});

describe("Ask Chat takes the open shelf and keeps the notebook", () => {
  it("loads the shelf with the notebook untouched once the books are confirmed", async () => {
    await mount();
    await openShelf("Stoics");
    await act(async () => { button("Ask Chat").click(); });
    // Choosing comes first: nothing is loaded yet.
    expect(app.loadFocus).not.toHaveBeenCalled();
    expect(pickTiles().map((t) => t.getAttribute("aria-pressed"))).toEqual(["true", "true"]);
    await confirm();
    expect(app.loadFocus).toHaveBeenCalledWith({ kind: "shelf", shelfId: "s1", neurons: { kind: "keep" } });
  });

  it("says which notebook goes along", async () => {
    app.activeWikis = [{ id: "w1", name: "Philosophy notes" }];
    await mount();
    await openShelf("Stoics");
    await act(async () => { button("Ask Chat").click(); });
    expect(open()!.querySelector(".cc-open-line")!.textContent).toContain("with “Philosophy notes”");
  });

  it("is only offered on a shelf that has books", async () => {
    await mount({ shelves: [...SHELVES, shelf("s3", "Empty")] });
    await openShelf("All books");
    expect(button("Ask Chat")).toBeUndefined();
    await openShelf("Empty");
    expect(button("Ask Chat")).toBeUndefined();
    expect(button("Add books")).toBeTruthy();
  });

  it("says Open Chat on the shelf Chat already has", async () => {
    app.loaded = { shelfId: "s1", bookIds: [], excludedIds: [] };
    await mount();
    await openShelf("Stoics");
    expect(button("Open Chat")).toBeTruthy();
  });
});

/**
 * The card's menu must open on TAP, never on touch-down — see
 * promptSwitcherTap.test.tsx for the same bug in Chat's tool row. Here the
 * finger that landed on a card to scroll the Library opened its menu, and the
 * menu, being modal, then stopped the page until it was dismissed.
 */
describe("a book card's menu", () => {
  const card = () => open()!.querySelector<HTMLElement>("[data-deck-card]")!;
  const fire = async (el: HTMLElement, type: string) => {
    await act(async () => { el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 })); });
  };

  it("does not open on pointerdown — that touch may be the start of a scroll", async () => {
    await mount();
    await openShelf("All books");
    await fire(card(), "pointerdown");
    await fire(card(), "pointerup");
    expect(card().getAttribute("data-state")).toBe("closed");
  });

  it("opens on click, closes on a second one, and never locks the page", async () => {
    await mount();
    await openShelf("All books");
    await fire(card(), "pointerdown");
    await fire(card(), "click");
    expect(card().getAttribute("data-state")).toBe("open");
    // A modal Radix menu sets this on <body>; a non-modal one must not.
    expect(document.body.style.pointerEvents).not.toBe("none");
    await fire(card(), "pointerdown");
    await fire(card(), "click");
    expect(card().getAttribute("data-state")).toBe("closed");
  });

  it("takes the book straight to Chat, keeping the notebook", async () => {
    await mount();
    await openShelf("All books");
    await fire(card(), "click");
    const ask = Array.from(document.querySelectorAll<HTMLElement>(".cc-card-menu [role=menuitem]")).find((b) => b.textContent?.includes("Ask Chat"))!;
    await fire(ask, "click");
    expect(app.loadFocus).toHaveBeenCalledTimes(1);
    expect(app.loadFocus).toHaveBeenCalledWith({ kind: "books", bookIds: [expect.any(String)], neurons: { kind: "keep" } });
  });

  it("gets out of the way when the page scrolls", async () => {
    await mount();
    await openShelf("All books");
    await fire(card(), "click");
    expect(card().getAttribute("data-state")).toBe("open");
    await act(async () => { document.dispatchEvent(new Event("scroll")); });
    expect(card().getAttribute("data-state")).toBe("closed");
  });
});

describe("the Library page around the deck", () => {
  const LIBRARY = readFileSync(resolve(__dirname, "../components/Library.tsx"), "utf8");

  it("opens a book to read without touching what Chat has loaded", () => {
    expect(LIBRARY).toContain('void loadFocus({ kind: "book", bookId, neurons: { kind: "keep" }, alongside: true });');
    // The notebook dialog is no longer on the way to reading a book: the
    // page does not take the dialog-raising loader from the app at all.
    expect(LIBRARY).not.toContain("emptyTrash, requestBookLoad");
  });

  it("gives the deck the whole library as well as the search results", () => {
    expect(LIBRARY).toContain("allBooks={sortedBooks}");
  });
});

describe("choosing which of a shelf's books go to Chat", () => {
  const BIG = Array.from({ length: 10 }, (_, i) => book(`k${i + 1}`, ["s9"]));
  const BIG_SHELVES = [...SHELVES, shelf("s9", "Big")];

  it("sends only the books left picked — the rest ride as left out", async () => {
    await mount();
    await openShelf("Stoics");
    await act(async () => { button("Ask Chat").click(); });
    await act(async () => { pickTiles()[1].click(); });
    expect(pickTiles()[1].getAttribute("aria-pressed")).toBe("false");
    expect(host.querySelector(".cc-pick-count")!.textContent).toBe("1");
    await confirm();
    expect(app.loadFocus).toHaveBeenCalledWith({
      kind: "shelf", shelfId: "s1", neurons: { kind: "keep" }, excludedIds: ["b2"],
    });
  });

  it("cannot send nothing, and the arrow puts the shelf back without loading", async () => {
    await mount();
    await openShelf("Stoics");
    await act(async () => { button("Ask Chat").click(); });
    await act(async () => { button("None").click(); });
    expect(host.querySelector<HTMLButtonElement>(".cc-pick-go")!.disabled).toBe(true);
    await back();
    expect(pickTiles()).toHaveLength(0);
    expect(open()!.querySelector("[data-deck-card]")).toBeTruthy();
    expect(app.loadFocus).not.toHaveBeenCalled();
  });

  it("Escape leaves the choice", async () => {
    await mount();
    await openShelf("Stoics");
    await act(async () => { button("Ask Chat").click(); });
    await act(async () => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(pickTiles()).toHaveLength(0);
  });

  it("holds at eight on a bigger shelf and refuses a ninth", async () => {
    await mount({ books: [...BOOKS, ...BIG], allBooks: [...BOOKS, ...BIG], shelves: BIG_SHELVES });
    await openShelf("Big");
    await act(async () => { button("Ask Chat").click(); });
    const pressed = () => pickTiles().filter((t) => t.getAttribute("aria-pressed") === "true").length;
    expect(pickTiles()).toHaveLength(10);
    expect(pressed()).toBe(8);
    const out = pickTiles().find((t) => t.getAttribute("aria-pressed") === "false")!;
    await act(async () => { out.click(); });
    expect(pressed()).toBe(8);
    expect(out.hasAttribute("data-refused")).toBe(true);
    expect(host.querySelector(".cc-open-line")!.textContent).toContain("8 at a time");
  });

  it("starts from what Chat already has of the shelf", async () => {
    app.loaded = { shelfId: "s1", bookIds: [], excludedIds: ["b1"] };
    await mount();
    await openShelf("Stoics");
    await act(async () => { button("Open Chat").click(); });
    expect(pickTiles().map((t) => t.getAttribute("aria-pressed"))).toEqual(["false", "true"]);
    // Unchanged, the button still just opens the chat.
    expect(host.querySelector(".cc-pick-go")!.textContent).toContain("Open Chat");
  });

  it("goes straight to Chat when the shelf has one book — nothing to choose", async () => {
    await mount();
    await openShelf("Design");
    await act(async () => { button("Ask Chat").click(); });
    expect(pickTiles()).toHaveLength(0);
    expect(app.loadFocus).toHaveBeenCalledWith({ kind: "shelf", shelfId: "s2", neurons: { kind: "keep" } });
  });
});
