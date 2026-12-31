// The model market: every chat model OpenRouter serves, in one ranked list,
// with what each costs, when it came out and how it scores.
//
// One public request (`sort=top-weekly`, no key, CORS open) answers almost all
// of it: the ORDER is the weekly usage ranking behind openrouter.ai/rankings,
// and each row carries price, release date and benchmark scores. Only the
// 30-day usage history needs the reader's own key (openrouterAccount.ts).
//
// The raw answer is ~1 MB, so rows are slimmed before they are stored. The
// bucket keeps openrouterCatalog's prefix and `supported_parameters`, so
// cachedOrToolSupport can read it too.

import { isBatchOnlyModel, isEmbeddingModel } from "@/lib/utils";
import { modelProvider, localModelId, namespacedId } from "@/lib/providers/registry";
import type { ProviderId } from "@/lib/providers/types";
import { fetchNvidiaCatalog } from "@/lib/nvidiaCatalog";
import { fetchGeminiCatalog } from "@/lib/geminiCatalog";

export interface PriceTier {
  /** Applies once a prompt is longer than this many tokens. */
  minPromptTokens: number;
  promptUsd: number;
  completionUsd: number;
}

/** One model as the picker shows it. Every price is USD per TOKEN. */
export interface MarketModel {
  /** The id the app stores and sends (provider prefix included). */
  id: string;
  provider: ProviderId;
  name: string;
  maker: string;
  description: string;
  /** Unix seconds OpenRouter listed it — 0 when unknown. */
  released: number;
  /** Place in this week's usage ranking, 1 = most used. Null = not ranked. */
  rank: number | null;
  /** null = the provider does not publish one; "varies" = a router. */
  price: { prompt: number; completion: number; cacheRead: number | null; tiers: PriceTier[] } | "varies" | null;
  free: boolean;
  context: number;
  maxOutput: number | null;
  tools: boolean | null;
  vision: boolean;
  files: boolean;
  audio: boolean;
  reasoning: boolean;
  openWeights: boolean;
  /** ISO date the model is due to be switched off. */
  retires: string | null;
  knowledgeCutoff: string | null;
  /** Artificial Analysis indexes, 0–100, only the ones it was scored on. */
  scores: Array<{ label: string; value: number }>;
  intelligence: number | null;
  /** The dated slug usage history is keyed on. */
  slug: string | null;
  /** "free", "tee"… — the part after the colon, when there is one. */
  variant: string | null;
  note?: string;
}

const API = "https://openrouter.ai/api/v1";
const BUCKET = "or_catalog_market_v1";
const TTL_MS = 60 * 60 * 1000;
const KEEP_PARAMS = new Set(["tools", "reasoning", "structured_outputs"]);

const SCORE_LABELS: Array<[string, string]> = [
  ["intelligence_index", "Overall intelligence"],
  ["healthcare_and_medical_index", "Health & medicine"],
  ["legal_index", "Law"],
  ["finance_and_accounting_index", "Finance"],
  ["economics_index", "Economics"],
  ["strategy_and_ops_index", "Strategy"],
  ["engineering_index", "Engineering"],
  ["multilingual_index", "Languages"],
  ["coding_agent_index", "Coding"],
];

/* eslint-disable @typescript-eslint/no-explicit-any */
const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : parseFloat(String(v ?? ""));
  return Number.isFinite(n) ? n : NaN;
};

export const baseId = (id: string): string => /^([^:]+):[^:/]+$/.exec(id)?.[1] ?? id;

