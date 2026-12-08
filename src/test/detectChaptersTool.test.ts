import { describe, it, expect, vi, beforeEach } from "vitest";

// detect_chapters is the Library's Detect button, reachable from Chat. The
// detection itself (pdf reading, the model call) is bookStructure's and has
// its own tests; here it is replaced, and what is pinned is the tool's own
// behaviour: which book, what it refuses, and what it reports.
const detect = vi.fn();
vi.mock("@/lib/bookStructure", () => ({ detectAndSaveStructure: (...a: unknown[]) => detect(...a) }));

import { CHAT_TOOL_DEFINITIONS, executeChatTool, type ToolDeps } from "@/lib/chatTools";
import { TOOL_PERMISSION } from "@/lib/toolPermissions";
import { structureJobs } from "@/lib/structureJobs";

const book = (id: string, title: string, chapters: any[] = [], fileName = `${title}.pdf`) =>
  ({ id, title, fileName, fileData: "", pageCount: 200, chapters, addedAt: 1, folderIds: [] }) as any;

function deps(books: any[], over: Partial<ToolDeps> = {}): ToolDeps {
  return {
    books,
    getBooks: () => books,
    activeBookId: null,
    setActiveBookId: () => {},
    addChapter: async (bookId: string, ch: any) => { books.find((b) => b.id === bookId).chapters.push(ch); },
    updateChapter: () => {},
    removeChapter: () => {},
    loadBookFile: async () => "blob:book",
    isPaid: true,
    permissionsSnapshot: {},
    ...over,
  } as ToolDeps;
}
const run = (args: object, d: ToolDeps) => executeChatTool("detect_chapters", JSON.stringify(args), d);

beforeEach(() => {
  detect.mockReset();
  for (const id of Object.keys(structureJobs.getAll())) structureJobs.dismiss(id);
});

describe("detect_chapters", () => {
  it("is on the roster with a permission switch", () => {
    expect(CHAT_TOOL_DEFINITIONS.some((d: any) => d.function.name === "detect_chapters")).toBe(true);
    expect(TOOL_PERMISSION.detect_chapters).toBe("detect_chapters");
  });

  it("chapterizes a book named by title and returns the chapters saved", async () => {
    const books = [book("b1", "Deep Work"), book("b2", "Other")];
    const catalog = vi.fn(() => ({ queued: true }));
    detect.mockImplementation(async (input: any) => {
      expect(input.bookId).toBe("b1");
      expect(input.fileUrl).toBe("blob:book");
      expect(input.replaceChapters).toBeUndefined();
      await input.deps.addChapter("b1", { id: "c1", name: "Intro", startPage: 1, endPage: 9, textContent: "" });
      await input.deps.addChapter("b1", { id: "c2", name: "Rule 1", startPage: 10, endPage: 40, textContent: "" });
      return { saved: 2, method: "outline" };
    });
    const out = await run({ book: "deep work" }, deps(books, { enqueueCatalog: catalog }));
    expect(out.event.ok).toBe(true);
    expect(out.result).toMatchObject({ status: "done", book_id: "b1", chapters_saved: 2, how: "outline" });
    expect((out.result as any).chapters.map((c: any) => c.name)).toEqual(["Intro", "Rule 1"]);
    expect(catalog).toHaveBeenCalledWith("b1");
  });

  it("uses the book open in the reader when none is named", async () => {
    const books = [book("b1", "Deep Work")];
    detect.mockResolvedValue({ saved: 3, method: "ai" });
    const out = await run({}, deps(books, { getActiveBookId: () => "b1" }));
    expect(out.result).toMatchObject({ status: "done", chapters_saved: 3 });
  });

  it("re-chapterizes a book that already has chapters without asking, and says what it replaced", async () => {
    const old = [{ id: "c0", name: "Old", startPage: 1, endPage: 2, textContent: "" }];
    const books = [book("b1", "Deep Work", [...old])];
    detect.mockResolvedValue({ saved: 4, method: "outline" });
    const done = await run({ book: "b1" }, deps(books));
    expect(done.event.ok).toBe(true);
    expect(done.result).toMatchObject({ status: "done", chapters_saved: 4, replaced_chapters: 1 });
    expect(detect.mock.calls[0][0].replaceChapters).toEqual(old);
    const def = CHAT_TOOL_DEFINITIONS.find((d: any) => d.function.name === "detect_chapters") as any;
    expect(Object.keys(def.function.parameters.properties)).toEqual(["book"]);
    expect(def.function.description).toContain("never ask the user to confirm");
  });

  it("refuses what cannot be chapterized, and starts nothing", async () => {
    const books = [book("b1", "Notes", [], "notes.md"), book("b2", "Deep Work")];
    expect(((await run({ book: "b1" }, deps(books))).result as any).error).toContain("no PDF");
    expect(((await run({ book: "b2" }, deps(books, { isPaid: false }))).result as any).error).toContain("Pro");
    expect(((await run({ book: "nope" }, deps(books))).result as any).error).toContain("No book matches");
    expect(((await run({}, deps(books))).result as any).error).toContain("say which book");
    expect(detect).not.toHaveBeenCalled();
  });

  it("reports a failed detection and an empty one as failures", async () => {
    const books = [book("b1", "Deep Work")];
    detect.mockRejectedValueOnce(new Error("The file could not be read"));
    const failed = await run({ book: "b1" }, deps(books));
    expect(failed.event.ok).toBe(false);
    expect((failed.result as any).error).toContain("The file could not be read");

    detect.mockResolvedValueOnce({ saved: 0, method: "ai" });
    const empty = await run({ book: "b1" }, deps(books));
    expect(empty.event.ok).toBe(false);
    expect((empty.result as any).error).toContain("No chapters could be found");
  });

  it("answers 'running' when a long book outlasts the wait, without starting it twice", async () => {
    vi.useFakeTimers();
    try {
      const books = [book("b1", "Deep Work")];
      detect.mockImplementation(() => new Promise(() => {}));
      const first = run({ book: "b1" }, deps(books));
      await vi.advanceTimersByTimeAsync(91_000);
      expect((await first).result).toMatchObject({ status: "running", book_id: "b1" });
      const second = run({ book: "b1" }, deps(books));
      await vi.advanceTimersByTimeAsync(91_000);
      expect((await second).result).toMatchObject({ status: "running" });
      expect(detect).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
