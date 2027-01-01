// Vercel AI Gateway's model list: one public request, no key, CORS open.
// Kept free of app imports because the adapter reads prices from here.
//
// Its field names are not OpenRouter's, and its batch-only ids end in "-batch"
// while being listed like any live model at half the price, so they go here,
// at the door.

export interface VercelTier { min: number; cost: number }
export interface VercelRow {
  id: string; name: string; description: string; released: number; context: number; maxOutput: number;
  tags: string[]; inputs: string[]; knowledge?: string; openWeights?: boolean;
  /** USD per token. Absent for the router, which has no price of its own. */
  price?: { input: number; output: number; cacheRead: number | null; cacheWrite: number | null; inputTiers: VercelTier[]; outputTiers: VercelTier[] };
}

export const VERCEL_API = "https://ai-gateway.vercel.sh/v1";
const BUCKET = "vercel_catalog_v1"; // not "or_catalog_*": cachedOrToolSupport sweeps that prefix
const TTL_MS = 60 * 60 * 1000;

/* eslint-disable @typescript-eslint/no-explicit-any */
const num = (v: unknown): number | null => {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const tiers = (v: unknown): VercelTier[] =>
  (Array.isArray(v) ? v : []).map((t: any) => ({ min: num(t?.min) ?? 0, cost: num(t?.cost) ?? NaN })).filter((t) => t.min > 0 && Number.isFinite(t.cost));

export function toVercelRows(rows: any[]): VercelRow[] {
  return rows
    .filter((m) => m?.type === "language" && typeof m.id === "string" && !/-batch$/i.test(m.id)
      && (!Array.isArray(m.modalities?.output) || m.modalities.output.includes("text")))
    .map((m) => {
      const input = num(m.pricing?.input), output = num(m.pricing?.output);
      return {
        id: m.id, name: String(m.name || m.id), description: String(m.description || "").slice(0, 400),
        released: Number(m.released) || 0, context: Number(m.context_window) || 0, maxOutput: Number(m.max_tokens) || 0,
        tags: Array.isArray(m.tags) ? m.tags : [], inputs: Array.isArray(m.modalities?.input) ? m.modalities.input : ["text"],
        knowledge: m.knowledge || undefined, openWeights: m.tags?.includes("open-weights") || undefined,
        price: input !== null && output !== null ? {
          input, output, cacheRead: num(m.pricing.input_cache_read), cacheWrite: num(m.pricing.input_cache_write),
          inputTiers: tiers(m.pricing.input_tiers), outputTiers: tiers(m.pricing.output_tiers),
        } : undefined,
      };
    });
}

export interface VercelCatalog { rows: VercelRow[]; at: number; stale: boolean }
let memory: VercelCatalog | null = null;
let inflight: Promise<VercelCatalog> | null = null;

/** What is already on this device, however old. Never touches the network. */
export function cachedVercelCatalog(): VercelCatalog | null {
  if (memory) return memory;
  try {
    const b = JSON.parse(localStorage.getItem(BUCKET) || "null");
    if (b && Array.isArray(b.rows) && b.rows.length) memory = { rows: b.rows, at: b.t, stale: Date.now() - b.t >= TTL_MS };
  } catch { /* asked again */ }
  return memory;
}

export function fetchVercelCatalog(force = false): Promise<VercelCatalog> {
  const have = cachedVercelCatalog();
  if (!force && have && Date.now() - have.at < TTL_MS) return Promise.resolve(have);
  return (inflight ??= (async () => {
    try {
      const res = await fetch(`${VERCEL_API}/models`);
      if (!res.ok) throw new Error(`Vercel's model list didn't load (${res.status})`);
      const rows = toVercelRows((await res.json())?.data || []);
      if (!rows.length) throw new Error("Vercel's model list came back empty");
      memory = { rows, at: Date.now(), stale: false };
      try { localStorage.setItem(BUCKET, JSON.stringify({ t: memory.at, rows })); } catch { /* full: uncached */ }
      return memory;
    } catch (e) {
      if (have) return { ...have, stale: true };
      throw e;
    } finally { inflight = null; }
  })());
}

/** A model's row, by Vercel's own id. Undefined = nobody has said. */
export const vercelRow = (localId: string): VercelRow | undefined => cachedVercelCatalog()?.rows.find((m) => m.id === localId);

const tierCost = (base: number, list: VercelTier[], tokens: number) =>
  list.filter((t) => tokens >= t.min).sort((a, b) => b.min - a.min)[0]?.cost ?? base;

/** What a request cost by the price list, for when the reply doesn't say. */
export function listCost(localId: string, u: { inputTokens?: number; outputTokens?: number; cachedTokens?: number; cacheWriteTokens?: number }): number | undefined {
  const p = vercelRow(localId)?.price;
  if (!p || u.inputTokens === undefined || u.outputTokens === undefined) return undefined;
  const read = Math.min(u.cachedTokens ?? 0, u.inputTokens), written = Math.min(u.cacheWriteTokens ?? 0, u.inputTokens - read);
  const input = tierCost(p.input, p.inputTiers, u.inputTokens);
  return (u.inputTokens - read - written) * input + read * (p.cacheRead ?? input) + written * (p.cacheWrite ?? input)
    + u.outputTokens * tierCost(p.output, p.outputTiers, u.inputTokens);
}
