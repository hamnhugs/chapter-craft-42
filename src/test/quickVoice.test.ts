import { describe, expect, it } from "vitest";
import { cardAnswer, makeCompanion, type Ask } from "@/lib/companion";
import { quickBrief } from "@/lib/quickBrief";
import type { BookDocument } from "@/types/library";
import type { BookHighlight } from "@/lib/highlights";

const book = {
  id: "b1", title: "Walden", fileName: "walden.pdf", fileData: "", pageCount: 300, addedAt: 0,
  summary: "Thoreau's account of two years living simply in a cabin beside Walden Pond, on nature, solitude and self-reliance.",
  chapters: [
    { id: "c1", name: "Economy", startPage: 1, endPage: 60, textContent: "", gist: "Why he went to the woods and what living cost him." },
    { id: "c2", name: "The Bean-Field", startPage: 150, endPage: 165, textContent: "", gist: "Hoeing beans as a kind of work that teaches patience." },
  ],
} as BookDocument;
const marks = [{ id: "h1", book_id: "b1", page: 90, quote: "I went to the woods because I wished to live deliberately", created_at: "2027-01-01T10:00:00Z", note: null }] as BookHighlight[];
const card = quickBrief([book], () => marks);
const asks = (reply: string): Ask => async () => reply;

describe("the quick voice's card", () => {
  it("holds the summary, the chapters and the newest highlights, and stays small", () => {
    expect(card).toContain("Walden Pond");
    expect(card).toContain("The Bean-Field: Hoeing beans");
    expect(card).toContain("live deliberately");
    expect(card.length).toBeLessThan(2600);
  });
  it("is empty with nothing to say", () => {
    expect(quickBrief([], () => [])).toBe("");
  });
});

describe("an answer from the card", () => {
  it("is kept when the card holds it", () => {
    expect(cardAnswer("It's about two years living simply in a cabin beside Walden Pond.", card, "what is this book about")).not.toBeNull();
  });
  it("is thrown away when it brings in names or numbers the card doesn't have", () => {
    expect(cardAnswer("It was published by Ticknor in 1854.", card, "when was it published")).toBeNull();
  });
  it("is thrown away when most of it comes from somewhere else", () => {
    expect(cardAnswer("Transcendentalism shaped American literature enormously throughout generations.", card, "what is this book about")).toBeNull();
  });
});

describe("the quick voice and the main one never disagree", () => {
  it("answers an easy question from the card, and tells the main model what it said", async () => {
    const c = makeCompanion(asks('{"answer": true, "say": "It\'s about two years living simply in a cabin beside Walden Pond."}'), "what is this book about", { books: ["Walden"], before: "", brief: card });
    const line = await c.first();
    expect(c.answered?.()).toBe(true);
    c.heard?.(c.usable?.(line) ?? line);
    expect(c.said?.()).toEqual([line]);
  });
  it("only opens, with no facts, when the card doesn't settle it", async () => {
    const c = makeCompanion(asks('{"answer": false, "say": "Sure, I\'m checking that chapter now."}'), "what does he say about his neighbours in chapter nine", { books: ["Walden"], before: "", brief: card });
    const line = await c.first();
    expect(c.answered?.()).toBe(false);
    expect(line).toBe("Sure, I'm checking that chapter now.");
  });
  it("says no answer once the main model has been told what was said", async () => {
    const c = makeCompanion(asks('{"answer": true, "say": "It\'s about two years living simply in a cabin beside Walden Pond."}'), "what is this book about", { books: ["Walden"], before: "", brief: card });
    const line = await c.first();
    c.said?.(); // the request went out before it was spoken
    expect(c.usable?.(line)).not.toBe(line);
    expect(c.answered?.()).toBe(false);
  });
});
