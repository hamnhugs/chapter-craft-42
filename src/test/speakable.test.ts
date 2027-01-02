import { describe, expect, it } from "vitest";
import { lastSentenceEnd, leftToSay } from "@/lib/speakable";

describe("lastSentenceEnd", () => {
  it("is 0 until a sentence is finished", () => {
    expect(lastSentenceEnd("Hello there")).toBe(0);
    expect(lastSentenceEnd("Done!")).toBe(0); // no space yet: it may go on
  });
  it("ends after the mark and the space that follows it", () => {
    expect("One. Two. Thr".slice(0, lastSentenceEnd("One. Two. Thr"))).toBe("One. Two. ");
    expect(lastSentenceEnd('She said "yes." Then')).toBe(16);
  });
  it("does not end on a decimal point", () => {
    expect(lastSentenceEnd("It costs 3.5 dollars")).toBe(0);
  });
  it("ends on a line break", () => {
    expect(lastSentenceEnd("Line one\nLine")).toBe(9);
  });
});

describe("leftToSay", () => {
  it("says the rest when the reply carried on", () => {
    expect(leftToSay("Hi. ", "Hi. There you go.")).toBe("There you go.");
  });
  it("skips what was said when the reply was rewritten after it", () => {
    expect(leftToSay("First one. Second. ", "First one. Fixed second.")).toBe("Fixed second.");
  });
  it("says it all when nothing was said", () => {
    expect(leftToSay("", "All of it.")).toBe("All of it.");
  });
});
