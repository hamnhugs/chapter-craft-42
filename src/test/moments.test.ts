import { describe, expect, it, vi } from "vitest";
import { asksAboutNotes, closestSentence, exchangeAt, exchangeToKeep, findPlace, momentBody, momentTitle, pointersIn, withExchange } from "@/lib/moments";
import { answerOf, listedNote } from "@/lib/allNotes";
import { booksByNotebook } from "@/lib/notebookCovers";
import type { BookDocument } from "@/types/library";

const TEXT = "Sleep is the single most effective thing we can do. Caffeine has a half life of five to seven hours in most adults. The rest is habit.";
const book = (id: string, title: string, fileName = "b.pdf") => ({ id, title, fileName, pageCount: 40, addedAt: 0, chapters: [{ id: `${id}-c1`, name: "One", startPage: 1, endPage: 20 }, { id: `${id}-c2`, name: "Two", startPage: 21, endPage: 40 }] }) as unknown as BookDocument;
const sleep = book("3fa85f64-0000-4000-8000-000000000001", "Why We Sleep");
const other = book("9fa85f64-0000-4000-8000-000000000002", "Atomic Habits");
const deps = (over: object = {}) => ({
  books: [other, sleep], bookIds: [sleep.id], loadText: async (id: string) => ({ ok: true, text: id === `${sleep.id}-c2` ? TEXT : "Something else entirely, about nothing much." }),
  loadBookFile: async () => "x", pageOf: vi.fn(async (_b, _l, _q, page: number) => ({ page, label: "xxiii" })) as never, wordsOn: vi.fn(async () => TEXT) as never, ...over,
});

describe("one exchange", () => {
  const msgs = [
    { role: "user", content: "How long does coffee last?" }, { role: "assistant", content: "", displayOnly: true },
    { role: "assistant", content: "About six hours." }, { role: "user", content: "Thanks" },
  ];
  it("pairs a reply with its question, from either side", () => {
    const both = { question: "How long does coffee last?", answer: "About six hours." };
    expect(exchangeAt(msgs, 2)).toEqual(both);
    expect(exchangeAt(msgs, 0)).toEqual(both);
    expect(exchangeAt(msgs, 3)).toEqual({ question: "Thanks", answer: "" });
    expect(exchangeAt(msgs, 1)).toBeNull();
  });
  it("is named after the question and says both", () => {
    const ex = { question: "how long does coffee last?", answer: "About **six** hours." };
    expect(momentTitle(ex)).toBe("How long does coffee last?");
    expect(momentTitle({ question: "", answer: "About six hours in most adults. More." })).toContain("About six hours");
    const body = momentBody(ex);
    expect(body).toContain("**You asked**");
    expect(body.endsWith("About **six** hours.")).toBe(true);
    expect(answerOf(body)).toBe("About **six** hours.");
  });
  it("\"save that\" keeps the exchange before it, once; a new topic does not", () => {
    const ex = exchangeToKeep("Save that", msgs.slice(0, 3));
    expect(ex?.question).toBe("How long does coffee last?");
    const body = withExchange("Caffeine lasts.", ex);
    expect(body).toContain("> [!quote]-");
    expect(body).toContain("> About six hours.");
    expect(withExchange(body, ex)).toBe(body);
    expect(exchangeToKeep("Make a note to buy milk on Friday", msgs.slice(0, 3))).toBeNull();
    expect(withExchange("x", null)).toBe("x");
  });
});

describe("the place in the book", () => {
  it("reads where a reply points, surest first", () => {
    expect(pointersIn('See [p. 23](page:23 "half life of five") and p. 30. It says “Sleep is the single most effective thing”.')).toEqual([
      { page: 23, bookRef: null, quote: "half life of five" },
      { page: null, bookRef: null, quote: "Sleep is the single most effective thing" },
      { page: 30, bookRef: null, quote: null },
    ]);
  });
  it("keeps the real words and the real page", async () => {
    const loc = await findPlace({ question: "q", answer: '[p. 23](page:3fa85f64:23 "half life of five to seven hours")' }, deps({ bookIds: [] }));
    expect(loc).toMatchObject({ chapter_id: `${sleep.id}-c2`, book_id: sleep.id, page: 23, page_label: "xxiii", page_checked: true });
    expect(loc!.quote).toBe("half life of five to seven hours");
  });
  it("a bare page: the sentence there closest to the talk", async () => {
    const loc = await findPlace({ question: "How long does caffeine last?", answer: "Hours, see page 23." }, deps());
    expect(loc!.quote).toContain("Caffeine has a half life");
    expect(closestSentence(TEXT, "caffeine hours")).toContain("Caffeine");
  });
  it("the page being read, only when nothing else says", async () => {
    const at = { question: "What about caffeine?", answer: "It lingers." };
    expect(await findPlace(at, deps())).toBeNull();
    expect((await findPlace(at, deps({ reading: { bookId: sleep.id, page: 22 } })))?.page).toBe(22);
    expect(await findPlace(at, deps({ reading: { bookId: other.id, page: 22 } }))).toBeNull();
  });
  it("words that are in no book are no place", async () => {
    expect(await findPlace({ question: "q", answer: "It says “a sentence nobody ever wrote in this book”." }, deps())).toBeNull();
    expect(await findPlace({ question: "q", answer: '[p. 2](page:2 "half life of five")' }, deps({ loadText: async () => { throw new Error("offline"); } }))).toBeNull();
  });
});

describe("asking the notes", () => {
  it.each(["What did I save about sleep?", "in my notes: what is caffeine", "Search my notes for Seneca", "what do my notes say about habits", "which quotes have I saved", "Check my notebook for that"])("yes: %s", (t) => expect(asksAboutNotes(t)).toBe(true));
  it.each(["What is caffeine?", "Save this to my notes", "How do musicians read notes?", "I did the dishes", ""])("no: %s", (t) => expect(asksAboutNotes(t)).toBe(false));
});

describe("browsing", () => {
  it("lists a moment by its answer, with its place", () => {
    const n = listedNote({ id: "1", title: "How long?", content: "> **You asked**\n>\n> How long?\n\nAbout six hours in most adults.", tags: ["moment"], wiki_id: "w", created_at: "2027-01-01",
      locators: [{ chapter_id: "c", char_start: 1, char_end: 9, quote: "half life", page: 23, book_id: "b" }] });
    expect(n).toMatchObject({ moment: true, says: "About six hours in most adults.", bookId: "b" });
    expect(n.place?.page).toBe(23);
  });
  it("covers: most notes first, found by book, chapter or source", () => {
    const got = booksByNotebook([
      { wiki_id: "w", book_id: other.id }, { wiki_id: "w", chapter_id: `${sleep.id}-c1` }, { wiki_id: "w", source_book_id: sleep.id },
      { wiki_id: "w", book_id: "gone" }, { wiki_id: null, book_id: sleep.id }, { wiki_id: "v" },
    ], [other, sleep]);
    expect(got.get("w")!.map((b) => b.title)).toEqual(["Why We Sleep", "Atomic Habits"]);
    expect(got.has("v")).toBe(false);
  });
});
