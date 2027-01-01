import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { slimRow, toMarket, type MarketModel } from "@/lib/modelMarket";
import { buys, creditFor, findTwin, toVercelMarket, twinKey, verdict } from "@/lib/shops";
import { looksLikeVercelKey } from "@/lib/vercelAccount";
import { resolveUtilityModel } from "@/lib/chatHistory";
import { resolveModel, modelProvider, canAnswer, providerConfigured } from "@/lib/providers/registry";
import type { ChatStreamEvent, ProviderError } from "@/lib/providers/types";

const row = (id: string, input: string, output: string, extra: Record<string, unknown> = {}) => ({
  id, type: "language", name: id, released: 1_797_811_200, created: 1, context_window: 1_000_000, max_tokens: 64_000,
  tags: ["tool-use", "vision"], modalities: { input: ["text", "image", "pdf"], output: ["text"] },
  pricing: { input, output, input_cache_read: "0.0000001" }, ...extra,
});
const RAW = [
  row("spacexai/grok-9", "0.000002", "0.00001"),
  row("acme/big", "0.000004", "0.00002", { pricing: { input: "0.000004", output: "0.00002", input_tiers: [{ cost: "0.000004", min: 0, max: 200001 }, { cost: "0.000008", min: 200001 }], output_tiers: [{ cost: "0.00002", min: 0 }, { cost: "0.00004", min: 200001 }] } }),
  row("acme/big-batch", "0.000002", "0.00001"),
  row("acme/picture", "0", "0", { type: "image" }),
  row("vercel/auto", "", "", { pricing: undefined }),
  row("other/solo", "0.000001", "0.000001"),
];
const orRow = (id: string, prompt: string, completion: string) => slimRow({
  id, name: `X: ${id}`, created: 1, context_length: 9, pricing: { prompt, completion }, supported_parameters: ["tools"],
  architecture: { input_modalities: ["text"] }, benchmarks: { artificial_analysis: { intelligence_index: 70 } },
});
const openrouter = toMarket([orRow("x-ai/grok-9", "0.000002", "0.00001"), orRow("acme/big", "0.000002", "0.00001"), orRow("nobody/solo", "1", "1")]);

let catalog: typeof import("@/lib/vercelCatalog");
let adapter: typeof import("@/lib/providers/vercelAdapter");
let vercel: MarketModel[];
const reply = (body: unknown, status = 200) => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const sse = (...chunks: unknown[]) => reply(`: heartbeat\n\n${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("")}data: [DONE]\n\n`);

beforeEach(async () => {
  localStorage.clear();
  vi.resetModules();
  catalog = await import("@/lib/vercelCatalog");
  adapter = await import("@/lib/providers/vercelAdapter");
  vi.stubGlobal("fetch", vi.fn(async () => reply({ data: RAW })));
  await catalog.fetchVercelCatalog();
  vercel = toVercelMarket(catalog.cachedVercelCatalog()!.rows, openrouter);
});
afterEach(() => vi.unstubAllGlobals());
const at = (id: string) => vercel.find((m) => m.id === id)!;

describe("routing", () => {
  it("never lets a Vercel id be read as an OpenRouter one, or the other way", () => {
    expect(modelProvider("vercel:acme/big")).toBe("vercel");
    expect(modelProvider("acme/big")).toBe("openrouter");
    expect(modelProvider("vercel/auto")).toBe("openrouter");
    expect(resolveModel("vercel:acme/big").localId).toBe("acme/big");
  });
  it("a Vercel key alone is enough to chat, and opens nothing else", () => {
    expect(canAnswer({ vercelApiKey: "vck_x" })).toBe(true);
    expect(providerConfigured("openrouter", { vercelApiKey: "vck_x" })).toBe(false);
    expect(providerConfigured("vercel", { apiKey: "sk-or-x" })).toBe(false);
  });
  it("background jobs stay on the key the person has", () => {
    expect(modelProvider(resolveUtilityModel("", "vercel:acme/big"))).toBe("vercel");
    expect(resolveUtilityModel("", "vercel:nvidia/x-free")).toBe("vercel:nvidia/x-free");
  });
  it("knows its keys", () => {
    expect(looksLikeVercelKey(" vck_0123456789 ")).toBe(true);
    expect(looksLikeVercelKey("sk-or-v1-0123456789")).toBe(false);
  });
});

describe("the list", () => {
  it("leaves out pictures and batch-only models", () => {
    expect(vercel.map((m) => m.id)).toEqual(["vercel:spacexai/grok-9", "vercel:acme/big", "vercel:vercel/auto", "vercel:other/solo"]);
  });
  it("reads prices, steps in price, and a router with no price", () => {
    expect(at("vercel:acme/big").price).toMatchObject({ prompt: 4e-6, completion: 2e-5, tiers: [{ minPromptTokens: 200001, promptUsd: 8e-6, completionUsd: 4e-5 }] });
    expect(at("vercel:vercel/auto").price).toBe("varies");
    expect(at("vercel:vercel/auto").free).toBe(false);
  });
  it("borrows the place and score of the same model, and only the same one", () => {
    expect(at("vercel:spacexai/grok-9")).toMatchObject({ rank: 1, intelligence: 70 });
    expect(at("vercel:other/solo").rank).toBeNull(); // same name, other maker
  });
});

