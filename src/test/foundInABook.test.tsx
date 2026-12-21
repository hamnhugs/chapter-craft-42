/* eslint-disable @typescript-eslint/no-explicit-any */
import { describe, it, expect, vi, beforeEach } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let host: HTMLElement = document.body;
function render(el: React.ReactElement) {
  host = document.createElement("div");
  document.body.appendChild(host);
  act(() => { createRoot(host).render(el); });
}
const screen = {
  getByTestId: (id: string) => {
    const el = host.querySelector(`[data-testid="${id}"]`);
    if (!el) throw new Error(`no ${id}`);
    return el as HTMLElement;
  },
};
const fireEvent = { click: (el: HTMLElement) => act(() => { el.click(); }) };
import type { BookDocument } from "@/types/library";

/**
 * The "Found in a book" loop (docs/found-in-a-book/README.md):
 *   ask → (only an answer) → "save that" → ONE confirmation card → note →
 *   "Open page 23" → the reader.
 * The page is one number everywhere: the tool result Chat reads, the card,
 * and the note's link.
 */

// ── routed supabase fake (as in stage2CardTools.test.ts) ──────────────────
interface RouteCall { table: string; op: "select" | "update" | "rpc"; payload?: any; fn?: string }
const db: { log: RouteCall[]; route: (c: RouteCall) => { data?: any; error?: any } | null } = {
  log: [],
  route: () => null,
};
vi.mock("@/integrations/supabase/client", () => {
  const make = (table: string) => {
    const call: RouteCall = { table, op: "select" };
    const resolve = () => {
      db.log.push(call);
      const r = db.route(call) || {};
      return { data: r.data ?? null, error: r.error ?? null };
    };
    const b: any = {
      select: () => b,
      update: (payload: any) => { call.op = "update"; call.payload = payload; return b; },
      eq: () => b, in: () => b, is: () => b, ilike: () => b, overlaps: () => b,
      order: () => b, range: () => b,
      limit: () => Promise.resolve(resolve()),
      maybeSingle: () => Promise.resolve(resolve()),
      then: (res: any, rej: any) => Promise.resolve(resolve()).then(res, rej),
    };
    return b;
  };
  return {
    supabase: {
      from: (table: string) => make(table),
      rpc: (fn: string, payload: any) => {
        const call: RouteCall = { table: "(rpc)", op: "rpc", fn, payload };
        db.log.push(call);
        const r = db.route(call) || {};
        return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
      },
    },
  };
});

// The book's own page text says where the words are: page 23, while the
// chapter-range estimate says 27 (the real Toxic Superfoods case).
const verify = vi.fn(async (..._a: any[]) => ({ page: 23, label: "23" }) as { page: number; label: string } | null);
vi.mock("@/lib/bookPages", async () => {
  const actual = await vi.importActual<typeof import("@/lib/bookPages")>("@/lib/bookPages");
  return { ...actual, verifyPassagePage: (...a: any[]) => verify(...a) };
});
vi.mock("@/context/AppContext", () => ({ useApp: () => ({ loadBookFile: undefined }) }));

const { executeChatTool: rawExecute } = await import("@/lib/chatTools");
const run = (name: string, args: any, d: any) => rawExecute(name, JSON.stringify(args), d) as Promise<{ result: any; event: any }>;
const { bookContextStore } = await import("@/lib/chatBooks");
const { resetCardLocatorAvailability, noteCardSchema, parseLocators } = await import("@/lib/cardLocators");
const { askedToSave } = await import("@/lib/saveIntent");
const { viewToolEvents, pageText } = await import("@/lib/toolEventView");
const { SavedNoteCard, shortBookTitle } = await import("@/components/SavedNoteCard");
const { NotePageLink } = await import("@/components/NotePageLink");
const { findQuotePage, printedNumber, usefulLabels, folioValue } = await import("@/lib/bookPages");
const { cleanNoteTitle, cleanNoteBody, looksTechnical } = await import("@/lib/noteHygiene");

const INTRO =
  "Even if these intake thresholds were well known we still would be clueless. " +
  "Table 3.1 is a list of typical servings of high-oxalate foods contributing to the high levels of oxalate consumption you may be inadvertently consuming daily. " +
  "Table 3.1: Worst Offenders. Spinach, raw 1½ cups 450.";
