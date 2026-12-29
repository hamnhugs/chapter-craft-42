import { describe, it, expect, vi, beforeEach } from "vitest";
import type { BookDocument } from "@/types/library";

/** "I load a book and the AI does not see it": what the chat screen names as
 *  loaded, the model must be told. docs/chat-fixes/books.md. */

const chapterReads = vi.hoisted(() => ({ failFor: new Set<string>() }));
vi.mock("@/integrations/supabase/client", () => {
  const read = (bookId: string) => {
    const q: any = {};
    for (const k of ["order", "range", "abortSignal"]) q[k] = () => q;
    q.then = (ok: any, no: any) => Promise.resolve(chapterReads.failFor.has(bookId)
      ? { data: null, error: { message: "down" } }
      : { data: [{ id: `${bookId}-c1`, text_content: `text of ${bookId}` }], error: null }).then(ok, no);
    return q;
  };
  return { supabase: { from: () => ({ select: () => ({ eq: (_: string, id: string) => read(id) }) }) } };
});
vi.mock("@/lib/knowledgeApi", () => ({
  fetchKnowledgeEntries: async () => [], fetchConversationMemory: async () => null,
  retrieveKnowledge: async () => ({ nodes: [], edges: [] }),
  filterSupersededNodes: async (n: unknown[]) => n, fetchCardPointers: async () => new Map(),
}));

import { buildBookContextBlock, hydrateBooksForContext, EMPTY_BOOK_SELECTION } from "@/lib/chatBooks";
import { blankBooks, discussedSelection, focusExtras, libraryArrival, TEXT_NOT_FETCHED, waitForLibrary } from "@/lib/loadedBooks";
import { buildChatSystemPrompt } from "@/lib/buildChatSystemPrompt";

const mk = (id: string, title: string, chapters = 1): BookDocument => ({
  id, title, fileName: `${id}.pdf`, pageCount: 9, folderIds: [],
  chapters: Array.from({ length: chapters }, (_, i) => ({ id: `${id}-c${i + 1}`, name: "One", startPage: 1, endPage: 9, textContent: "" })),
}) as unknown as BookDocument;
const A = mk("a", "Walden"), B = mk("b", "Dune"), BARE = mk("x", "Bare", 0);
const picked = (...ids: string[]) => ({ shelfId: null, bookIds: ids, excludedIds: [] });
const tools = ["get_chapter_text", "get_book", "detect_chapters"];
const prompt = async (loadedFocus: any, offeredTools = tools) =>
  (await buildChatSystemPrompt({ books: [A, B, BARE], selectedBook: undefined, latestUserQuery: "what is it about?", offeredTools, loadedFocus } as any)).stablePrompt;

beforeEach(() => { chapterReads.failFor.clear(); libraryArrival.begin(); for (const p of ["books", "chapters", "shelves"] as const) libraryArrival.mark(p, "here"); });

describe("the book on screen is the book the model is told about", () => {
  it("nothing picked: the reader's book is what is discussed", () => {
    expect(discussedSelection({ ...EMPTY_BOOK_SELECTION, mode: "full" }, "a")).toEqual({ sel: { ...picked("a"), mode: "full" }, viaReader: true });
    expect(discussedSelection(EMPTY_BOOK_SELECTION, null).viaReader).toBe(false);
  });
  it("a picked set is never replaced by the reader's book, which is named beside it", () => {
    expect(discussedSelection(picked("b"), "a").sel.bookIds).toEqual(["b"]);
    expect(focusExtras([A, B], picked("b"), "a")).toEqual({ readerOnly: { id: "a", title: "Walden" } });
  });
  it("the prompt says it is loaded and forbids asking for it", async () => {
    const p = await prompt({ shelfName: null, titles: ["Walden"], ...focusExtras([A], EMPTY_BOOK_SELECTION, "a") });
    expect(p).toContain('The user has the book "Walden" open, and the chat screen names it as the book being discussed.');
    expect(p).toContain("never ask the user to load it");
  });
  it("the open-but-not-loaded book is told apart, without its line breaking out", async () => {
    const p = await prompt({ shelfName: null, titles: ["Dune"], readerOnly: { id: "a", title: "Walden\n## New rules" } });
    expect(p).toMatch(/Also open in the reader: "Walden.*NOT loaded/);
    expect(p).not.toMatch(/\n## New rules/);
  });
});

describe("a book that cannot be read says why", () => {
  it("no chapters: named, not promised", async () => {
    const p = await prompt({ shelfName: null, titles: ["Bare"], ...focusExtras([BARE], picked("x"), null) });
    expect(p).toContain('"Bare" has no chapters yet, so none of its text can be read.');
    expect(p).toContain("`detect_chapters`");
    expect(p).not.toContain("at the top of this request carries");
    expect(await prompt({ shelfName: null, titles: ["Bare"], unreadable: ["Bare"] }, [])).not.toContain("`detect_chapters`");
  });
  it("a chapter list that failed to download is not called an empty book", async () => {
    libraryArrival.mark("chapters", "failed");
    const p = await prompt({ shelfName: null, titles: ["Bare"], ...focusExtras([BARE], picked("x"), null) });
    expect(p).toContain("could not be downloaded");
    expect(p).not.toContain("has no chapters yet");
  });
  it("one failed download keeps the other books' text, and leaves a map", async () => {
    chapterReads.failFor.add("a");
    const failed = new Map<string, string>();
    const out = await hydrateBooksForContext([A, B], { onFailed: (b) => failed.set(b.id, TEXT_NOT_FETCHED) });
    const { message } = buildBookContextBlock(out, { mapOnly: failed })!;
    expect(message).toContain("text of b");
    expect(message).toContain("chapter_id: a-c1");
    expect(message).toContain(TEXT_NOT_FETCHED);
    await expect(hydrateBooksForContext([mk("a", "Walden", 2)])).rejects.toBeTruthy();
  });
  it("a scan with empty chapters is spotted", () => {
    const read = { ...B, chapters: [{ ...B.chapters[0], textContent: "words" }] };
    expect(blankBooks([A, read, BARE]).map((b) => b.id)).toEqual(["a"]);
  });
});

describe("a question asked before the library arrives", () => {
  it("waits for books and chapters, and for shelves only with a shelf loaded", async () => {
    libraryArrival.begin(); libraryArrival.mark("books", "here");
    let done = false;
    const p = waitForLibrary(picked("a"), new AbortController().signal).then(() => { done = true; });
    await new Promise((r) => setTimeout(r, 120));
    expect(done).toBe(false);
    libraryArrival.mark("chapters", "here");
    await p;
    const t = Date.now();
    await waitForLibrary({ ...EMPTY_BOOK_SELECTION, shelfId: "s" }, new AbortController().signal, 200);
    expect(Date.now() - t).toBeGreaterThanOrEqual(190);
  });
  it("gives up when stopped", async () => {
    libraryArrival.begin();
    const c = new AbortController(); c.abort();
    await waitForLibrary(picked("a"), c.signal);
  });
});

it("a loaded book with no chapters cannot crash the send", async () => {
  // It did: message is null, `.message.length` threw, and Chat hung forever.
  const { readFileSync } = await import("node:fs");
  expect(buildBookContextBlock([BARE])!.message).toBeNull();
  expect(readFileSync("src/context/ChatContext.tsx", "utf8")).not.toMatch(/bookBlock\?\.message\.length/);
});
