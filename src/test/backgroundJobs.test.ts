// Background jobs on free models: which ones are chosen, what a refusal
// means, and what happens to a job nobody can answer.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { asCompletion, geminiCandidates, isFree, jsonIn, keepBest, nvidiaCandidates, openrouterCandidates, pickPrompt, plainBody, readPick, restAfter, waitMinutes } from "../../supabase/functions/_shared/house-pick";
import { BACKGROUND_JOBS, jobById } from "../../supabase/functions/_shared/background-jobs";
import { again, againFor, nextTry } from "@/lib/background/again";
import { _setBackground, forJob, isWaiting, modelFor, WaitingError } from "@/lib/background/house";
import { providerConfigured, resolveModel, allProviders } from "@/lib/providers/registry";
import { ProviderError } from "@/lib/providers/types";
import { arePlainChapters } from "@/lib/plainChapters";
import { readJudge } from "@/lib/gifJudge";
import { ago, modelNow } from "@/components/AdminBackground";

const row = (id: string, score: number | null, over: Record<string, unknown> = {}) => ({
  id, name: `Maker: ${id} (free)`, context_length: 131_072, pricing: { prompt: "0", completion: "0" },
  architecture: { input_modalities: ["text"], output_modalities: ["text"] },
  ...(score === null ? {} : { benchmarks: { artificial_analysis: { intelligence_index: score } } }), ...over,
});
const sees = { architecture: { input_modalities: ["text", "image"], output_modalities: ["text"] } };
const now = Date.parse("2027-01-02T12:00:00Z");

describe("choosing the free models", () => {
  it("keeps only free ones that can do the work, smartest first", () => {
    const got = openrouterCandidates([
      row("a/small:free", 20), row("b/big:free", 55), row("c/unknown:free", null),
      row("d/paid", 90, { pricing: { prompt: "0.000001", completion: "0" } }),
      row("e/not-really:free", 80, { pricing: { prompt: "0.000001", completion: "0" } }),
      row("f/tiny:free", 70, { context_length: 8_000 }),
      row("g/llama-guard:free", 70), row("h/draws:free", 70, { architecture: { output_modalities: ["image", "text"] } }),
      row("i/leaving:free", 70, { expiration_date: "2027-01-03" }),
    ], now);
    expect(got.map((c) => c.model)).toEqual(["b/big:free", "a/small:free", "c/unknown:free"]);
    expect(got[0].label).toBe("Maker: b/big:free");
  });
  it("never lets a paid id through, whoever picked it", () => {
    expect(isFree("openrouter", "anthropic/claude-sonnet-5")).toBe(false);
    expect(isFree("openrouter", "openrouter/auto")).toBe(false);
    expect(isFree("openrouter", "a/b:free/../c")).toBe(false);
    expect(isFree("openrouter", "a/b:free")).toBe(true);
    expect(isFree("openrouter", "openrouter/free")).toBe(true);
  });
  it("takes only ids from the list out of the picker's answer", () => {
    const list = openrouterCandidates([row("a/one:free", 5), row("b/two:free", 9)], now);
    expect(readPick('Here: ["a/one:free", "evil/paid", "a/one:free", 7]', list)).toEqual(["a/one:free"]);
    expect(readPick("no idea", list)).toEqual([]);
    expect(pickPrompt(list).user).toContain("b/two:free | Maker: b/two:free | score 9");
  });
  it("follows the picker, and keeps a couple that can see", () => {
    const list = openrouterCandidates([...Array.from({ length: 9 }, (_, i) => row(`x/m${i}:free`, 90 - i)), row("y/eyes:free", 10, sees), row("y/eyes2:free", 9, sees)], now);
    const kept = keepBest(list, ["x/m4:free"]);
    expect(kept[0].model).toBe("x/m4:free");
    expect(kept[1].model).toBe("x/m0:free");
    expect(kept.filter((c) => c.vision)).toHaveLength(2);
  });
  it("Gemini: Flash only, newest first", () => {
    expect(geminiCandidates([{ name: "models/gemini-3-flash-preview" }, { name: "models/gemini-3.5-flash-lite" }, { name: "models/gemini-3.5-flash" }, { name: "models/gemini-3.5-pro" }, { name: "models/gemini-3.5-flash-image" }]).map((c) => c.model))
      .toEqual(["gemini-3.5-flash", "gemini-3.5-flash-lite", "gemini-3-flash-preview"]);
  });
  it("NVIDIA: the good ones it still serves", () => {
    expect(nvidiaCandidates([{ id: "meta/llama-3.3-70b-instruct" }, { id: "x/other" }]).map((c) => c.model)).toEqual(["meta/llama-3.3-70b-instruct"]);
  });
});

