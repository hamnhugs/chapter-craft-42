// What Vercel tells the holder of a Gateway key, and where to send them.
//
// This is also the only honest way to learn that a key is wrong. Chat's own
// 401 carries no CORS header (checked 2027-01-01), so the browser reports a
// bad key as "failed to fetch", the same as no internet. /v1/credits answers
// properly, so it is asked whenever a request dies without a reason.

import { VERCEL_API } from "@/lib/vercelCatalog";

/** Both land in the person's own team, whichever it is called. */
export const VERCEL_KEY_URL = "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys%3FshowCreateKeyModal";
export const VERCEL_CREDIT_URL = "https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway";

export type VercelCheck =
  | { ok: true; balance: number | null; used: number | null }
  | { ok: false; why: "key" | "card" | "offline" | "other"; status: number | null };

const n = (v: unknown) => { const x = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN; return Number.isFinite(x) ? x : null; };

export async function checkVercel(key: string, signal?: AbortSignal): Promise<VercelCheck> {
  try {
    const res = await fetch(`${VERCEL_API}/credits`, { headers: { Authorization: `Bearer ${key}` }, signal });
    if (!res.ok) return { ok: false, why: res.status === 401 ? "key" : res.status === 403 ? "card" : "other", status: res.status };
    const d = await res.json();
    return { ok: true, balance: n(d?.balance), used: n(d?.total_used) };
  } catch { return { ok: false, why: "offline", status: null }; }
}

export const looksLikeVercelKey = (key: string): boolean => /^vck_\S{8,}$/.test(key.trim());

export function openVercel(url: string): boolean {
  return !!window.open(url, "bookworm-vercel", "popup,width=980,height=780");
}
