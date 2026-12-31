import { beforeEach, describe, expect, it } from "vitest";
import { ago, compareCost, findModels, perMillion, replyCost, slimRow, toMarket, tokens, typedModelId, usd, type MarketModel } from "@/lib/modelMarket";
import { cachedOrToolSupport } from "@/lib/openrouterCatalog";
import { momentum, toHistory } from "@/lib/openrouterAccount";
import { averageReply, readSpend, recordSpend } from "@/lib/modelSpend";

const row = (id: string, prompt: string, completion: string, extra: Record<string, unknown> = {}) => ({
  id, name: `Acme: ${id.split("/")[1]}`, canonical_slug: `${id}-20261201`, created: 1_797_877_359, context_length: 1000,
  pricing: { prompt, completion }, architecture: { input_modalities: ["text"] }, supported_parameters: ["tools", "stop"],
  endpoints: ["/api/v1/chat/completions"], ...extra,
});

const rows = [
  row("acme/big", "0.000004", "0.00002", { benchmarks: { artificial_analysis: { intelligence_index: 65, cyber_index: null } } }),
  row("acme/big:batch", "0.000002", "0.00001"),
  row("~acme/big-latest", "0.000004", "0.00002"),
  row("acme/router", "-1", "-1"),
  row("acme/open:free", "0", "0"),
  row("acme/open", "0.0000001", "0.0000002"),
  row("acme/embed-1", "0.0000001", "0"),
  row("acme/decider", "0.0000001", "0", { endpoints: ["/api/v1/decisions"] }),
  row("acme/small", "0.0000002", "0.000001", { created: 1_700_000_000 }),
];
const market = toMarket(rows.map(slimRow));
const get = (id: string) => market.find((m) => m.id === id) as MarketModel;

describe("the market list", () => {
  it("keeps only models that can answer in Chat", () => {
    expect(market.map((m) => m.id)).toEqual(["acme/big", "acme/router", "acme/open:free", "acme/open", "acme/small"]);
  });
  it("ranks models, not listings: variants share a place and routers have none", () => {
    expect(get("acme/big").rank).toBe(1);
    expect(get("acme/router").rank).toBeNull();
    expect(get("acme/open:free").rank).toBe(2);
    expect(get("acme/open").rank).toBe(2);
    expect(get("acme/small").rank).toBe(3);
  });
  it("never reads a router's -1 as a price", () => {
    expect(get("acme/router").price).toBe("varies");
    expect(replyCost(get("acme/router"))).toBeNull();
    expect(findModels(market, "cheap")[0].id).toBe("acme/open");
  });
  it("puts free models after paid ones under Cheapest and finds them by filter", () => {
    expect(findModels(market, "cheap").at(-1)?.id).toBe("acme/open:free");
    expect(findModels(market, "used", { free: true }).map((m) => m.id)).toEqual(["acme/open:free"]);
  });
  it("lists only tested models under Smartest", () => {
    expect(findModels(market, "smart").map((m) => m.id)).toEqual(["acme/big"]);
  });
  it("searches name, maker and id, every word", () => {
    expect(findModels(market, "used", { q: "acme sma" }).map((m) => m.id)).toEqual(["acme/small"]);
  });
  it("slimmed rows still answer the tool-support question Chat asks", () => {
    localStorage.setItem("or_catalog_market_v1", JSON.stringify({ t: 1, data: rows.map(slimRow) }));
    expect(cachedOrToolSupport("acme/big")).toBe(true);
    localStorage.clear();
  });
});