describe("when one refuses", () => {
  const at = new Date(now);
  it("rests the model for a busy minute, and the company for a used-up day", () => {
    expect(restAfter(429, "slow down", at)).toEqual({ seconds: 90, all: false });
    const day = restAfter(429, "Rate limit exceeded: free-models-per-day", at);
    expect(day.all).toBe(true);
    expect(day.seconds).toBe(12 * 3600 + 300);
    expect(restAfter(402, "", at).all).toBe(true);
    expect(restAfter(404, "", at)).toEqual({ seconds: 6 * 3600, all: false });
  });
  it("Gemini's quota is per model, so only that one rests", () => {
    expect(restAfter(429, "You exceeded your current quota, GenerateRequestsPerDayPerProject", at).all).toBe(false);
  });
  it("waits longer each time, an hour at most", () => {
    expect([1, 2, 3, 4, 5, 9].map(waitMinutes)).toEqual([5, 10, 20, 40, 60, 60]);
    expect(nextTry(1)).toBe(6 * 60_000);
  });
});

describe("the shapes in between", () => {
  it("finds the JSON in a chatty, thinking answer", () => {
    expect(jsonIn('<think>{"no":1}</think>Sure!\n```json\n{"a":[1]}\n```')).toEqual({ a: [1] });
    expect(jsonIn('["x"]')).toEqual(["x"]);
    expect(jsonIn("nothing here")).toBeNull();
  });
  it("turns a forced tool call into plain JSON and back", () => {
    const b = plainBody({ messages: [{ role: "user", content: "hi" }], tools: [{ function: { name: "write_hooks", parameters: { type: "object" } } }] });
    expect(b.tool).toBe("write_hooks");
    expect(b.messages.at(-1).content).toContain('{"type":"object"}');
    const call = asCompletion('{"hooks":[]}', "m", b.tool).choices[0].message as { tool_calls: { function: { name: string; arguments: string } }[] };
    expect(call.tool_calls[0].function).toEqual({ name: "write_hooks", arguments: '{"hooks":[]}' });
  });
});

describe("the list of jobs", () => {
  it("says what each does and why, once", () => {
    expect(new Set(BACKGROUND_JOBS.map((j) => j.id)).size).toBe(BACKGROUND_JOBS.length);
    for (const j of BACKGROUND_JOBS) { expect(j.what.length).toBeGreaterThan(15); expect(j.why.length).toBeGreaterThan(15); }
    expect(jobById("gists")?.app).toBe(true);
    expect(jobById("chapters")?.app).toBeUndefined();
  });
  it("shows the model it would get this minute", () => {
    const m = (model: string, over: object = {}) => ({ provider: "openrouter" as const, model, label: "", rank: 0, score: null, vision: false, resting_until: null, last_ok_at: null, last_error: null, ...over });
    const list = [m("a", { resting_until: new Date(now + 60_000).toISOString() }), m("b"), m("c", { vision: true })];
    expect(modelNow(jobById("gists")!, list, now)?.model).toBe("b");
    expect(modelNow(jobById("figures")!, list, now)?.model).toBe("c");
    expect(ago(new Date(now - 7_200_000).toISOString(), now)).toBe("2 hours ago");
    expect(ago(new Date(now + 300_000).toISOString(), now)).toBe("in 5 minutes");
  });
});