/** Keeps only what the picker reads, so ~490 rows fit in localStorage. */
export function slimRow(m: any): any {
  const p = m?.pricing ?? {};
  return {
    id: m.id,
    name: m.name,
    canonical_slug: m.canonical_slug,
    description: String(m.description || "").slice(0, 400),
    created: m.created,
    context_length: m.context_length,
    pricing: { prompt: p.prompt, completion: p.completion, input_cache_read: p.input_cache_read, overrides: p.overrides },
    architecture: { input_modalities: m.architecture?.input_modalities, output_modalities: m.architecture?.output_modalities },
    top_provider: { max_completion_tokens: m.top_provider?.max_completion_tokens },
    supported_parameters: Array.isArray(m.supported_parameters)
      ? m.supported_parameters.filter((s: string) => KEEP_PARAMS.has(s))
      : undefined,
    is_open_weight: m.is_open_weight || undefined,
    expiration_date: m.expiration_date || undefined,
    knowledge_cutoff: m.knowledge_cutoff || undefined,
    endpoints: m.endpoints,
    benchmarks: m.benchmarks?.artificial_analysis
      ? { artificial_analysis: Object.fromEntries(Object.entries(m.benchmarks.artificial_analysis).filter(([, v]) => v !== null)) }
      : undefined,
  };
}

/** Rows in OpenRouter's weekly-usage order → the picker's models, ranked.
 *
 *  Left out: `:batch` ids (they only answer the batch API), `~…-latest`
 *  aliases (the same model twice), embeddings, and anything that cannot answer
 *  a chat request. Variants of one model (`:free`, `:tee`) share its place, so
 *  a rank counts models and not listings. */
export function toMarket(rows: any[]): MarketModel[] {
  const out: MarketModel[] = [];
  const places = new Map<string, number>();
  for (const m of rows) {
    const id = String(m?.id || "");
    if (!id || id.startsWith("~") || isBatchOnlyModel(id) || isEmbeddingModel(id)) continue;
    if (Array.isArray(m.endpoints) && !m.endpoints.includes("/api/v1/chat/completions")) continue;
    const prompt = num(m.pricing?.prompt);
    const completion = num(m.pricing?.completion);
    const varies = prompt < 0 || completion < 0;
    const base = baseId(id);
    if (!varies && !places.has(base)) places.set(base, places.size + 1);
    const [maker, ...rest] = String(m.name || id).split(": ");
    const hasMaker = rest.length > 0;
    const inputs: string[] = m.architecture?.input_modalities || [];
    const params: string[] | null = Array.isArray(m.supported_parameters) ? m.supported_parameters : null;
    const aa = m.benchmarks?.artificial_analysis || {};
    const priced = Number.isFinite(prompt) && Number.isFinite(completion);
    const cacheRead = num(m.pricing?.input_cache_read);
    out.push({
      id,
      provider: "openrouter",
      name: hasMaker ? rest.join(": ") : String(m.name || id),
      maker: hasMaker ? maker : id.split("/")[0],
      description: String(m.description || "").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"),
      released: Number(m.created) || 0,
      rank: varies ? null : places.get(base) ?? null,
      price: varies ? "varies" : priced
        ? {
            prompt, completion,
            cacheRead: Number.isFinite(cacheRead) ? cacheRead : null,
            tiers: (Array.isArray(m.pricing?.overrides) ? m.pricing.overrides : [])
              .filter((o: any) => Number(o?.min_prompt_tokens) > 0)
              .map((o: any) => ({
                minPromptTokens: Number(o.min_prompt_tokens),
                promptUsd: Number.isFinite(num(o.prompt)) ? num(o.prompt) : prompt,
                completionUsd: Number.isFinite(num(o.completion)) ? num(o.completion) : completion,
              })),
          }
        : null,
      free: priced && prompt === 0 && completion === 0,
      context: Number(m.context_length) || 0,
      maxOutput: Number(m.top_provider?.max_completion_tokens) || null,
      tools: params ? params.includes("tools") : null,
      vision: inputs.includes("image"),
      files: inputs.includes("file"),
      audio: inputs.includes("audio"),
      reasoning: !!params?.includes("reasoning"),
      openWeights: !!m.is_open_weight,
      retires: m.expiration_date || null,
      knowledgeCutoff: m.knowledge_cutoff || null,
      scores: SCORE_LABELS.filter(([k]) => typeof aa[k] === "number").map(([k, label]) => ({ label, value: aa[k] as number })),
      intelligence: typeof aa.intelligence_index === "number" ? aa.intelligence_index : null,
      slug: m.canonical_slug || null,
      variant: id === base ? null : id.slice(base.length + 1),
    });
  }
  return out;
}

