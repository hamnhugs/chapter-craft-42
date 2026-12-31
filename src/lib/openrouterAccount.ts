// What OpenRouter tells the holder of a key: the balance, what has been spent,
// and the public usage history (its Data API is free but wants any valid key).
// All three are CORS-open, so they are asked from the browser like chat is.

const API = "https://openrouter.ai/api/v1";

export interface AccountInfo {
  /** Credit left on the account, when this key may see it. */
  balance: number | null;
  /** Left under this key's own cap, when it has one. */
  limitRemaining: number | null;
  today: number | null;
  week: number | null;
  month: number | null;
  /** Requests left today on free models. */
  freeLeft: number | null;
}

const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/* eslint-disable @typescript-eslint/no-explicit-any */
export async function fetchAccount(key: string): Promise<AccountInfo> {
  const get = async (path: string) => {
    const res = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${key}` } });
    if (!res.ok) throw Object.assign(new Error(`OpenRouter answered ${res.status}`), { status: res.status });
    return (await res.json())?.data;
  };
  const [k, c] = await Promise.allSettled([get("/key"), get("/credits")]);
  if (k.status === "rejected") throw k.reason;
  const key_: any = k.value || {};
  // Some keys (organizations) may not read the balance; the rest still shows.
  const cr: any = c.status === "fulfilled" ? c.value : null;
  const total = n(cr?.total_credits), used = n(cr?.total_usage);
  return {
    balance: total !== null && used !== null ? total - used : null,
    limitRemaining: n(key_.limit_remaining),
    today: n(key_.usage_daily),
    week: n(key_.usage_weekly),
    month: n(key_.usage_monthly),
    freeLeft: n(key_.free_model_daily_requests?.remaining),
  };
}

export interface UsageHistory {
  /** Oldest first, YYYY-MM-DD, no gaps. */
  days: string[];
  /** Tokens per day, by dated model slug. 0 = outside that day's top 50. */
  bySlug: Record<string, number[]>;
  asOf: string;
}

export function toHistory(json: any): UsageHistory {
  const rows = (json?.data || []) as Array<{ date: string; model_permaslug: string; total_tokens: string }>;
  const days = [...new Set(rows.map((r) => r.date))].sort();
  const at = new Map(days.map((d, i) => [d, i]));
  const bySlug: Record<string, number[]> = {};
  for (const r of rows) {
    if (r.model_permaslug === "other") continue;
    (bySlug[r.model_permaslug] ||= new Array(days.length).fill(0))[at.get(r.date)!] += Number(r.total_tokens) || 0;
  }
  return { days, bySlug, asOf: String(json?.meta?.as_of || "") };
}

const BUCKET = "or_usage_history_v1";
const TTL_MS = 3 * 60 * 60 * 1000; // 500 requests a day per account, and it is a daily figure
let memory: { t: number; h: UsageHistory } | null = null;

export async function fetchHistory(key: string): Promise<UsageHistory> {
  if (!memory) { try { memory = JSON.parse(localStorage.getItem(BUCKET) || "null"); } catch { /* refetch */ } }
  if (memory && Date.now() - memory.t < TTL_MS) return memory.h;
  const res = await fetch(`${API}/datasets/rankings-daily`, { headers: { Authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`Usage history didn't load (${res.status})`);
  memory = { t: Date.now(), h: toHistory(await res.json()) };
  try { localStorage.setItem(BUCKET, JSON.stringify(memory)); } catch { /* full */ }
  return memory.h;
}

export interface Momentum {
  series: number[];
  /** Tokens over the last seven days. */
  week: number;
  /** Change on the seven days before, e.g. 0.12 = up 12%. Null = nothing to compare. */
  change: number | null;
}

export function momentum(h: UsageHistory | null, slug: string | null): Momentum | null {
  const s = slug && h ? h.bySlug[slug] : undefined;
  if (!s || s.length === 0) return null;
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const prev = s.slice(-14, -7);
  const week = sum(s.slice(-7));
  // A week with days outside the top 50 is not a real total to compare with.
  const whole = prev.length === 7 && prev.every((v) => v > 0) && s.slice(-7).every((v) => v > 0);
  return { series: s, week, change: whole ? week / sum(prev) - 1 : null };
}
