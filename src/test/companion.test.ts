import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isCancel, makeCompanion, needsOpener, plainLine, type Ask } from "@/lib/companion";
import { doingOf, turnProgress } from "@/lib/turnProgress";

const scene = { books: ["Walden"], before: "Thoreau built his own house." };
const Q = "what does he say about the bean field";
beforeEach(() => turnProgress.begin("t", true));
afterEach(() => { turnProgress.end("t"); vi.useRealTimers(); });

describe("the second voice never says anything of its own", () => {
  const known = `${Q} Walden`;
  it.each([
    ["Okay, I'm looking for the bean field in Walden now.", true],
    ["Sure, let me find that part.", true],
    ["He hoed beans because it taught him about himself.", false], // an answer
    ["I'm checking chapter 7 for you.", false], // a number nobody said
    ["Let me see what Emerson thought of that.", false], // a name nobody said
    ["Let me think about that for a second.", false],
    ["I'm on it, do you want the whole chapter?", false],
    ["Please wait while I process your request, okay.", false],
    ["Okay.", false],
  ])("%s -> %s", (line, ok) => expect(plainLine(line, known) !== null).toBe(ok));
  it("keeps one sentence, without quotes or stars", () => {
    expect(plainLine('"**Sure**, I\'m looking now. He planted beans in 1845."', known)).toBe("Sure, I'm looking now.");
  });
});

describe("first", () => {
  it("uses the model's line when it is safe, a fixed one when it is not", async () => {
    expect(await makeCompanion(async () => "Sure, I'm finding the bean field part.", Q, scene).first()).toBe("Sure, I'm finding the bean field part.");
    expect(await makeCompanion(async () => "Beans stood for honest labor.", Q, scene).first()).toMatch(/\b(look|on it|moment|check)/);
  });
  it("does not wait for a slow or broken model", async () => {
    vi.useFakeTimers();
    const signals: AbortSignal[] = [];
    const slow: Ask = (_s, _u, _n, signal) => { signals.push(signal); return new Promise(() => {}); };
    const line = makeCompanion(slow, Q, scene).first();
    await vi.advanceTimersByTimeAsync(2600);
    expect((await line).length).toBeGreaterThan(5);
    expect(signals[0].aborted).toBe(true);
    expect(await makeCompanion(async () => { throw new Error("no"); }, Q, scene).first()).toBeTruthy();
  });
  it("says nothing to a word or two", async () => {
    expect(needsOpener("yes please")).toBe(false);
    expect(await makeCompanion(null, "the second one", scene).first()).toBe("");
  });
});

describe("next: only what really happened", () => {
  it("names the step without a model", async () => {
    const c = makeCompanion(null, Q, scene);
    turnProgress.doing("t", "get_chapter_text");
    expect(await c.next()).toBe("I'm reading the book now.");
    turnProgress.did("t", 'Read "The Bean-Field" from Walden', true);
    turnProgress.writing("t");
    expect(await c.next()).toMatch(/together|say it/);
  });
  it("may use the names in the steps, not others", async () => {
    turnProgress.doing("t", "get_chapter_text");
    turnProgress.did("t", 'Read "The Bean-Field" from Walden', true);
    expect(await makeCompanion(async () => "I've read The Bean-Field, still working through it.", Q, scene).next()).toContain("Bean-Field");
    expect(await makeCompanion(async () => "I've read Economy, still going.", Q, scene).next()).toBe("I'm reading the book now.");
  });
  it("runs out of things to say rather than repeating for ever", async () => {
    const c = makeCompanion(null, Q, scene);
    const said = [];
    for (let i = 0; i < 8; i++) said.push(await c.next());
    expect(said.filter(Boolean).length).toBeLessThanOrEqual(4);
  });
  it("is silent once the turn has ended", async () => {
    turnProgress.end("t");
    expect(await makeCompanion(null, Q, scene).next()).toBeNull();
  });
});

describe("aside: what they say while waiting", () => {
  const says = (o: object): Ask => async () => JSON.stringify(o);
  it("stops without asking a model", async () => {
    for (const s of ["never mind", "Stop.", "okay cancel that please", "forget it"]) expect(isCancel(s)).toBe(true);
    for (const s of ["stop at chapter two", "never mind the first part, what about the second"]) expect(isCancel(s)).toBe(false);
    const ask = vi.fn();
    expect(await makeCompanion(ask as any, Q, scene).aside("never mind")).toEqual({ do: "stop", say: "" });
    expect(ask).not.toHaveBeenCalled();
  });
  it("chats, restarts, or keeps it for later", async () => {
    expect(await makeCompanion(says({ do: "reply", say: "Still reading, almost there." }), Q, scene).aside("how's it going")).toEqual({ do: "reply", say: "Still reading, almost there." });
    expect((await makeCompanion(says({ do: "change" }), Q, scene).aside("no the other book")).do).toBe("change");
    expect((await makeCompanion(says({ do: "next", say: "Got it, that's next." }), Q, scene).aside("and list the places")).do).toBe("next");
  });
  it("a reply that answers, garbage, or no model: kept for the real one", async () => {
    for (const ask of [says({ do: "reply", say: "Thoreau moved there in 1845." }), (async () => "hmm") as Ask, null]) {
      const a = await makeCompanion(ask, Q, scene).aside("when did he move there");
      expect(a.do).toBe("next");
      expect(a.say).toBeTruthy();
    }
  });
});

it("every tool has something true to say about it", () => {
  expect(doingOf("web_search")).toBe("searching the web");
  expect(doingOf("search_book_text")).toBe("looking through your books");
  expect(doingOf("create_memory_entry")).toBe("saving that");
  expect(doingOf("something_new")).toBe("working on it");
});
