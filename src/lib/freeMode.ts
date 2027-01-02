// Free mode: when the OpenRouter account has no money, answer on the best
// free model there is, best first, and go back the moment money is back.
//
// How an empty account shows (OpenRouter docs, "API rate limits", read Jan 1
// 2027):
//   - A paid model answers 402. So does a FREE one when the balance is below
//     zero: "A negative account balance causes 402 errors, including for free
//     models."
//   - With no credit bought, :free models allow 20 a minute and 50 a day;
//     with $10 ever bought, 1,000 a day. A used-up day answers 429.
//   - GET /key carries the per-key cap left and free_model_daily_requests;
//     GET /credits carries the account balance (total_credits - total_usage),
//     for keys allowed to read it.
// So the state is read two ways: up front from the account (a background
// check, at most every five minutes), and from the refusals themselves, which
// are the truth either way.
//
// The ladder is built fresh each time from what this device knows: the
// OpenRouter model list (modelMarket, which carries Artificial Analysis'
// intelligence index), the Gemini and NVIDIA lists, and the keys saved. Free
// models come and go every week, so nothing here names one.

import { fetchAccount } from "@/lib/openrouterAccount";
import { baseId, cachedMarket, fetchMarket, type MarketModel } from "@/lib/modelMarket";
import { GEMINI_FEATURED, fetchGeminiCatalog, type GeminiModelInfo } from "@/lib/geminiCatalog";
import { NVIDIA_FEATURED } from "@/lib/nvidiaCatalog";
import { STARTER_MODEL_ID, localModelId, modelProvider, namespacedId } from "@/lib/providers/registry";
import { starterUsable } from "@/lib/starter";

export interface FreeKeys { apiKey?: string; geminiApiKey?: string; vercelApiKey?: string; nvidiaKeyLast4?: string }
export interface FreeNeeds {
  /** The turn offers tools: a model that can't call them is no use. */
  tools?: boolean;
  /** The turn carries a picture. */
  images?: boolean;
  /** Spoken: a model that thinks before it talks leaves a long silence. */
  voice?: boolean;
}
export type FreeWhy = "no-credit" | "in-debt";

export interface FreeState {
  on: boolean;
  why: FreeWhy | null;
  /** OpenRouter's own :free models still answer (balance not below zero,
   *  today's free requests not used up). */
  orFree: boolean;
  /** When the account was last read, ms. */
  checkedAt: number;
}

const CHECK_MS = 5 * 60_000;
const MIN_CONTEXT = 32_000;
/** Within this many points of the best, a model that answers without
 *  thinking first wins a spoken turn. */
const VOICE_SLACK = 8;
/** The last rungs: no ranking to go on, but they answer. */
export const OR_FREE_ROUTER = "openrouter/free";

let state: FreeState = { on: false, why: null, orFree: true, checkedAt: 0 };
let checking: Promise<FreeState> | null = null;
const subs = new Set<(s: FreeState) => void>();
/** Model id → until when it is not asked (rate limits, a used-up day). */
const resting = new Map<string, number>();
/** Gemini models Google turned away on the free tier. Kept for the day. */
const NOT_FREE_KEY = "bw_gemini_not_free_v1";
let geminiLive: GeminiModelInfo[] | null = null;
let geminiFor = "";

const set = (next: Partial<FreeState>) => {
  const was = state.on;
  state = { ...state, ...next };
  if (was !== state.on || next.orFree !== undefined) subs.forEach((f) => f(state));
};

export const freeState = (): FreeState => state;
export function onFreeMode(f: (s: FreeState) => void): () => void {
  subs.add(f);
  return () => { subs.delete(f); };
}

/** Is this model one that costs OpenRouter or Vercel money? Those are the
 *  ones free mode steps around. */
export function isPaidModel(id: string): boolean {
  const p = modelProvider(id);
  if (p === "openrouter") return !/:free$/i.test(id) && id !== OR_FREE_ROUTER;
  if (p === "vercel") return !/-free$/i.test(id);
  return false;
}

const tomorrowUtc = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.getTime(); };