export interface Market { models: MarketModel[]; at: number; stale: boolean }

let memory: Market | null = null;
let inflight: Promise<Market> | null = null;

function readBucket(): { t: number; data: any[] } | null {
  try {
    const raw = JSON.parse(localStorage.getItem(BUCKET) || "null");
    return raw && Array.isArray(raw.data) && raw.data.length ? raw : null;
  } catch { return null; }
}

/** What is already on this device, however old. Never touches the network. */
export function cachedMarket(): Market | null {
  if (memory) return memory;
  const b = readBucket();
  if (!b) return null;
  memory = { models: toMarket(b.data), at: b.t, stale: Date.now() - b.t >= TTL_MS };
  return memory;
}

export async function fetchMarket(force = false): Promise<Market> {
  const have = cachedMarket();
  if (!force && have && Date.now() - have.at < TTL_MS) return have;
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      let res = await fetch(`${API}/models?sort=top-weekly`);
      // The documented name for the same ordering.
      if (res.status === 400) res = await fetch(`${API}/models?sort=most-popular`);
      if (!res.ok) throw new Error(`OpenRouter's model list didn't load (${res.status})`);
      const rows = ((await res.json())?.data || []) as any[];
      if (!rows.length) throw new Error("OpenRouter's model list came back empty");
      const slim = rows.map(slimRow);
      const at = Date.now();
      try { localStorage.setItem(BUCKET, JSON.stringify({ t: at, data: slim })); } catch { /* full: uncached */ }
      memory = { models: toMarket(slim), at, stale: false };
      return memory;
    } catch (e) {
      // Prices from earlier today beat an empty screen; the picker says so.
      if (have) return { ...have, stale: true };
      throw e;
    } finally { inflight = null; }
  })();
  return inflight;
}

const categoryOrder = new Map<string, string[]>();
/** Ids OpenRouter's readers use most for one kind of work, best first. */
export async function fetchCategory(category: string): Promise<string[]> {
  const hit = categoryOrder.get(category);
  if (hit) return hit;
  const res = await fetch(`${API}/models?category=${encodeURIComponent(category)}&sort=top-weekly`);
  if (!res.ok) throw new Error(`Couldn't load that category (${res.status})`);
  const ids = (((await res.json())?.data || []) as any[]).map((m) => String(m.id));
  categoryOrder.set(category, ids);
  return ids;
}

export interface Host { name: string; prompt: number; completion: number; uptime: number | null }
const hostsCache = new Map<string, Host[]>();
/** The companies that actually run the model, cheapest first. */
export async function fetchHosts(id: string): Promise<Host[]> {
  const base = baseId(id);
  const hit = hostsCache.get(id);
  if (hit) return hit;
  const res = await fetch(`${API}/models/${base}/endpoints`);
  if (!res.ok) throw new Error(String(res.status));
  const eps = ((await res.json())?.data?.endpoints || []) as any[];
  const byName = new Map<string, Host>();
  for (const e of eps) {
    const h: Host = {
      name: String(e.provider_name || "Unknown"),
      prompt: num(e.pricing?.prompt), completion: num(e.pricing?.completion),
      uptime: typeof e.uptime_last_1d === "number" ? e.uptime_last_1d : null,
    };
    if (!Number.isFinite(h.prompt)) continue;
    const prev = byName.get(h.name);
    if (!prev || h.prompt + h.completion < prev.prompt + prev.completion) byName.set(h.name, h);
  }
  const list = [...byName.values()].sort((a, b) => a.prompt + a.completion - (b.prompt + b.completion));
  hostsCache.set(id, list);
  return list;
}

