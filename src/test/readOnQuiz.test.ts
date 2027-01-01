import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { parseReadOn, placeToContinue, readOn, lendRoom, registerReader } from "@/lib/readOn";
import { chapterQuiz, finishedChapter, questionsOn, setQuestionsOn } from "@/lib/chapterQuiz";
import { recallStore, schedule } from "@/lib/recallStore";
import { resolveUtilityModel } from "@/lib/chatHistory";
import { STARTER_MODEL_ID } from "@/lib/providers/registry";
import { parseVoiceNav } from "@/lib/voiceNav";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: () => ({ select: () => ({ eq: () => ({ limit: async () => ({ data: null, error: { code: "42P01" } }) }) }) }) } }));

const books = [{ id: "w", title: "Walden; or, Life in the Woods" }, { id: "h", title: "The Hobbit" }, { id: "d", title: "Deep Work: Rules for Focused Success" }];
const act = (o: object) => ({ opens: 1, readMs: 0, listenMs: 0, weekMs: 0, lastPage: 0, firstOpenedAt: null, lastOpenedAt: null, lastChatAt: null, openedBefore: false, ...o });

describe("continue my book", () => {
  it.each(["Continue my book", "continue my book please", "Hey Bookworm, keep reading my book", "keep reading", "continue reading", "Read to me", "read my book to me", "pick up where I left off", "pick up my book where I left off", "resume my book", "read on", "can you carry on reading", "play my audiobook", "continue the book from where we stopped", "start reading"])("%s", (t) => {
    expect(parseReadOn(t, books as any)).toEqual({ book: null });
  });
  it.each([["continue reading The Hobbit", "h"], ["read me the hobbit", "h"], ["Continue Deep Work", "d"], ["Back to Walden", "w"], ["go back to The Hobbit please", "h"], ["take me back to deep work", "d"], ["keep reading deep work please", "d"]])("%s names one", (t, id) => {
    expect(parseReadOn(t, books as any)).toEqual({ book: id });
  });
  it.each(["read", "continue", "read page 12", "read my notes", "continue the story you were telling", "read me the news", "what does my book say about bees", "keep going", "read my last message to me", "book", "read this chapter and tell me what it means", "resume", "read that again", "back to work", "go back to the chat", "go back to my notes", "back to the library"])("leaves %s alone", (t) => {
    expect(parseReadOn(t, books as any)).toBeNull();
  });
  it("does not take over moving around", () => {
    for (const t of ["go to the library", "next page", "repeat that", "open my book"]) { expect(parseVoiceNav(t, { reading: true })).not.toBeNull(); expect(parseReadOn(t, books as any)).toBeNull(); }
  });
  it("finds the last book and its page, on any device", () => {
    const lib = [{ id: "a", title: "A", pageCount: 50 }, { id: "b", title: "B", pageCount: 90 }] as any[];
    const log = new Map([["a", act({ lastOpenedAt: 5, lastPage: 7 })], ["b", act({ lastOpenedAt: 9, lastPage: 40 })]]) as any;
    expect(placeToContinue(lib, log, { savedPage: () => 0 })).toMatchObject({ bookId: "b", page: 40 });
    expect(placeToContinue(lib, log, { savedPage: (id) => (id === "b" ? 41 : 0) })).toMatchObject({ page: 41 });
    expect(placeToContinue(lib, log, { bookId: "a", savedPage: () => 400 })).toMatchObject({ bookId: "a", page: 50 });
    expect(placeToContinue(lib, new Map(), { savedPage: () => 0 })).toBeNull();
    expect(placeToContinue([lib[0]], new Map(), { savedPage: () => 0 })).toMatchObject({ bookId: "a", page: 1 });
  });
});

describe("when a chapter is over", () => {
  const ch = [{ id: "0", name: "Contents", startPage: 1, endPage: 1 }, { id: "1", name: "One", startPage: 2, endPage: 5 }, { id: "2", name: "Two", startPage: 5, endPage: 9 }] as any[];
  it("only at its last page, and only if half was heard", () => {
    expect(finishedChapter(ch, 1, new Set([1]))).toBeNull();
    expect(finishedChapter(ch, 4, new Set([2, 3, 4]))?.id).toBe("1");
    expect(finishedChapter(ch, 3, new Set([2, 3]))).toBeNull();
    expect(finishedChapter(ch, 9, new Set([9]))).toBeNull();
    expect(finishedChapter(ch, 9, new Set([7, 8, 9]))?.id).toBe("2");
  });
});

