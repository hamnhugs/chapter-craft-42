import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as any[], missing: false, upserts: [] as any[] }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => {
    const q: any = { select: () => q, order: () => q, range: async () => (db.missing ? { data: null, error: { code: "42P01", message: "does not exist" } } : { data: db.rows, error: null }), upsert: async (r: any[]) => { db.upserts.push(...r); return { error: null }; } };
    return q;
  } },
}));
import { clear, coverageOf, dwell, mark, merge, neededMs, noMarks, readMarks } from "@/lib/coverage/marks";
import { join, parse, say, without } from "@/lib/coverage/ranges";
import { coverage, estimateBefore } from "@/lib/coverage/store";
import { servedBy, talkedPages } from "@/lib/coverage/talked";
import { coverageNote, pagesFor } from "@/lib/coverage/tell";

const ch = (id: string, startPage: number, endPage: number) => ({ id, name: `Chapter ${id}`, startPage, endPage, textContent: "" });
const chapters = [ch("1", 1, 20), ch("2", 21, 40), ch("3", 41, 100)];
const book = (id = "b") => ({ id, title: "Walden", pageCount: 100, chapters } as any);
beforeEach(() => { localStorage.clear(); Object.assign(db, { rows: [], missing: false, upserts: [] }); coverage.init(null); coverage.init(`u${Math.random()}`); });

describe("ranges", () => {
  it("join, cut and read back", () => {
    expect(join([[1, 5]], [[6, 8], [20, 20]])).toEqual([[1, 8], [20, 20]]);
    expect(without([[1, 10]], [[4, 5]])).toEqual([[1, 3], [6, 10]]);
    expect(say([[1, 42], [50, 50]])).toBe("1-42, 50");
    expect(say([[1, 1], [3, 3], [5, 9]], 2)).toBe("1, 3 and 5 more pages");
    expect(parse([[3, 1], "x", [2, 4], [-1, 5], [1.5, 2]])).toEqual([[2, 4]]);
  });
});

describe("a page is read when there was time to read it", () => {
  it("leafing past is not reading, and jumping ahead does not cover what was skipped", () => {
    let m = noMarks();
    for (let p = 1; p <= 50; p++) m = dwell(m, p, 3200, 300, 1);
    m = dwell(m, 200, 40_000, 300, 1);
    expect(m.read).toEqual([[200, 200]]);
  });
  it("time adds up over visits, and long pages need more", () => {
    expect(neededMs(300)).toBe(36_000);
    expect(neededMs(10)).toBe(5000);
    expect(neededMs(5000)).toBe(90_000);
    let m = dwell(noMarks(), 7, 20_000, 300, 1);
    expect(m.read).toEqual([]);
    m = dwell(m, 7, 20_000, 300, 2);
    expect(m.read).toEqual([[7, 7]]);
    expect(m.part).toEqual({});
  });
});

describe("what it adds up to", () => {
  it("counts read pages, keeps talked-about ones apart", () => {
    const m = mark(mark(mark(noMarks(), "read", [[1, 20]], 1), "heard", [[21, 25]], 1), "talked", [[24, 24], [50, 51]], 1);
    const c = coverageOf(100, chapters, m);
    expect(c.pct).toBe(25);
    expect(c.talked).toEqual([[50, 51]]);
    expect(c.chapters.map((x) => x.state)).toEqual(["read", "part", "talked"]);
    expect(c.next).toBe(26);
  });
  it("a blank page or two does not keep a book unfinished", () => {
    expect(coverageOf(100, chapters, mark(noMarks(), "read", [[1, 98]], 1)).pct).toBe(100);
    expect(coverageOf(100, chapters, mark(noMarks(), "read", [[1, 96]], 1)).pct).toBe(96);
  });
});

describe("two devices", () => {
  it("add up, and 'I have not read that' beats older evidence everywhere", () => {
    const phone = mark(noMarks(), "read", [[1, 30]], 10), laptop = mark(noMarks(), "heard", [[20, 50]], 10);
    expect(merge([phone, laptop]).heard).toEqual([[20, 50]]);
    const said = clear(laptop, [[25, 50]], 20);
    expect(coverageOf(100, [], merge([phone, said])).read).toEqual([[1, 24]]);
    // Read again afterwards, on the laptop that knows of the clear.
    expect(coverageOf(100, [], merge([phone, mark(said, "read", [[30, 31]], 30)])).read).toEqual([[1, 24], [30, 31]]);
  });
  it("survives storage and rubbish", () => {
    const m = clear(mark(noMarks(), "read", [[1, 30]], 10), [[2, 3]], 20);
    expect(readMarks(JSON.parse(JSON.stringify(m)))).toEqual(m);
    expect(readMarks({ read: "x", part: { a: 1 }, clears: [null] })).toEqual(noMarks());
  });
  it("uploads its own row, reads the others, and manages without the table", async () => {
    db.rows = [{ book_id: "b", device_id: "other", marks: { read: [[1, 10]] } }];
    coverage.setBooks(["b"]);
    coverage.seen("b", 11, 60_000, 250);
    await coverage.sync(true);
    expect(coverage.of(book()).read).toEqual([[1, 11]]);
    expect(db.upserts).toHaveLength(1);
    expect(db.upserts[0].marks.read).toEqual([[11, 11]]); // never another device's
    coverage.init("someone-else"); db.missing = true;
    coverage.seen("b", 4, 60_000, 250);
    await coverage.sync(true);
    expect(coverage.storage).toBe("device");
    expect(coverage.of(book()).read).toEqual([[4, 4]]);
  });
});