const bare = (id: string, provider: ProviderId, name: string): MarketModel => ({
  id, provider, name, maker: "", description: "", released: 0, rank: null, price: null, free: false,
  context: 0, maxOutput: null, tools: null, vision: false, files: false, audio: false, reasoning: false,
  openWeights: false, retires: null, knowledgeCutoff: null, scores: [], intelligence: null, slug: null, variant: null,
});

export async function fetchNvidiaMarket(): Promise<MarketModel[]> {
  return (await fetchNvidiaCatalog()).map((m) => ({
    ...bare(namespacedId("nvidia", m.localId), "nvidia", m.label),
    maker: m.localId.split("/")[0], free: true, context: m.contextLength || 0,
    tools: m.caps.tools, vision: m.caps.vision, reasoning: m.caps.reasoning, note: m.note,
  }));
}

export async function fetchGeminiMarket(key: string): Promise<MarketModel[]> {
  return (await fetchGeminiCatalog(key)).map((m) => ({
    ...bare(namespacedId("gemini", m.localId), "gemini", m.label),
    maker: "Google", free: m.freeTier, context: m.contextLength || 0,
    tools: m.caps.tools, vision: m.caps.vision, note: m.note,
  }));
}

/** A saved id as a market row — a bare one when no list knows it. */
export function resolveSaved(id: string, lists: MarketModel[][]): MarketModel {
  for (const l of lists) { const hit = l.find((m) => m.id === id); if (hit) return hit; }
  const p = modelProvider(id);
  const local = localModelId(id);
  return { ...bare(id, p, local.split("/").pop() || local), maker: local.includes("/") ? local.split("/")[0] : "", free: p === "nvidia" || p === "starter" };
}

/** Something typed that is an OpenRouter id in full ("maker/model:nitro"),
 *  so it can be saved even when the list doesn't carry it. */
export function typedModelId(q: string): string | null {
  const id = q.trim();
  return /^[a-z0-9][\w.-]*\/[\w.-]+(?::[\w-]+)?$/i.test(id) && !isBatchOnlyModel(id) && !isEmbeddingModel(id) ? id : null;
}

// ── Finding ────────────────────────────────────────────────────────────────

export type MarketSort = "used" | "smart" | "new" | "cheap";
export interface MarketFilter { q?: string; free?: boolean; vision?: boolean; tools?: boolean }

/** What one average exchange costs; the sort key for "cheapest". */
const blended = (m: MarketModel): number =>
  m.price && m.price !== "varies" ? m.price.prompt * TYPICAL.inTok + m.price.completion * TYPICAL.outTok : Infinity;