describe("two shops", () => {
  it("pairs a model under either shop's name for its maker", () => {
    expect(twinKey("x-ai/grok-9")).toBe(twinKey("vercel:spacexai/grok-9"));
    expect(findTwin(at("vercel:spacexai/grok-9"), openrouter, vercel)?.id).toBe("x-ai/grok-9");
    expect(findTwin(openrouter[0], openrouter, vercel)?.id).toBe("vercel:spacexai/grok-9");
    expect(findTwin(at("vercel:other/solo"), openrouter, vercel)).toBeNull();
  });
  it("counts OpenRouter's fee the way it charges it", () => {
    expect(creditFor("openrouter", 5.8)).toBeCloseTo(5);
    expect(creditFor("openrouter", 21.1)).toBeCloseTo(20);
    expect(creditFor("openrouter", 5)).toBe(0);
    expect(creditFor("vercel", 1)).toBe(1);
  });
  it("says so when Vercel is the dearer one", () => {
    const big = at("vercel:acme/big"), there = findTwin(big, openrouter, vercel)!;
    expect(verdict(big, there, 20)).toMatch(/100% more on Vercel.*OpenRouter gives you/);
    expect(verdict(big, there, 1)).toMatch(/starts at \$5/);
    expect(verdict(at("vercel:spacexai/grok-9"), openrouter[0], 6)).toMatch(/charge the same.*Vercel gives you 1[56]% more/);
  });
  it("counts whole replies", () => {
    // 12,000 in at $2/M + 500 out at $10/M = $0.029
    expect(buys(at("vercel:spacexai/grok-9"), 1)).toMatchObject({ credit: 1, replies: 34 });
  });
});

describe("the wire", () => {
  const run = async (req: Record<string, unknown> = {}) => {
    const out: ChatStreamEvent[] = [];
    for await (const e of adapter.vercelAdapter.streamChat({ model: "acme/big", messages: [{ role: "user", content: "hi" }], apiKey: "vck_k", ...req })) out.push(e);
    return out;
  };
  const caught = async (p: Promise<unknown>) => (await p.then(() => null, (e) => e)) as ProviderError;

  it("streams words, thoughts, tool calls and one bill", async () => {
    const f = vi.fn(async () => sse(
      { choices: [{ delta: { reasoning: "hm", reasoning_details: [{ type: "reasoning.text", text: "hm", signature: "s" }] } }] },
      { choices: [{ delta: { content: "Hi" } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: "c", function: { name: "x", arguments: "{}" } }] } }] },
      { choices: [{ delta: { provider_metadata: { gateway: { cost: "0.5" } } }, finish_reason: "tool_calls" }] },
      { choices: [], usage: { prompt_tokens: 100, completion_tokens: 10, prompt_tokens_details: { cached_tokens: 40 }, cost: 0.25 } },
    ));
    vi.stubGlobal("fetch", f);
    const out = await run({ tools: [{}] });
    expect(out.map((e) => e.type)).toEqual(["reasoning", "reasoning_details", "text", "tool_call_delta", "finish", "usage"]);
    expect(out.at(-1)).toMatchObject({ usage: { inputTokens: 100, cachedTokens: 40, costUsd: 0.25 } });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://ai-gateway.vercel.sh/v1/chat/completions");
    // Any header off Vercel's own list fails the browser's preflight.
    expect(Object.keys(init.headers!).map((h) => h.toLowerCase()).sort()).toEqual(["authorization", "content-type", "http-referer", "x-title"]);
  });
  it("finds the cost where it is, else works it out, and never says 0 for unknown", async () => {
    const usage = { prompt_tokens: 1000, completion_tokens: 100 };
    vi.stubGlobal("fetch", async () => sse({ choices: [{ delta: { provider_metadata: { gateway: { cost: "0.5" } } }, finish_reason: "stop" }] }, { choices: [], usage }));
    expect((await run()).at(-1)).toMatchObject({ usage: { costUsd: 0.5 } });
    vi.stubGlobal("fetch", async () => sse({ choices: [], usage }));
    expect((await run()).at(-1)).toMatchObject({ usage: { costUsd: expect.closeTo(0.006, 6) } });
    const unknown = (await run({ model: "no/where" })).at(-1) as { usage: { costUsd?: number } };
    expect(unknown.usage.costUsd).toBeUndefined();
  });
  it("tells a wrong key from no internet, though the browser can't", async () => {
    const dead = (credits: () => Promise<Response>) => vi.stubGlobal("fetch", async (u: string) => { if (u.endsWith("/credits")) return credits(); throw new TypeError("Failed to fetch"); });
    dead(async () => reply({}, 401));
    expect((await caught(run())).code).toBe("auth");
    dead(async () => reply({ balance: "0.00", total_used: "5" }));
    expect((await caught(run())).code).toBe("credits");
    dead(async () => { throw new TypeError("Failed to fetch"); });
    expect((await caught(run())).code).toBe("network");
  });
  it.each([
    [402, { type: "insufficient_funds", message: "x" }, "credits", /as little as \$1/],
    [402, { type: "quota_for_entity_exceeded", message: "x" }, "credits", /limit you set/],
    [403, { type: "customer_verification_required", message: "x" }, "credits", /card on file/],
    [403, { type: "forbidden", message: "not available on the free tier" }, "credits", /Add \$1/],
    [429, { type: "rate_limit_exceeded", message: "x" }, "rate_limit", /slow down/],
    [500, { message: "x" }, "server", /500/],
  ])("%s %o is %s", async (status, error, code, words) => {
    vi.stubGlobal("fetch", async () => reply({ error }, status));
    const e = await caught(run());
    expect(e.code).toBe(code);
    expect(e.message).toMatch(words);
  });
  it("leaves a stop the person asked for alone", async () => {
    const ctl = new AbortController(); ctl.abort();
    const f = vi.fn(async () => { throw new DOMException("x", "AbortError"); });
    vi.stubGlobal("fetch", f);
    expect((await caught(run({ signal: ctl.signal }))).name).toBe("AbortError");
    expect(f).toHaveBeenCalledTimes(1);
  });
});