it("books from before: only as many pages as the time can account for", () => {
  expect(estimateBefore({ readMs: 10 * 60_000, listenMs: 0 }, 200)).toEqual([[191, 200]]);
  expect(estimateBefore({ readMs: 999 * 60_000, listenMs: 0 }, 50)).toEqual([[1, 50]]);
  expect(estimateBefore({ readMs: 0, listenMs: 0 }, 200)).toEqual([]);
});

it("what Chat is told, and what the reader says", () => {
  coverage.add("b", "told", pagesFor(book(), { chapters: ["Chapter 1"], pages: ["30-31"] }).pages);
  const note = coverageNote([book()], (s) => s);
  expect(note).toContain("read 22%, pages 1-20, 30-31");
  expect(note).toContain("- Chapter 3 (pages 41-100): not yet");
  coverage.forget("b", pagesFor(book(), { pages: ["1-5"] }).pages);
  expect(coverageNote([book()], (s) => s)).toContain("pages 6-20, 30-31");
  expect(pagesFor(book(), { chapters: ["Chapter 9"], pages: ["abc", "500"] })).toEqual({ pages: [], missing: ["Chapter 9", "page abc", "page 500"] });
});

// Walden (public domain), one passage to a page.
const PAGES = [
  "I went to the woods because I wished to live deliberately, to front only the essential facts of life, and see if I could not learn what it had to teach, and not, when I came to die, discover that I had not lived. I did not wish to live what was not life, living is so dear; nor did I wish to practise resignation, unless it was quite necessary.",
  "Meanwhile my beans, the length of whose rows, added together, was seven miles already planted, were impatient to be hoed, for the earliest had grown considerably before the latest were in the ground; indeed they were not easily to be put off. What was the meaning of this so steady and self-respecting, this small Herculean labor, I knew not. I came to love my rows, my beans, though so many more than I wanted.",
  "I had three chairs in my house; one for solitude, two for friendship, three for society. When visitors came in larger and unexpected numbers there was but the third chair for them all, but they generally economized the room by standing up. It is surprising how many great men and women a small house will contain.",
  "One day when I went out to my wood-pile, or rather my pile of stumps, I observed two large ants, the one red, the other much larger, nearly half an inch long, and black, fiercely contending with one another. Having once got hold they never let go, but struggled and wrestled and rolled on the chips incessantly.",
  "The mass of men lead quiet desperation. What is called resignation is confirmed desperation. From the desperate city you go into the desperate country, and have to console yourself with the bravery of minks and muskrats. A stereotyped but unconscious despair is concealed even under what are called the games and amusements of mankind.",
  "Every morning was a cheerful invitation to make my life of equal simplicity, and I may say innocence, with Nature herself. I got up early and bathed in the pond; that was a religious exercise, and one of the best things which I did. The morning, which is the most memorable season of the day, is the awakening hour.",
];
const served = PAGES.map((text, i) => ({ bookId: "w", from: i + 10, to: i + 10, text }));
const pagesOf = (reply: string) => talkedPages(reply, served).map((t) => t.page).sort((a, b) => a - b);

describe("which pages a reply was about", () => {
  it.each([
    ["He planted so many beans that the rows added up to seven miles, and though he never knew the meaning of the labor, he came to love hoeing them.", [11]],
    ["He kept three chairs: one for solitude, two for friendship and three for society, and when more visitors came they just stood.", [12]],
    ["Thoreau went to the woods to live deliberately and face only the essential facts of life, so that he would not die having never lived.", [10]],
    ["He watched a red ant and a much larger black one wrestling by the wood-pile, and they never let go of each other.", [13]],
    ["Each morning he bathed in the pond, which he calls a religious exercise. He says most men live in quiet desperation, and that resignation is only confirmed desperation.", [14, 15]],
  ])("%s", (reply, pages) => expect(pagesOf(reply)).toEqual(pages));
  it.each([
    "I can't find anything about that in the chapter. Would you like me to search the whole book instead?",
    "Chapter five starts on page 11 and is about twelve pages long.",
    "Thoreau was a friend of Emerson and studied at Harvard before he became a surveyor in Concord.",
    "That's a lovely question about life. Shall we go through it together in the morning?",
  ])("nothing is credited: %s", (reply) => expect(pagesOf(reply)).toEqual([]));
  it("how far into the reply it came, for replies cut short", () => {
    const t = talkedPages("He bathed in the pond every morning as a religious exercise. Then he tells how a red ant and a larger black one struggled and wrestled on the chips.", served);
    expect(t.map((x) => x.page)).toEqual([15, 13]);
    expect(t[0].at).toBeLessThan(0.5);
    expect(t[1].at).toBeGreaterThan(0.9);
  });
  it("takes its text from what the tools returned", () => {
    expect(servedBy("get_chapter_text", { book_id: "w", start_page: 1, end_page: 20, text: "abc", offset: 50, total_chars: 100 }, () => null)).toEqual([{ bookId: "w", from: 1, to: 20, text: "abc", offset: 50, total: 100 }]);
    expect(servedBy("search_book_text", { matches: [{ chapter_id: "c", approx_page: 9, excerpt: "x" }] }, () => ({ bookId: "w", from: 1, to: 20 }))).toEqual([{ bookId: "w", from: 9, to: 9, text: "x" }]);
    expect(servedBy("web_search", { text: "abc" }, () => null)).toEqual([]);
  });
});