describe("in the app", () => {
  beforeEach(() => { localStorage.clear(); _setBackground(false); againFor(null); });
  it("uses the person's own model until it is switched on", () => {
    expect(modelFor("gists", "x/y")).toBe("x/y");
    _setBackground(true);
    expect(modelFor("gists", "x/y")).toBe("house:gists");
    expect(forJob("summary", { model: "", keys: {} })).toEqual({ model: "house:summary", keys: {} });
    expect(resolveModel("house:gists")).toMatchObject({ provider: "house", localId: "gists" });
    expect(providerConfigured("house", {})).toBe(true);
    expect(allProviders()).not.toContain("house");
  });
  it("tells waiting from failing, also through another error", () => {
    expect(isWaiting(new WaitingError())).toBe(true);
    expect(isWaiting(new Error("Summary failed", { cause: new WaitingError() }))).toBe(true);
    expect(isWaiting(new ProviderError("house", "upstream", 502, "x"))).toBe(false);
  });
  it("remembers what waits, across a restart and per account", () => {
    againFor("u1");
    again.note("chapters", "b1", now);
    expect(again.due(now)).toEqual([]);
    againFor("u2");
    expect(again.all()).toEqual([]);
    againFor("u1");
    expect(again.due(now + 6 * 60_000)).toHaveLength(1);
    again.note("chapters", "b1", now + 6 * 60_000);
    expect(again.all()[0]).toMatchObject({ tries: 2, since: now, at: now + 6 * 60_000 + 11 * 60_000 });
    again.done("chapters", "b1");
    againFor(null); againFor("u1");
    expect(again.all()).toEqual([]);
  });
  it("gives up after two weeks", () => {
    againFor("u1");
    again.note("tags", "b1", now);
    again.note("tags", "b1", now + 15 * 86_400_000);
    expect(again.all()).toEqual([]);
  });
  it("only replaces the plain blocks a first book starts with", () => {
    expect(arePlainChapters([{ name: "Pages 1–20" }, { name: "Pages 21–40" }])).toBe(true);
    expect(arePlainChapters([{ name: "Pages 1–20" }, { name: "The Whale" }])).toBe(false);
  });
  it("reads a GIF judge's answer, and takes anything odd as a no", () => {
    expect(readJudge('{"gif":"happy dance"}')).toBe("happy dance");
    for (const t of ['{"gif":null}', '{"gif":"none"}', "yes!", '{"gif":"<script>"}', '{"gif":"https://x.y"}']) expect(readJudge(t)).toBeNull();
  });
});

describe("a catalog run with nobody free", () => {
  it("waits instead of failing, and is tried again", async () => {
    vi.resetModules();
    const { WaitingError: W, _setBackground: setOn } = await import("@/lib/background/house");
    setOn(true);
    vi.doMock("@/lib/chapterGists", () => ({ acquireGistRun: () => true, releaseGistRun: () => {}, isGistRunActive: () => false, generateBookGists: async () => ({ written: { c1: "line" }, failed: 1, rejected: 0, skipped: 0, waiting: true }) }));
    vi.doMock("@/lib/bookSummary", () => ({ acquireSummaryRun: () => true, releaseSummaryRun: () => {}, SUMMARY_MIGRATION_MESSAGE: "x", generateBookSummary: async () => { throw new W(); } }));
    const { catalogJobs } = await import("@/lib/catalogJobs");
    const a = await import("@/lib/background/again");
    a.againFor("u9");
    const onGists = vi.fn();
    catalogJobs.enqueue({ bookId: "b1", getBook: () => ({ id: "b1", title: "T", chapters: [{ id: "c1", name: "One" }] }) as never, settings: { model: "", keys: {} }, onGists, onSummary: vi.fn() });
    await vi.waitFor(() => expect(catalogJobs.get("b1")?.status).toBe("waiting"));
    expect(onGists).toHaveBeenCalledWith({ c1: "line" }); // what was written is kept
    expect(a.again.all()).toHaveLength(1);
  });
});
