import { describe, expect, it, vi } from "vitest";
import { brainCards, cleanHello, goodFirstPick, nvidiaCards, questionsPerDollar, wake, wakeFailure } from "@/lib/brain";
import { BOOK_QUESTIONS, CHAT_QUESTIONS, gradeLevel, SAMPLE, SETUP } from "@/lib/setupCopy";
import { asksPath, canOpenStep, nextSetupStep, openingStep, pathSteps } from "@/lib/setupNav";
import { TAB_TIPS } from "@/lib/onboardingTips";
import { ProviderError } from "@/lib/providers/types";
import { chosenModel } from "@/hooks/useChatSettings";
import type { MarketModel } from "@/lib/modelMarket";

const model = (id: string, over: Partial<MarketModel> = {}): MarketModel => ({
  id, provider: "openrouter", name: id, maker: "m", description: "", released: 1, rank: 5,
  price: { prompt: 1e-7, completion: 5e-7, cacheRead: null, tiers: [] }, free: false, context: 200_000, maxOutput: null,
  tools: true, vision: true, files: false, audio: false, reasoning: false, openWeights: false, retires: null,
  knowledgeCutoff: null, scores: [], intelligence: 30, slug: null, variant: null, ...over,
});
const free = (id: string, intelligence: number, over = {}) => model(id, { free: true, variant: "free", price: { prompt: 0, completion: 0, cacheRead: null, tiers: [] }, intelligence, ...over });
const dear = { prompt: 4e-6, completion: 2e-5, cacheRead: null, tiers: [] };

describe("no default model", () => {
  it("nothing chosen, and the two dead built-in ones, all read as not chosen", () => {
    for (const id of [undefined, null, "", "google/gemini-2.5-flash", "google/gemini-2.5-pro", "coins:x"]) expect(chosenModel(id)).toBe("");
    expect(chosenModel("gemini:gemini-2.5-flash")).toBe("gemini:gemini-2.5-flash"); // Google's own service, still a real choice
    expect(chosenModel("anthropic/claude-haiku-5.5")).toBe("anthropic/claude-haiku-5.5");
  });
});

describe("the walkthrough finds its own place", () => {
  it("goes to the first thing not done", () => {
    expect(nextSetupStep({ connected: false, hasModel: true, hasBook: true })).toBe("connect");
    expect(nextSetupStep({ connected: true, hasModel: false, hasBook: true })).toBe("brain");
    expect(nextSetupStep({ connected: true, hasModel: true, hasBook: false })).toBe("book");
    expect(nextSetupStep({ connected: true, hasModel: true, hasBook: true })).toBeNull();
  });
  it("won't open a step that can't work yet", () => {
    const f = { connected: false, hasModel: false, hasBook: false };
    expect(["connect", "brain", "book"].map((s) => canOpenStep(s as "book", f))).toEqual([true, false, false]);
    expect(canOpenStep("book", { ...f, connected: true })).toBe(false);
  });
});

describe("the three choices", () => {
  const list = [
    model("cheap", { intelligence: 35 }), model("cheaper-weaker", { intelligence: 20 }),
    model("best", { intelligence: 60, price: dear }), model("unused-genius", { intelligence: 90, price: dear, rank: 300 }),
    model("no-tools", { intelligence: 99, tools: false }), model("tiny", { intelligence: 98, context: 8000 }),
    model("leaving", { intelligence: 97, retires: "2027-01-01" }),
    free("f1:free", 10), free("f2:free", 25), free("f3:free", 15), free("f4:free", 5), model("openrouter/free", { free: true, price: "varies", intelligence: null }),
  ];
  const cards = brainCards(list, Date.parse("2026-12-25"));
  it("are the best free, the best cheap and the smartest well-used one", () => {
    expect(cards.map((c) => [c.kind, c.tries[0].id])).toEqual([["free", "f2:free"], ["value", "cheap"], ["smart", "best"]]);
  });
  it("gives only the free card spares, the any-free router last", () => {
    expect(cards.map((c) => c.tries.length)).toEqual([4, 1, 1]);
    expect(cards[0].tries[3].id).toBe("openrouter/free");
  });
  it("leaves out a card with nothing behind it", () => {
    expect(brainCards([model("cheap")]).map((c) => c.kind)).toEqual(["value"]);
    expect(brainCards([])).toEqual([]);
    expect(nvidiaCards()[0].tries.every((t) => t.id.startsWith("nvidia:"))).toBe(true);
  });
  it("points at free until there is money to spend", () => {
    expect(goodFirstPick(cards, null)).toBe("free");
    expect(goodFirstPick(cards, 0)).toBe("free");
    expect(goodFirstPick(cards, 5)).toBe("value");
  });
  it("puts a price in questions, rounded down", () => {
    expect(questionsPerDollar(model("best", { price: dear }))).toBe(17);
    expect(questionsPerDollar(model("cheap"))! % 50).toBe(0);
    expect(questionsPerDollar(free("f", 1))).toBeNull();
  });
});

