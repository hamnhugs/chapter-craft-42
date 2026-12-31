import { beforeEach, describe, expect, it, vi } from "vitest";

const engine = vi.hoisted(() => ({ ready: true, calls: [] as unknown[][], lists: [] as unknown[][] }));
vi.mock("@/lib/wormholes/engine", () => ({
  librarySearchReady: () => engine.ready,
  searchByMeaning: async (...a: unknown[]) => { engine.calls.push(a); return engine.lists; },
}));
import { CHAT_TOOL_DEFINITIONS, executeChatTool } from "@/lib/chatTools";
import { computeToolGates, LIBRARY_SEARCH_TOOL_NAME, type ToolGateInput } from "@/lib/toolAvailability";

const hit = (bookId: string, start: number, text = "Men are not influenced by things.") => ({ bookId, chapterId: `${bookId}-1`, start, page: 12, text, score: 0.4, before: "", after: "" });
const book = (id: string, title: string) => ({ id, title, chapters: [{ id: `${id}-1`, name: "Part 1" }] });
const run = (args: unknown) => executeChatTool(LIBRARY_SEARCH_TOOL_NAME, JSON.stringify(args), { books: [book("a", "A"), book("b", "B")] } as never) as Promise<any>;

beforeEach(() => { engine.ready = true; engine.calls = []; engine.lists = []; });

describe("search_by_meaning", () => {
  it("returns excerpts with book, chapter and page, taking the ideas in turn", async () => {
    engine.lists = [[hit("a", 1), hit("a", 2)], [hit("b", 1), hit("a", 1)]];
    const { result, event } = await run({ ideas: ["Views upset us.", "Things upset us."] });
    expect(result.matches.map((m: any) => [m.idea, m.book_title, m.approx_page])).toEqual([[1, "A", 12], [2, "B", 12], [1, "A", 12]]);
    expect(result.matches[0].excerpt).toContain("Men are not influenced by things.");
    expect(event.ok).toBe(true);
  });
  it("leaves out books that are no longer in the library", async () => {
    engine.lists = [[hit("gone", 1)]];
    expect((await run({ ideas: ["Views upset us."] })).result.matches).toEqual([]);
  });
  it("passes on only books the user has", async () => {
    await run({ ideas: ["x y"], book_ids: ["b", "nope"], except_book_id: "a" });
    expect(engine.calls[0][1]).toMatchObject({ onlyBooks: ["b"], exceptBook: "a" });
  });
  it("says how to start when the library hasn't been read, and searches nothing", async () => {
    engine.ready = false;
    const { result, event } = await run({ ideas: ["x"] });
    expect(result.error).toContain("tapping the worm");
    expect(event.ok).toBe(false);
    expect(engine.calls).toEqual([]);
  });
  it("needs an idea", async () => {
    expect((await run({ ideas: [" "] })).event.ok).toBe(false);
  });
  it("is offered only once the library has been read here", () => {
    const base = { toolNames: CHAT_TOOL_DEFINITIONS.map((t: any) => t.function.name), leanMode: "full", permissions: {}, forgeOptIn: true, runOptIn: true, foundryReady: true, forgeProgramOptIn: true, runProgramOptIn: true, programReady: true, providerSupportsTools: true, imageTurnDisablesTools: false } as unknown as ToolGateInput;
    expect(computeToolGates(base).get(LIBRARY_SEARCH_TOOL_NAME)!.code).toBe("off_library_unread");
    expect(computeToolGates({ ...base, libraryRead: true }).get(LIBRARY_SEARCH_TOOL_NAME)!.code).toBe("available");
  });
});