const BOOK = {
  id: "8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a",
  title: "Toxic Superfoods (Sally K. Norton)",
  fileName: "Toxic Superfoods.pdf",
  pageCount: 534,
  addedAt: 1,
  chapters: [{ id: "ch-intro", name: "Introduction", startPage: 8, endPage: 192, textContent: INTRO }],
} as unknown as BookDocument;

const deps = (over: Record<string, unknown> = {}): any => ({
  books: [BOOK],
  activeBookId: BOOK.id,
  setActiveBookId: () => {},
  addChapter: async () => {},
  updateChapter: () => {},
  removeChapter: () => {},
  permissionsSnapshot: {},
  loadBookFile: async () => "blob:book",
  ...over,
});

const scope = (extra: (c: RouteCall) => any = () => null) => (c: RouteCall) => {
  if (c.table === "user_settings") return { data: { active_wiki_id: "wiki-life", access_all_neurons: false, active_wiki_ids: [] } };
  if (c.table === "subscribers") return { data: { subscribed: false } };
  if (c.table === "wikis") return { data: { name: "Life Extension" } };
  return extra(c) || { data: null };
};

const SAVE_ARGS = {
  title: "Document Pointer: High-Oxalate Superfoods Catalog (Toxic Superfoods)",
  content:
    "- **Book Title:** Toxic Superfoods\n- **Book ID:** 8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a\n- **Anchored Locator:** Chapter 3's index.\n\nSpinach and almonds are among the worst offenders.",
  locators: [{ chapter_id: "ch-intro", quote: "Table 3.1 is a list of typical servings of high-oxalate foods" }],
};

beforeEach(() => {
  db.log = [];
  db.route = scope();
  verify.mockClear();
  resetCardLocatorAvailability();
  noteCardSchema("present");
  bookContextStore.init(null);
  bookContextStore.clear();
  bookContextStore.set({ shelfId: null, bookIds: [BOOK.id], excludedIds: [] });
});

// ── 1. A question only gets an answer ─────────────────────────────────────
describe("no save on a plain question", () => {
  it("reads the recording's messages right", () => {
    expect(askedToSave("Which Other Superfoods does this book list as high in oxalate? Provide Page Numbers Clearly and in a Table.")).toBe(false);
    expect(askedToSave('save that list to my notebook "Life Extension"')).toBe(true);
    expect(askedToSave("Open that Note")).toBe(false);
  });
  it("hears the usual ways of asking, and a yes to Chat's offer", () => {
    for (const t of ["remember this", "add it to my notes", "put these in my notebook", "note that down", "make a note of the dose", "keep this for later? save it"]) {
      expect(askedToSave(t)).toBe(true);
    }
    expect(askedToSave("yes please", "Here's the list. Want me to save this to your notebook?")).toBe(true);
    expect(askedToSave("yes", "Spinach is the worst offender.")).toBe(false);
    expect(askedToSave("don't save this, just tell me")).toBe(false);
  });
  it("refuses quietly: nothing written, and the refusal is hidden from the person", async () => {
    const { result, event } = await run("create_memory_entry", SAVE_ARGS, deps({ saveRequested: false }));
    expect(event.ok).toBe(false);
    expect(event.hidden).toBe(true);
    expect(result.error).toContain("Not saved");
    expect(db.log.filter((c) => c.op === "rpc" || c.op === "update")).toHaveLength(0);
    const view = viewToolEvents([event]);
    expect(view.failures).toEqual([]);
    expect(view.saved).toEqual([]);
  });
});