describe("waking it up", () => {
  const tries = [{ id: "a", name: "A" }, { id: "b", name: "B" }];
  const err = (code: "credits" | "auth" | "rate_limit" | "network") => new ProviderError("openrouter", code, 400, "x");
  it("moves on to the next when one is busy", async () => {
    const hello = vi.fn().mockRejectedValueOnce(err("rate_limit")).mockResolvedValueOnce("Hi!");
    expect(await wake(tries, {}, undefined, undefined, hello)).toEqual({ ok: true, brain: tries[1], hello: "Hi!" });
  });
  it("stops when the next would fail the same way", async () => {
    for (const [code, why] of [["credits", "money"], ["auth", "key"], ["network", "offline"]] as const) {
      const hello = vi.fn().mockRejectedValue(err(code));
      expect(await wake(tries, {}, undefined, undefined, hello)).toEqual({ ok: false, why });
      expect(hello).toHaveBeenCalledTimes(1);
    }
    expect(wakeFailure(new Error("?"))).toBe("other");
  });
  it("shows only a short clean line of what it said", () => {
    expect(cleanHello('<think>hmm</think> **"Hi! I just woke up."**\n')).toBe("Hi! I just woke up.");
    expect(cleanHello("word ".repeat(80))).toBe("");
  });
});

describe("two ways to start", () => {
  it("asks only someone with nothing that answers, and not when they came to sign in", () => {
    expect(asksPath({ connected: false, asked: null, path: null })).toBe(true);
    expect(asksPath({ connected: true, asked: null, path: null })).toBe(false);
    expect(asksPath({ connected: false, asked: "connect", path: null })).toBe(false);
    expect(asksPath({ connected: false, asked: null, path: "advanced" })).toBe(false);
  });
  it("keeps the brain out of Simple", () => {
    expect(pathSteps("simple")).toEqual(["connect", "book"]);
    expect(pathSteps("advanced")).toEqual(["connect", "brain", "book"]);
  });
});

describe("words anyone can read", () => {
  const all: string[] = [];
  const walk = (v: unknown) => { if (typeof v === "string") all.push(v); else if (v && typeof v === "object") Object.values(v).forEach(walk); };
  walk(SETUP); walk([BOOK_QUESTIONS, CHAT_QUESTIONS, SAMPLE.questions, SAMPLE.note]);
  const tips = Object.values(TAB_TIPS).flatMap((t) => t.steps.map((s) => s.body));

  it("the walkthrough as a whole reads at third grade or below", () => {
    expect(gradeLevel(all.map((s) => (/[.!?…]$/.test(s) ? s : `${s}.`)).join(" "))).toBeLessThanOrEqual(3);
    expect(gradeLevel(SAMPLE.content.replace(/^# .*$/gm, ""))).toBeLessThanOrEqual(3);
  });
  it("keeps sentences short and leaves our jargon out", () => {
    for (const [list, most] of [[all, 12], [tips, 20]] as const) for (const s of list) {
      for (const one of s.split(/[.!?…]+\s/)) expect(one.split(/\s+/).length, one).toBeLessThanOrEqual(most);
      expect(s).not.toMatch(/\b(API|token|model|provider|credential|configure|onboarding|LLM)s?\b/i);
    }
  });
  it("the tab tips stay at fifth grade or below", () => {
    for (const s of tips) expect(gradeLevel(s), s).toBeLessThanOrEqual(5);
  });
  it("measures grades sensibly", () => {
    expect(gradeLevel("The cat sat on the mat.")).toBeLessThan(1);
    expect(gradeLevel("Configuration necessitates authentication credentials from participating infrastructure organizations.")).toBeGreaterThan(15);
  });
});

describe("where the walkthrough opens", () => {
  const f = (connected: boolean, hasModel: boolean, hasBook: boolean) => ({ connected, hasModel, hasBook });
  it("goes to the first thing left, never back to a finished one", () => {
    expect(openingStep(null, f(false, false, false))).toBe("connect");
    expect(openingStep(null, f(true, false, false))).toBe("brain");
    expect(openingStep(null, f(true, true, false))).toBe("book");
    expect(openingStep(null, f(true, true, true))).toBe("brain");
  });
  it("opens a step that was asked for only when it can be used", () => {
    expect(openingStep("brain", f(true, true, false))).toBe("brain");
    expect(openingStep("book", f(false, false, false))).toBe("connect");
  });
});
