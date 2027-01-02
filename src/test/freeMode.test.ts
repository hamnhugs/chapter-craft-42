/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";

const rows: any[] = [];
vi.mock("@/lib/modelMarket", () => ({
  baseId: (id: string) => /^([^:]+):[^:/]+$/.exec(id)?.[1] ?? id,
  cachedMarket: () => ({ models: rows, at: Date.now(), stale: false }),
  fetchMarket: () => Promise.resolve({ models: rows, at: Date.now(), stale: false }),
}));
vi.mock("@/lib/openrouterAccount", () => ({ fetchAccount: vi.fn() }));
vi.mock("@/lib/starter", () => ({ starterUsable: () => false }));

import { fetchAccount } from "@/lib/openrouterAccount";
import {
  __resetFreeModeForTests, checkBalance, freeLadder, freeState, freeUtilityModel, isPaidModel, noteRefusal, OR_FREE_ROUTER, routeModel,
} from "@/lib/freeMode";

const row = (id: string, intelligence: number | null, extra: Partial<any> = {}) => ({
  id, provider: "openrouter", name: id, free: id.endsWith(":free"), variant: id.endsWith(":free") ? "free" : null,
  tools: true, vision: false, context: 200_000, reasoning: false, intelligence, rank: 1, ...extra,
});

const OR = { apiKey: "sk-or" };
const ALL = { apiKey: "sk-or", geminiApiKey: "g", nvidiaKeyLast4: "1234" };

beforeEach(() => {
  __resetFreeModeForTests();
  rows.length = 0;
  rows.push(
    row("z-ai/glm-5.3:free", 52),
    row("google/gemma-4-31b-it:free", 40, { vision: true }),
    row("nvidia/nemotron-3-ultra-550b-a55b:free", 55, { reasoning: true }),
    row("tiny/no-tools:free", 60, { tools: false }),
    row("small/ctx:free", 61, { context: 8_000 }),
    row("anthropic/claude-paid", 70),
  );
});

describe("free mode", () => {
  it("knows which models cost money", () => {
    expect(isPaidModel("anthropic/claude-paid")).toBe(true);
    expect(isPaidModel("z-ai/glm-5.3:free")).toBe(false);
    expect(isPaidModel(OR_FREE_ROUTER)).toBe(false);
    expect(isPaidModel("gemini:gemini-2.5-flash")).toBe(false);
    expect(isPaidModel("nvidia:meta/llama-3.3-70b-instruct")).toBe(false);
  });

  it("ranks free models by score, leaving out ones that can't take the turn", () => {
    const ids = freeLadder(OR, { tools: true }).map((r) => r.id);
    expect(ids.slice(0, 3)).toEqual(["nvidia/nemotron-3-ultra-550b-a55b:free", "z-ai/glm-5.3:free", "google/gemma-4-31b-it:free"]);
    expect(ids).not.toContain("tiny/no-tools:free");
    expect(ids).not.toContain("small/ctx:free");
    expect(ids).not.toContain("anthropic/claude-paid");
    expect(ids[ids.length - 1]).toBe(OR_FREE_ROUTER);
  });

  it("a spoken turn takes a near-best model that doesn't think first", () => {
    expect(freeLadder(OR, { tools: true, voice: true })[0].id).toBe("z-ai/glm-5.3:free");
  });

  it("a picture needs a model that sees", () => {
    expect(freeLadder(OR, { images: true })[0].id).toBe("google/gemma-4-31b-it:free");
  });

  it("leaves the picked model alone until money runs out", () => {
    expect(routeModel("anthropic/claude-paid", OR)).toBe("anthropic/claude-paid");
    expect(noteRefusal("anthropic/claude-paid", "credits", "Insufficient credits")).toBe(true);
    expect(freeState().on).toBe(true);
    expect(routeModel("anthropic/claude-paid", OR, { tools: true })).toBe("nvidia/nemotron-3-ultra-550b-a55b:free");
  });

  it("a free model refused for money means a negative balance: OpenRouter is out entirely", () => {
    noteRefusal("z-ai/glm-5.3:free", "credits", "");
    expect(freeState().why).toBe("in-debt");
    expect(freeLadder(OR).length).toBe(0);
    const ids = freeLadder(ALL, { tools: true }).map((r) => r.id);
    expect(ids.every((id) => id.startsWith("gemini:") || id.startsWith("nvidia:"))).toBe(true);
  });

  it("a used-up free day moves on to other providers", () => {
    noteRefusal("z-ai/glm-5.3:free", "rate_limit", "Rate limit exceeded: free-models-per-day");
    expect(freeLadder(OR).length).toBe(0);
  });

  it("a minute's rate limit rests only that model", () => {
    noteRefusal("z-ai/glm-5.3:free", "rate_limit", "Rate limit exceeded: 20 per minute");
    const ids = freeLadder(OR, { tools: true }).map((r) => r.id);
    expect(ids).not.toContain("z-ai/glm-5.3:free");
    expect(ids).toContain("google/gemma-4-31b-it:free");
  });

  it("never sends Gemini Pro on the free tier, and drops one Google refuses", () => {
    const ids = freeLadder({ geminiApiKey: "g" }).map((r) => r.id);
    expect(ids.some((id) => /pro/.test(id))).toBe(false);
    const first = ids[0];
    noteRefusal(first, "credits", "not available on the free tier");
    expect(freeLadder({ geminiApiKey: "g" }).map((r) => r.id)).not.toContain(first);
  });

  it("does not step aside for a refusal that isn't about money or limits", () => {
    expect(noteRefusal("anthropic/claude-paid", "auth", "bad key")).toBe(false);
    expect(freeState().on).toBe(false);
  });

  it("reads the account: an empty balance turns free mode on, a top-up turns it off", async () => {
    vi.mocked(fetchAccount).mockResolvedValueOnce({ balance: 0, limitRemaining: null, today: 0, week: 0, month: 0, freeLeft: 50 });
    await checkBalance("sk-or", true);
    expect(freeState()).toMatchObject({ on: true, why: "no-credit", orFree: true });
    vi.mocked(fetchAccount).mockResolvedValueOnce({ balance: -0.2, limitRemaining: null, today: 0, week: 0, month: 0, freeLeft: 50 });
    await checkBalance("sk-or", true);
    expect(freeState()).toMatchObject({ on: true, why: "in-debt", orFree: false });
    vi.mocked(fetchAccount).mockResolvedValueOnce({ balance: 4, limitRemaining: null, today: 0, week: 0, month: 0, freeLeft: 50 });
    await checkBalance("sk-or", true);
    expect(freeState().on).toBe(false);
  });

  it("background jobs in free mode use a quick free Gemini model, or none", () => {
    expect(freeUtilityModel({ apiKey: "sk-or" })).toBeNull();
    expect(freeUtilityModel({ geminiApiKey: "g" })).toMatch(/^gemini:.*flash/);
  });
});