/** Read the account. Cheap and quiet: never throws, never blocks a turn. */
export function checkBalance(apiKey: string | undefined, force = false): Promise<FreeState> {
  if (!apiKey) return Promise.resolve(state);
  if (!force && Date.now() - state.checkedAt < CHECK_MS) return Promise.resolve(state);
  return (checking ??= (async () => {
    try {
      const a = await fetchAccount(apiKey);
      const debt = a.balance !== null && a.balance < 0;
      const empty = debt || (a.balance !== null && a.balance < 0.001) || (a.limitRemaining !== null && a.limitRemaining <= 0);
      set({
        on: empty,
        why: debt ? "in-debt" : empty ? "no-credit" : null,
        orFree: !debt && a.freeLeft !== 0,
        checkedAt: Date.now(),
      });
    } catch { set({ checkedAt: Date.now() }); } finally { checking = null; }
    return state;
  })());
}

/** A model refused. Returns true when this is a reason to step to the next
 *  free model (the caller resends the turn). */
export function noteRefusal(model: string, code: string | undefined, message = ""): boolean {
  const p = modelProvider(model);
  const text = message.toLowerCase();
  if (p === "openrouter" || p === "vercel") {
    if (code === "credits") {
      // A free model refused for money: the balance is below zero.
      const debt = !isPaidModel(model);
      set({ on: true, why: debt ? "in-debt" : state.why ?? "no-credit", orFree: debt ? false : state.orFree, checkedAt: Date.now() });
      return true;
    }
    if (code === "rate_limit" && !isPaidModel(model)) {
      // "free-models-per-day" is the day used up; anything else is a minute.
      if (/per[- ]day|daily/.test(text)) { set({ orFree: false }); resting.set("openrouter:free", tomorrowUtc()); }
      else resting.set(model, Date.now() + 60_000);
      return true;
    }
    return false;
  }
  if (p === "gemini") {
    if (code === "credits" || /limit: ?0\b/.test(text)) { markNotFree(localModelId(model)); return true; }
    if (code === "rate_limit") { resting.set(model, /per ?day|daily/.test(text) ? tomorrowUtc() : Date.now() + 60_000); return true; }
    return false;
  }
  if (p === "nvidia" && code === "rate_limit") { resting.set(model, Date.now() + 60_000); return true; }
  if (p === "starter" && (code === "credits" || code === "rate_limit")) { resting.set(model, tomorrowUtc()); return true; }
  return false;
}

/** Money is back (a top-up, a new key): everything answers again. */
export function resetFreeMode(): void {
  resting.clear();
  set({ on: false, why: null, orFree: true, checkedAt: 0 });
}

function notFree(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(NOT_FREE_KEY) || "null");
    if (raw && raw.day === new Date().toISOString().slice(0, 10) && Array.isArray(raw.ids)) return new Set(raw.ids);
  } catch { /* a fresh day */ }
  return new Set();
}
function markNotFree(localId: string): void {
  const ids = notFree();
  ids.add(localId);
  try { localStorage.setItem(NOT_FREE_KEY, JSON.stringify({ day: new Date().toISOString().slice(0, 10), ids: [...ids] })); } catch { /* memory only */ }
}

/** Bring the lists up to date in the background, for the next ladder. */
export function warmFreeLists(keys: FreeKeys): void {
  void fetchMarket().catch(() => { /* yesterday's list, or none */ });
  if (keys.geminiApiKey && geminiFor !== keys.geminiApiKey) {
    geminiFor = keys.geminiApiKey;
    void fetchGeminiCatalog(keys.geminiApiKey).then((l) => { geminiLive = l; }).catch(() => { /* the featured few */ });
  }
}

export interface Rung {
  id: string;
  label: string;
  /** Artificial Analysis intelligence index, when anyone has scored it. */
  score: number | null;
  reasoning: boolean;
}

/** The same model as OpenRouter lists it, for its score: "google/<id>" for
 *  Gemini, the same slug under any maker for NVIDIA. */
function scoreFor(rows: MarketModel[], orId: string): MarketModel | undefined {
  const base = baseId(orId).toLowerCase();
  const exact = rows.find((m) => baseId(m.id).toLowerCase() === base && m.intelligence !== null);
  if (exact) return exact;
  const tail = base.split("/").pop()!;
  return rows.find((m) => m.intelligence !== null && baseId(m.id).toLowerCase().split("/").pop() === tail);
}

