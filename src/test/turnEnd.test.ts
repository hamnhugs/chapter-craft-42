import { describe, it, expect } from "vitest";
import { guessTurn, isOnlyFiller, turnWaitMs, wordsAfter } from "@/lib/turnEnd";

describe("is the speaker finished?", () => {
  it.each([
    "what happens in chapter two", "can you make a notebook about frogs", "Yes.", "no thank you", "okay do it",
    "make me a notebook called frogs please",
  ])("whole: %s", (t) => expect(guessTurn(t)).toBe("done"));

  it.each([
    "tell me about the", "I want to make a notebook called", "so I was reading and", "and then um", "put it in my",
    "What I mean is,", "I was thinking...", "hold on", "make a notebook wait", "let me think", "because",
  ])("mid-thought: %s", (t) => expect(guessTurn(t)).toBe("unfinished"));

  it.each(["make a notebook about frogs", "what is this chapter about", "who is it for", "turn it on", "yes it is", "I would like that as well"])(
    "could be either: %s", (t) => expect(guessTurn(t)).toBe("unsure"));

  it("does not trust a recogniser's full stop on a fragment", () => {
    expect(guessTurn("Tell me about the.")).toBe("unfinished");
  });

  it("waits longer the less finished it sounds, and scales with the setting", () => {
    for (const p of ["quick", "normal", "patient"] as const) {
      expect(turnWaitMs("what is a frog", p)).toBeLessThan(turnWaitMs("make a notebook about frogs", p));
      expect(turnWaitMs("make a notebook about frogs", p)).toBeLessThan(turnWaitMs("make a notebook about", p));
    }
    // 95% of real mid-thought pauses are over within 2 s (docs/hands-free-everywhere/README.md).
    expect(turnWaitMs("make a notebook about frogs")).toBe(2000);
    expect(turnWaitMs("make a notebook about frogs", "quick")).toBeLessThan(turnWaitMs("make a notebook about frogs", "patient"));
  });

  it("um is not a message", () => {
    for (const t of ["um", "Uh, um.", "hmm", ""]) expect(isOnlyFiller(t), t).toBe(true);
    for (const t of ["um yes", "a", "ham"]) expect(isOnlyFiller(t), t).toBe(false);
  });
});

describe("patience grows with the message", () => {
  const long = Array(40).fill("word").join(" ");
  it("short requests are as quick as before, long ones wait longer, up to a limit", () => {
    expect(turnWaitMs("tell me about frogs")).toBe(2000);
    expect(turnWaitMs(long)).toBe(3200);
    expect(turnWaitMs("tell me about frogs", "normal", 1.3)).toBe(2600);
    expect(turnWaitMs(`${long} and the`, "patient", 2)).toBe(8000);
  });
  it("Quick, Normal and Patient stay apart however slow the speaker has proved", () => {
    // Quick used to reach 4.2 s here, longer than Patient's own 3.5 s.
    for (const t of ["tell me about frogs", long]) for (const learned of [1, 1.3, 2]) {
      const [q, n, p] = (["quick", "normal", "patient"] as const).map((x) => turnWaitMs(t, x, learned));
      expect(n).toBeGreaterThan(q * 1.4);
      expect(p).toBeGreaterThan(n * 1.4);
    }
    expect(turnWaitMs(long, "quick", 2)).toBeLessThan(turnWaitMs("tell me about frogs", "patient"));
  });
  it("knows added words from corrected ones", () => {
    expect(wordsAfter("Three frogs, please.", "tree frogs please")).toBe("");
    expect(wordsAfter("tree frogs please um", "tree frogs please")).toBe("");
    expect(wordsAfter("tree frogs please and toads", "tree frogs please")).toBe("and toads");
  });
});