// ── 2. One confirmation card, and the page agrees everywhere ──────────────
describe("a save makes one card, with the page the book really has", () => {
  async function save() {
    const updates: any[] = [];
    let upsert: any = null;
    db.route = scope((c) => {
      if (c.op === "rpc" && c.fn === "memory_entry_upsert") { upsert = c.payload; return { data: "note-1" }; }
      if (c.table === "knowledge_entries" && c.op === "update") { updates.push(c.payload); return { data: null }; }
      return null;
    });
    const out = await run("create_memory_entry", SAVE_ARGS, deps({ saveRequested: true }));
    return { ...out, updates, upsert };
  }

  it("stores a plain title and a body without ids or field names", async () => {
    const { upsert } = await save();
    expect(upsert._title).toBe("High-Oxalate Superfoods Catalog (Toxic Superfoods)");
    expect(upsert._content).not.toMatch(/8d4e18a1|Book ID|Anchored Locator/);
    expect(upsert._content).toContain("Spinach and almonds");
    expect(looksTechnical(upsert._content)).toBe(false);
  });

  it("checks the page in the book, and the tool result, card and note link all say p. 23", async () => {
    const { result, event, updates } = await save();
    // The book was asked (estimate 27 from the chapter's 8–192 range).
    expect(verify).toHaveBeenCalledTimes(1);
    expect(verify.mock.calls[0][3]).toBeGreaterThan(8);
    const loc = parseLocators(updates.find((u) => u.locators).locators)[0];
    expect(loc.page).toBe(23);
    expect(loc.page_checked).toBe(true);
    // What Chat is told to say:
    expect(result.pages).toEqual(["p. 23"]);
    // The card:
    expect(event.saved).toMatchObject({ entryId: "note-1", kind: "saved", notebookName: "Life Extension", page: 23, bookId: BOOK.id });
    render(<SavedNoteCard notes={[event.saved]} onOpenNote={() => {}} />);
    expect(screen.getByTestId("saved-note-page").textContent).toBe("p. 23");
    // The note's link:
    render(<NotePageLink loc={loc} book={BOOK} onOpen={() => {}} />);
    expect(screen.getByTestId("note-page-link").textContent).toContain("Open page 23");
  });

  it("names a printed page the same way on all three", async () => {
    verify.mockResolvedValueOnce({ page: 23, label: "32" });
    const { result, event, updates } = await save();
    const loc = parseLocators(updates.find((u) => u.locators).locators)[0];
    expect(loc).toMatchObject({ page: 23, page_label: "32" });
    expect(result.pages).toEqual(["p. 32"]);
    expect(pageText(event.saved.pageLabel, event.saved.page)).toBe("p. 32");
    render(<NotePageLink loc={loc} book={BOOK} onOpen={() => {}} />);
    expect(screen.getByTestId("note-page-link").textContent).toContain("Open page 32");
  });

  it("keeps the estimate when the book can't be checked", async () => {
    verify.mockResolvedValueOnce(null);
    const { updates } = await save();
    const loc = parseLocators(updates.find((u) => u.locators).locators)[0];
    expect(loc.page_checked).toBeUndefined();
    expect(loc.page).toBeGreaterThanOrEqual(8);
  });
});

describe("SavedNoteCard", () => {
  const note = {
    entryId: "note-1", kind: "saved" as const, title: "High-oxalate foods in Toxic Superfoods",
    notebookId: "wiki-life", notebookName: "Life Extension", bookId: BOOK.id,
    bookTitle: "Toxic Superfoods (Sally K. Norton)", page: 23, pageLabel: null, quote: "Table 3.1",
  };
  it("shows title, notebook, book and page, and opens the note on tap", () => {
    const open = vi.fn();
    render(<SavedNoteCard notes={[note]} onOpenNote={open} />);
    const card = screen.getByTestId("saved-note-card");
    expect(card.textContent).toContain("Saved to Life Extension");
    expect(card.textContent).toContain("High-oxalate foods in Toxic Superfoods");
    expect(card.textContent).toContain("Toxic Superfoods");
    expect(card.textContent).not.toContain("Sally K. Norton");
    expect(card.textContent).toContain("p. 23");
    fireEvent.click(card);
    expect(open).toHaveBeenCalledWith("note-1");
  });
  it("sums up a batch and opens the notebook", () => {
    const openBook = vi.fn();
    const many = [1, 2, 3, 4, 5].map((n) => ({ ...note, entryId: `n${n}`, title: `Food ${n}` }));
    render(<SavedNoteCard notes={many} onOpenNote={() => {}} onOpenNotebook={openBook} />);
    const card = screen.getByTestId("saved-note-card");
    expect(card.textContent).toContain("Saved 5 notes to Life Extension");
    expect(card.textContent).toContain("and 2 more");
    fireEvent.click(card);
    expect(openBook).toHaveBeenCalledWith("wiki-life");
  });
  it("short titles drop the filing author", () => {
    expect(shortBookTitle("Toxic Superfoods (Sally K. Norton)")).toBe("Toxic Superfoods");
    expect(shortBookTitle("(1984)")).toBe("(1984)");
  });
});

