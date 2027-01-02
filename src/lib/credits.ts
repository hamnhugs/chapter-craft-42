/**
 * Credit packs: pay once, use it up, no subscription. This only mirrors what
 * the server says (public.credits_status); every cent is counted there.
 * docs/credits/README.md
 */
import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { nativeInfo } from "@/lib/nativeShell";

export interface Credits { enabled: boolean; priceCents: number; packUsd: number; usd: number; using: boolean }

let state: Credits | null = null;
let forUser: string | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const subs = new Set<() => void>();
const set = (next: Credits | null) => { state = next; subs.forEach((f) => f()); };

export function readCredits(d: unknown): Credits | null {
  const r = d as Record<string, unknown> | null;
  if (!r || typeof r !== "object" || typeof r.enabled !== "boolean") return null;
  return { enabled: r.enabled, priceCents: Number(r.price_cents) || 0, packUsd: Number(r.pack_usd) || 0, usd: Math.max(0, Number(r.usd) || 0), using: r.using !== false };
}

/** Ask the server. Quiet: without the database update there are no credits. */
export async function checkCredits(userId: string): Promise<Credits | null> {
  if (forUser !== userId) { forUser = userId; set(null); }
  const { data, error } = await Promise.resolve(supabase.rpc("credits_status" as never)).catch(() => ({ data: null, error: true }));
  const next = error ? null : readCredits(data);
  if (forUser === userId && next) set(next);
  return next;
}
/** After an answer, once its bill is in. */
export function noteCreditsUsed(): void {
  if (!state?.enabled || !forUser) return;
  clearTimeout(timer);
  const who = forUser;
  timer = setTimeout(() => void checkCredits(who), 1500);
}
/** Credits would answer the next question. */
export const creditsAnswer = (c: Credits | null = state): boolean => !!c?.enabled && c.using && c.usd >= 0.01;
export const useCredits = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => state);

/** Google Play allows only its own payments in its version of the app. */
export const canBuyCredits = (c: Credits | null): boolean => !!c?.enabled && !nativeInfo().store;

async function shop(action: "buy" | "check" | "pretend"): Promise<Record<string, unknown>> {
  const { data, error } = await supabase.functions.invoke("credits-checkout", { body: { action } });
  if (error) {
    const said = await (error as { context?: Response }).context?.json?.().catch(() => null);
    throw new Error(typeof said?.error === "string" ? said.error : "That did not work. Please try again.");
  }
  return (data ?? {}) as Record<string, unknown>;
}
/** The address of Stripe's page. Only Stripe's: nothing else is opened. */
export async function buyCredits(): Promise<string> {
  const url = String((await shop("buy")).url ?? "");
  if (!/^https:\/\/checkout\.stripe\.com\//.test(url)) throw new Error("Couldn't open the payment page. Please try again.");
  return url;
}
/** Count paid packs that aren't in yet: after paying, or if the way back was missed. */
export const claimCredits = async (): Promise<number> => Number((await shop("check")).added ?? 0);
export const pretendPack = async (): Promise<number> => Number((await shop("pretend")).added ?? 0);

export async function spendCredits(on: boolean): Promise<void> {
  const { error } = await supabase.rpc("credits_use" as never, { _on: on } as never);
  if (error) throw error;
  if (state) set({ ...state, using: on });
}

export const dollars = (usd: number): string => `$${(Math.floor(usd * 100) / 100).toFixed(2)}`;
export const priceOf = (c: Credits): string => (c.priceCents % 100 ? `$${(c.priceCents / 100).toFixed(2)}` : `$${c.priceCents / 100}`);