export function findModels(models: MarketModel[], sort: MarketSort, f: MarketFilter = {}): MarketModel[] {
  const words = (f.q || "").toLowerCase().split(/\s+/).filter(Boolean);
  const list = models.filter((m) => {
    if (f.free && !m.free) return false;
    if (f.vision && !m.vision) return false;
    if (f.tools && m.tools === false) return false;
    // Variants other than :free are for people who know to ask for them.
    if (m.variant && m.variant !== "free" && words.length === 0) return false;
    if (words.length) {
      const hay = `${m.name} ${m.maker} ${m.id}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    }
    return true;
  });
  const by: Record<MarketSort, (a: MarketModel, b: MarketModel) => number> = {
    used: (a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9),
    smart: (a, b) => (b.intelligence ?? -1) - (a.intelligence ?? -1) || (a.rank ?? 1e9) - (b.rank ?? 1e9),
    new: (a, b) => b.released - a.released,
    // A free model is not "cheap", it is limited; the Free filter finds those.
    cheap: (a, b) => Number(a.free) - Number(b.free) || blended(a) - blended(b),
  };
  return sort === "smart" ? list.filter((m) => m.intelligence !== null).sort(by.smart) : list.slice().sort(by[sort]);
}

// ── Money ──────────────────────────────────────────────────────────────────

/** A Chat turn before this device has any of its own to average: the tools,
 *  the notes and the book pages make the question long; the answer is short. */
export const TYPICAL = { inTok: 12_000, outTok: 500 } as const;

export function replyCost(m: MarketModel, basis: { inTok: number; outTok: number } = TYPICAL): number | null {
  if (m.free) return 0;
  if (!m.price || m.price === "varies") return null;
  const tier = m.price.tiers.filter((t) => basis.inTok >= t.minPromptTokens).sort((a, b) => b.minPromptTokens - a.minPromptTokens)[0];
  return basis.inTok * (tier?.promptUsd ?? m.price.prompt) + basis.outTok * (tier?.completionUsd ?? m.price.completion);
}

/** USD for people: "$4", "$0.35", "$0.0042", "less than $0.0001". */
export function usd(n: number): string {
  if (n === 0) return "$0";
  if (n < 0.0001) return "less than $0.0001";
  if (n < 0.01) return `$${n.toFixed(4).replace(/0+$/, "")}`;
  if (n < 1) return `$${n.toFixed(3).replace(/0$/, "")}`;
  return `$${n.toFixed(2).replace(/\.00$/, "")}`;
}

export const perMillion = (perToken: number): string => usd(Math.round(perToken * 1e6 * 1e6) / 1e6);

export function priceLine(m: MarketModel): string {
  if (m.free) return "Free";
  if (m.price === "varies") return "Price varies";
  if (!m.price) return "Price not listed";
  return `${perMillion(m.price.prompt)} in · ${perMillion(m.price.completion)} out`;
}

/** "About 3× cheaper than Claude Opus 5.6", or null when it isn't worth saying. */
export function compareCost(a: MarketModel, b: MarketModel, basis = TYPICAL as { inTok: number; outTok: number }): string | null {
  if (a.id === b.id) return null;
  const x = replyCost(a, basis), y = replyCost(b, basis);
  if (x === null || y === null) return null;
  if (x === 0 && y === 0) return null;
  if (x === 0) return `Free, where ${b.name} costs ${usd(y)} a reply`;
  if (y === 0) return `${b.name} is free`;
  const r = x > y ? x / y : y / x;
  if (r < 1.15) return `About the same price as ${b.name}`;
  const times = r >= 10 ? Math.round(r).toLocaleString("en-US") : r.toFixed(1).replace(/\.0$/, "");
  return `About ${times}× ${x > y ? "the price of" : "cheaper than"} ${b.name}`;
}

// ── Dates ──────────────────────────────────────────────────────────────────

export const ageDays = (released: number, now = Date.now()): number => Math.max(0, Math.floor((now / 1000 - released) / 86_400));

export const fullDate = (unix: number): string =>
  new Date(unix * 1000).toLocaleDateString("en-US", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function ago(unix: number, now = Date.now()): string {
  const d = ageDays(unix, now);
  if (d === 0) return "today";
  if (d === 1) return "yesterday";
  if (d < 14) return `${d} days ago`;
  if (d < 60) return `${Math.round(d / 7)} weeks ago`;
  if (d < 548) return `${Math.round(d / 30.4)} months ago`;
  return `${(d / 365).toFixed(1).replace(/\.0$/, "")} years ago`;
}

export const isNew = (m: MarketModel, now = Date.now()): boolean => m.released > 0 && ageDays(m.released, now) <= 14;

export function tokens(n: number): string {
  const f = (v: number, u: string) => `${v >= 100 ? Math.round(v) : v.toFixed(1).replace(/\.0$/, "")}${u}`;
  if (n >= 1e12) return f(n / 1e12, "T");
  if (n >= 1e9) return f(n / 1e9, "B");
  if (n >= 1e6) return f(n / 1e6, "M");
  if (n >= 1e3) return f(n / 1e3, "K");
  return String(n);
}