/** Every free model that can take this turn, best first. */
export function freeLadder(keys: FreeKeys, needs: FreeNeeds = {}, now = Date.now()): Rung[] {
  const rows = cachedMarket()?.models ?? [];
  const out: Rung[] = [];
  const fits = (m: { tools: boolean | null; vision: boolean; context: number }) =>
    (!needs.tools || m.tools !== false) && (!needs.images || m.vision) && (!m.context || m.context >= MIN_CONTEXT);
  const awake = (id: string) => (resting.get(id) ?? 0) <= now;

  if (keys.apiKey && state.orFree && awake("openrouter:free")) {
    for (const m of rows) {
      if (!m.free || m.variant !== "free" || !fits(m) || !awake(m.id)) continue;
      out.push({ id: m.id, label: m.name, score: m.intelligence, reasoning: m.reasoning });
    }
  }
  if (keys.geminiApiKey) {
    const banned = notFree();
    const list = geminiLive ?? GEMINI_FEATURED;
    for (const g of list) {
      // Pro models have had no free tier since 2026 (Google's pricing page).
      if (!g.freeTier || g.caps.images || /-pro\b|pro-preview/i.test(g.localId) || banned.has(g.localId)) continue;
      const id = namespacedId("gemini", g.localId);
      if (!awake(id) || !fits({ tools: g.caps.tools, vision: g.caps.vision, context: g.contextLength || 0 })) continue;
      const or = scoreFor(rows, `google/${g.localId}`);
      out.push({ id, label: g.label, score: or?.intelligence ?? null, reasoning: g.caps.reasoning });
    }
  }
  if (keys.nvidiaKeyLast4) {
    for (const n of NVIDIA_FEATURED) {
      const id = namespacedId("nvidia", n.localId);
      if (!awake(id) || !fits({ tools: n.caps.tools, vision: n.caps.vision, context: n.contextLength || 0 })) continue;
      const or = scoreFor(rows, n.localId);
      // NVIDIA's thinking is switched per request, and off where it can be.
      const thinks = n.caps.reasoning && JSON.stringify(n.extraBody ?? {}).includes("true");
      out.push({ id, label: n.label, score: or?.intelligence ?? null, reasoning: thinks });
    }
  }
  // One model listed under two providers: keep the first of each id.
  const seen = new Set<string>();
  const ranked = out.filter((r) => !seen.has(r.id) && seen.add(r.id))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  if (needs.voice && ranked.length > 1) {
    // Spoken: among the near-best, the one that talks straight away.
    const top = ranked[0].score ?? -1;
    const quick = ranked.findIndex((r) => !r.reasoning && (r.score ?? -1) >= top - VOICE_SLACK);
    if (quick > 0) ranked.unshift(...ranked.splice(quick, 1));
  }
  if (keys.apiKey && state.orFree && awake("openrouter:free") && awake(OR_FREE_ROUTER)) {
    ranked.push({ id: OR_FREE_ROUTER, label: "OpenRouter's free pick", score: null, reasoning: false });
  }
  if (starterUsable() && awake(STARTER_MODEL_ID)) ranked.push({ id: STARTER_MODEL_ID, label: "Bookworm's free questions", score: null, reasoning: false });
  return ranked;
}

/** The model a turn should use: the one picked, unless it costs money that
 *  isn't there, or it is resting. Then the best free one (or the pick, when
 *  there is nothing free at all). `tried` are models this turn already used. */
export function routeModel(picked: string, keys: FreeKeys, needs: FreeNeeds = {}, tried: string[] = []): string {
  const blocked = (state.on && isPaidModel(picked)) || (resting.get(picked) ?? 0) > Date.now() || tried.includes(picked)
    || (!state.orFree && modelProvider(picked) === "openrouter");
  if (!picked || !blocked) return picked;
  return freeLadder(keys, needs).find((r) => !tried.includes(r.id))?.id ?? picked;
}

/** The background model in free mode: a quick Gemini one, or none. A free
 *  model's few requests a minute are kept for the conversation itself. */
export function freeUtilityModel(keys: FreeKeys): string | null {
  if (!keys.geminiApiKey) return null;
  const banned = notFree();
  const list = (geminiLive ?? GEMINI_FEATURED).filter((g) => g.freeTier && !g.caps.images && !/pro/i.test(g.localId) && !banned.has(g.localId));
  const lite = list.find((g) => /flash-lite/i.test(g.localId)) ?? list.find((g) => /flash/i.test(g.localId)) ?? list[0];
  if (!lite) return null;
  const id = namespacedId("gemini", lite.localId);
  return (resting.get(id) ?? 0) > Date.now() ? null : id;
}

/** For tests. */
export function __resetFreeModeForTests(): void {
  state = { on: false, why: null, orFree: true, checkedAt: 0 };
  resting.clear();
  geminiLive = null;
  geminiFor = "";
  checking = null;
  try { localStorage.removeItem(NOT_FREE_KEY); } catch { /* none */ }
}