// ── 3. Errors: only a final failure, in plain words ───────────────────────
describe("tool events the person sees", () => {
  const fail = (name: string, summary: string) => ({ name, summary, ok: false });
  const ok = (name: string, summary = "done") => ({ name, summary, ok: true });
  it("a failed try that a retry fixed shows nothing (it's under Details, marked)", () => {
    const v = viewToolEvents([
      fail("create_memory_entry", 'create_memory_entry failed: new row for relation "knowledge_entries" violates check constraint'),
      ok("create_memory_entry"),
    ]);
    expect(v.failures).toEqual([]);
    expect(v.details[0].recovered).toBe(true);
  });
  it("a final failure is one plain sentence, never the raw error", () => {
    const v = viewToolEvents([fail("create_memory_entry", 'create_memory_entry failed: new row for relation "knowledge_entries" violates check constraint')]);
    expect(v.failures).toEqual(["Couldn't save the note. Nothing was changed — try again in a moment."]);
    const plain = viewToolEvents([fail("create_memory_entry", "Note too long — nothing saved")]);
    expect(plain.failures[0]).toBe("Couldn't save the note: note too long.");
  });
  it("lookups and linking fail quietly", () => {
    const v = viewToolEvents([fail("link_memory_entries", "link_memory_entries failed: entry not owned by current user"), fail("search_book_text", "x")]);
    expect(v.failures).toEqual([]);
    expect(v.details).toHaveLength(2);
  });
});

// ── 4. Page lookup and naming ─────────────────────────────────────────────
describe("bookPages", () => {
  const pages: Record<number, string> = { 22: "yellowing in leafy greens", 23: "3 How Much Is Too Much? Table 3.1 is a list of typical servings of high-oxalate foods", 27: "lunch ideas" };
  const src = (labels: Record<number, string> = {}) => ({
    numPages: 534,
    text: async (n: number) => pages[n] || "",
    label: async (n: number) => labels[n] ?? null,
  });
  it("finds the words on page 23 from an estimate of 27", async () => {
    expect(await findQuotePage(src(), "Table 3.1 is a list of typical servings", 27, { range: [8, 192] })).toEqual({ page: 23, label: "23" });
  });
  it("uses the printed name when the page has one", async () => {
    expect(await findQuotePage(src({ 23: "32" }), "Table 3.1 is a list of typical servings", 27)).toEqual({ page: 23, label: "32" });
  });
  it("gives up honestly", async () => {
    expect(await findQuotePage(src(), "words that are nowhere", 27, { maxPages: 30 })).toBeNull();
  });
  it("reads a folio alone in the margin, not a chapter number beside its title", () => {
    const item = (str: string, y: number) => ({ str, transform: [10, 0, 0, 10, 300, y] });
    expect(printedNumber([item("Body text line", 400), item("32", 20)], 792)).toBe("32");
    expect(printedNumber([item("3", 760), item("How Much Is Too Much?", 760)], 792)).toBeNull();
    expect(printedNumber([item("Body", 400)], 792)).toBeNull();
  });
  it("ignores PDF labels that only repeat 1, 2, 3", () => {
    expect(usefulLabels(["1", "2", "3"])).toBeNull();
    expect(usefulLabels(["i", "ii", "1"])).toEqual(["i", "ii", "1"]);
    expect(folioValue("xii")).toBe(12);
    expect(folioValue("32")).toBe(32);
  });
});

// ── 5. Notes for people ───────────────────────────────────────────────────
describe("note hygiene", () => {
  it("plain titles", () => {
    expect(cleanNoteTitle("Document Pointer: High-Oxalate Superfoods Catalog (Toxic Superfoods)")).toBe("High-Oxalate Superfoods Catalog (Toxic Superfoods)");
    expect(cleanNoteTitle("Pointer: High-Oxalate Superfoods in Toxic Superfoods")).toBe("High-Oxalate Superfoods in Toxic Superfoods");
    expect(cleanNoteTitle("Spinach: the worst offender")).toBe("Spinach: the worst offender");
  });
  it("bodies without ids or internal fields, keeping everything else", () => {
    const body = cleanNoteBody(
      "Saved Note Details\n- **Book Identification:** Toxic Superfoods by Sally K. Norton (Book identification number: 8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a)\n- **Book ID:** 8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a\n- **Anchored Locator:** Directly verified\n- **Concept:** oxalate\n\n```\nid 8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a\n```",
    );
    expect(body).toContain("**Book:** Toxic Superfoods by Sally K. Norton");
    expect(body).not.toMatch(/Book ID|Anchored Locator|identification number/);
    expect(body).toContain("**Concept:** oxalate");
    // Code is left exactly as written.
    expect(body).toContain("id 8d4e18a1-2c6e-4692-9bf2-c4a5319cd45a");
  });
});