describe("the questions", () => {
  const chapters = [{ id: "c1", name: "The Lion", startPage: 1, endPage: 2, textContent: "" }, { id: "c2", name: "The Crow", startPage: 3, endPage: 4, textContent: "" }] as any[];
  const end = { bookId: "b", bookTitle: "Tales", chapters, page: 2, hasNext: true, heard: new Set([1, 2]) };
  let spoken: string[], handsFree: boolean, asked: string[], opened: number[], verdict: () => string;
  beforeEach(() => {
    vi.useFakeTimers(); localStorage.clear(); recallStore.init(null); recallStore.init("u" + Math.random());
    spoken = []; asked = []; opened = []; handsFree = true;
    verdict = () => '{"right":true,"say":"Yes, he was in a good mood."}';
    chapterQuiz.reset();
    lendRoom({ speak: (t, done) => { spoken.push(t); setTimeout(done, 1000); }, stop: () => {}, quiet: () => true, handsFree: () => handsFree });
    chapterQuiz.setBrain({
      ask: async (system, user) => { asked.push(user); return system.startsWith("You write") ? 'Sure: {"questions":[{"q":"Why did he let her go?","a":"He was in a good mood.","quote":"he was in a good mood"},{"q":"What did she do later?","a":"She cut the net."}]}' : verdict(); },
      chapterText: async () => "A lion lay asleep. ".repeat(100),
      open: (_b, p) => { opened.push(p); },
    });
  });
  afterEach(() => { chapterQuiz.reset(); lendRoom(null); readOn.cancel(); vi.useRealTimers(); });

  it("are offered out loud, answered out loud, and the book reads on", async () => {
    expect(chapterQuiz.chapterEnded(end)).toBe(true);
    expect(spoken[0]).toContain("Want two quick questions?");
    await vi.advanceTimersByTimeAsync(1100);
    expect(chapterQuiz.isShort("yes please")).toBe(true);
    expect(await chapterQuiz.hear("Yes, please!")).toBe("First question. Why did he let her go?");
    expect(chapterQuiz.wants("he was feeling good I think")).toBe(true);
    expect(await chapterQuiz.hear("he was feeling good I think")).toBe("Yes, he was in a good mood. Last question. What did she do later?");
    expect(await chapterQuiz.hear("what was the question")).toBe("What did she do later?");
    expect(await chapterQuiz.hear("I don't know")).toBe("She cut the net. I will ask you again tomorrow. That is 1 out of 2. Reading on.");
    expect(chapterQuiz.get()).toBeNull();
    expect(opened).toEqual([3]);
    expect(readOn.wanted()).toMatchObject({ bookId: "b", page: 3 });
    // Tomorrow, not today.
    expect(recallStore.due("b")).toHaveLength(0);
    expect(recallStore.due("b", new Date(Date.now() + 864e5)).map((q) => q.question)).toEqual(["What did she do later?"]);
    // Once per chapter.
    expect(chapterQuiz.chapterEnded(end)).toBe(false);
  });

  it("no, or nothing at all, reads on; a late yes still counts", async () => {
    chapterQuiz.chapterEnded(end);
    expect(await chapterQuiz.hear("no thanks, keep reading")).toBe("Reading on.");
    expect(readOn.wanted()?.page).toBe(3);
    chapterQuiz.chapterEnded({ ...end, page: 4, heard: new Set([3, 4]) });
    readOn.cancel();
    await vi.advanceTimersByTimeAsync(14_000);
    expect(chapterQuiz.get()).toBeNull();
    expect(readOn.wanted()?.page).toBe(5);
    expect(await chapterQuiz.hear("yes")).toContain("First question.");
    expect(readOn.wanted()).toBeNull();
  });

  it("something else goes to Chat, and the offer steps aside", async () => {
    chapterQuiz.chapterEnded(end);
    expect(await chapterQuiz.hear("who wrote this book")).toBeNull();
    expect(chapterQuiz.get()).toBeNull();
    expect(await chapterQuiz.hear("yes")).toBeNull();
  });

  it("stop asking means stop asking", async () => {
    chapterQuiz.chapterEnded(end);
    expect(await chapterQuiz.hear("stop asking me questions")).toContain("will not ask");
    expect(questionsOn()).toBe(false);
    expect(chapterQuiz.chapterEnded({ ...end, page: 4, heard: new Set([3, 4]) })).toBe(false);
    setQuestionsOn(true);
  });

  it("without a judge, they are the judge", async () => {
    verdict = () => "sorry, no";
    chapterQuiz.chapterEnded(end);
    await chapterQuiz.hear("sure");
    expect(await chapterQuiz.hear("because of cheese")).toContain("Did you have that?");
    expect(await chapterQuiz.hear("no")).toContain("Last question.");
    expect(recallStore.due("b", new Date(Date.now() + 864e5))).toHaveLength(1);
  });

  it("no model answer: says so and reads on", async () => {
    chapterQuiz.setBrain({ ask: async () => { throw new Error("402"); }, chapterText: async () => "x".repeat(5000), open: (_b, p) => { opened.push(p); } });
    chapterQuiz.chapterEnded(end);
    expect(await chapterQuiz.hear("yes")).toBe("I could not make questions just now. Reading on.");
  });

  it("by touch the book reads on under the card, and pauses for a yes", async () => {
    handsFree = false;
    let on = true; const did: string[] = [];
    const off = registerReader({ pause: () => { on = false; did.push("pause"); }, resume: () => { on = true; did.push("resume"); }, playing: () => on });
    expect(chapterQuiz.chapterEnded(end)).toBe(false);
    expect(chapterQuiz.get()?.phase).toBe("offer");
    await chapterQuiz.start();
    expect(did).toEqual(["pause"]);
    await chapterQuiz.answer("he was happy");
    expect(chapterQuiz.get()?.phase).toBe("told");
    chapterQuiz.next(); chapterQuiz.close();
    expect(did).toEqual(["pause", "resume"]);
    expect(readOn.wanted()).toBeNull();
    off();
  });

  it("what was missed comes back before reading on, then further apart, then stops", async () => {
    const q = { id: "q", book_id: "b", chapter: "The Lion", page: 1, question: "Why?", answer: "Mood.", quote: null, due_on: "2020-01-01", streak: 0, updated_at: "2020-01-01T00:00:00Z" };
    recallStore.save(q);
    expect(chapterQuiz.offerDue({ bookId: "b", bookTitle: "Tales", page: 3, next: 3 })).toContain("You missed a question");
    expect(await chapterQuiz.hear("yes")).toBe("One from last time. Why?");
    expect(await chapterQuiz.hear("he was in a good mood")).toContain("Reading on.");
    expect(recallStore.due("b")).toHaveLength(0);
    const day = (s: string | null, from: Date) => Math.round((Date.parse(`${s}T12:00:00`) - from.getTime()) / 864e5);
    const now = new Date(2027, 0, 1, 12);
    const one = schedule(q, true, now), two = schedule(one, true, now), three = schedule(two, true, now);
    expect([day(one.due_on, now), day(two.due_on, now), three.due_on]).toEqual([3, 10, null]);
    expect(day(schedule(two, false, now).due_on, now)).toBe(1);
  });
});

it("free questions do their background work on the free relay too", () => {
  expect(resolveUtilityModel("", STARTER_MODEL_ID)).toBe(STARTER_MODEL_ID);
});

describe("which library", () => {
  beforeEach(() => localStorage.clear());
  it("is simple for someone new, and stays put while shelves load", async () => {
    const { simpleLibrary, setSimpleLibrary } = await import("@/lib/simpleLibrary");
    expect(simpleLibrary({ books: 2, shelves: 0, loading: true })).toBe(false);
    expect(simpleLibrary({ books: 2, shelves: 0, loading: false })).toBe(true);
    expect(simpleLibrary({ books: 2, shelves: 0, loading: true })).toBe(true);
    expect(simpleLibrary({ books: 2, shelves: 1, loading: false })).toBe(false);
    setSimpleLibrary(true);
    expect(simpleLibrary({ books: 200, shelves: 9, loading: false })).toBe(true);
  });
  it("is full for anyone with shelves or many books", async () => {
    const { simpleLibrary } = await import("@/lib/simpleLibrary");
    expect(simpleLibrary({ books: 3, shelves: 1, loading: false })).toBe(false);
    expect(simpleLibrary({ books: 13, shelves: 0, loading: false })).toBe(false);
  });
});