describe("money", () => {
  it("prices a reply, and uses the long-prompt price past its threshold", () => {
    const m = toMarket([slimRow(row("acme/t", "0.000001", "0.000002", {
      pricing: { prompt: "0.000001", completion: "0.000002", overrides: [{ min_prompt_tokens: 100_000, prompt: "0.000002", completion: "0.000004" }] },
    }))])[0];
    expect(replyCost(m, { inTok: 10_000, outTok: 1000 })).toBeCloseTo(0.012);
    expect(replyCost(m, { inTok: 100_000, outTok: 1000 })).toBeCloseTo(0.204);
  });
  it("writes amounts for people", () => {
    expect([usd(4), usd(12.5), usd(0.35), usd(0.058), usd(0.0042), usd(0.00001), usd(0)])
      .toEqual(["$4", "$12.50", "$0.35", "$0.058", "$0.0042", "less than $0.0001", "$0"]);
    expect(perMillion(0.000000035)).toBe("$0.035");
  });
  it("compares with the model in use, both ways round", () => {
    expect(compareCost(get("acme/small"), get("acme/big"))).toBe("About 20× cheaper than big");
    expect(compareCost(get("acme/big"), get("acme/small"))).toBe("About 20× the price of small");
    expect(compareCost(get("acme/open:free"), get("acme/big"))).toMatch(/^Free, where big costs/);
    expect(compareCost(get("acme/big"), get("acme/big"))).toBeNull();
  });
});

describe("usage history", () => {
  const days = Array.from({ length: 14 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);
  const h = toHistory({
    data: days.flatMap((date, i) => [
      { date, model_permaslug: "a", total_tokens: i < 7 ? "100" : "150" },
      ...(i === 13 ? [{ date, model_permaslug: "b", total_tokens: "900" }] : []),
      { date, model_permaslug: "other", total_tokens: "5" },
    ]),
    meta: { as_of: "2026-12-15T00:00:00Z" },
  });
  it("lines days up and drops the 'other' bucket", () => {
    expect(Object.keys(h.bySlug)).toEqual(["a", "b"]);
    expect(h.bySlug.b).toHaveLength(14);
  });
  it("compares whole weeks only", () => {
    expect(momentum(h, "a")).toMatchObject({ week: 1050, change: 0.5 });
    expect(momentum(h, "b")!.change).toBeNull();
    expect(momentum(h, "c")).toBeNull();
    expect(momentum(null, "a")).toBeNull();
  });
});

describe("what a model has cost here", () => {
  beforeEach(() => localStorage.clear());
  it("adds tool rounds into one reply and keeps accounts apart", () => {
    recordSpend("u1", "m", "t1", { inputTokens: 100, outputTokens: 10, costUsd: 0.01 });
    recordSpend("u1", "m", "t1", { inputTokens: 200, outputTokens: 20, costUsd: 0.02 });
    recordSpend("u1", "m", "t2", { inputTokens: 300, outputTokens: 30, costUsd: 0.03 });
    expect(readSpend("u1").m).toMatchObject({ replies: 2, inTok: 600, outTok: 60 });
    expect(readSpend("u1").m.usd).toBeCloseTo(0.06);
    expect(readSpend("u2")).toEqual({});
  });
  it("only averages once there are three replies", () => {
    for (const t of ["1", "2"]) recordSpend("u", "m", t, { inputTokens: 90, outputTokens: 9 });
    expect(averageReply(readSpend("u"))).toBeNull();
    recordSpend("u", "n", "3", { inputTokens: 120, outputTokens: 12 });
    expect(averageReply(readSpend("u"))).toEqual({ inTok: 100, outTok: 10, replies: 3 });
  });
});

describe("words", () => {
  it("says ages and token counts plainly", () => {
    const now = Date.UTC(2026, 11, 25);
    const back = (d: number) => now / 1000 - d * 86_400;
    expect([ago(back(0), now), ago(back(1), now), ago(back(4), now), ago(back(21), now), ago(back(90), now), ago(back(800), now)])
      .toEqual(["today", "yesterday", "4 days ago", "3 weeks ago", "3 months ago", "2.2 years ago"]);
    expect([tokens(11.5e12), tokens(250e9), tokens(12_000)]).toEqual(["11.5T", "250B", "12K"]);
  });
});

describe("an id typed in full", () => {
  it.each(["openai/gpt-6:nitro", "z-ai/glm-5.3", " acme/open:free "])("%s", (q) => expect(typedModelId(q)).toBe(q.trim()));
  it.each(["claude haiku", "claude", "acme/big:batch", "openai/text-embedding-3-small", "https://x.com/a", "a/b/c"])("not %s", (q) => expect(typedModelId(q)).toBeNull());
});
