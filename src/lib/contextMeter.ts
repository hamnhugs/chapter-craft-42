// How full the model's memory is, for the bar the worm sits on.
//
// A model reads everything it is sent for each reply: the app's instructions,
// the loaded books, the notes it found and the recent chat. Together they have
// to fit its context window. This keeps the size of the LAST request, as the
// provider counted it (its own tokenizer, the number it bills), and what that
// request was made of. The provider only reports a total, so the parts are
// shares of it by length: good to a few percent, and labelled as such.
//
// Before a provider answers, and for ones that never report, the size is
// estimated at 4 characters a token and marked as an estimate.

import { fetchVercelCatalog, vercelRow } from "@/lib/vercelCatalog";
import { STARTER_CONTEXT } from "@/lib/starter";
import { useEffect, useSyncExternalStore } from "react";
import { cachedMarket, baseId, fetchMarket } from "@/lib/modelMarket";
import { geminiModelInfo } from "@/lib/geminiCatalog";
import { nvidiaModelInfo } from "@/lib/nvidiaCatalog";
import { localModelId, modelProvider } from "@/lib/providers/registry";

/** Lengths in characters, except the last two (messages). */
export interface SentSizes {
  total: number;
  books: number; rules: number; pinned: number; notes: number; summary: number; chat: number;
  /** Read by tools during this reply. */
  lookups: number;
  wholeMessages: number;
  summarised: number;
}
export interface Reading { model: string; tokens: number; exact: boolean; sizes: SentSizes; at: number }

const CHARS_PER_TOKEN = 4;
/** A picture is not its base64: about what providers count one as. */
const IMAGE_CHARS = 1500 * CHARS_PER_TOKEN;

/** Characters the model reads in these messages. */
export function charsOf(messages: any[]): number {
  let n = 0;
  for (const m of messages) {
    if (typeof m?.content === "string") n += m.content.length;
    else if (Array.isArray(m?.content)) for (const p of m.content) n += p?.type === "text" ? String(p.text ?? "").length : IMAGE_CHARS;
    for (const t of m?.tool_calls ?? []) n += (t.function?.name?.length ?? 0) + (t.function?.arguments?.length ?? 0);
  }
  return n;
}

const keyFor = (uid: string) => `cc-context-reading:${uid}`;
let uid: string | null = null;
let reading: Reading | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const save = () => { if (uid && reading) try { localStorage.setItem(keyFor(uid), JSON.stringify(reading)); } catch { /* full: this session only */ } };

export const contextMeter = {
  setUser(id: string | null) {
    if (id === uid) return;
    uid = id;
    reading = null;
    if (id) try {
      const r = JSON.parse(localStorage.getItem(keyFor(id)) || "null");
      if (typeof r?.tokens === "number" && typeof r?.sizes?.chat === "number") reading = r;
    } catch { /* unreadable: wait for the next message */ }
    emit();
  },
  /** A request is going out. */
  sending(id: string | null, model: string, sizes: SentSizes) {
    if (id !== uid) this.setUser(id);
    // The tool definitions are in `rules` but not in `total` (they are not messages).
    const chars = sizes.books + sizes.rules + sizes.pinned + sizes.notes + sizes.summary + sizes.chat + sizes.lookups;
    reading = { model, tokens: Math.round(chars / CHARS_PER_TOKEN), exact: false, sizes, at: Date.now() };
    save(); emit();
  },
  /** The provider's own count for that request. */
  measured(tokens: number) {
    if (!reading) return;
    reading = { ...reading, tokens, exact: true };
    save(); emit();
  },
  clear(id: string | null) {
    reading = null;
    if (id) try { localStorage.removeItem(keyFor(id)); } catch { /* ignore */ }
    emit();
  },
  get: () => reading,
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};

/** The model's context window in tokens; 0 when nobody has said. */
export function contextLimit(model: string): number {
  if (!model) return 0;
  const p = modelProvider(model);
  if (p === "gemini") return geminiModelInfo(localModelId(model)).contextLength ?? 0;
  if (p === "vercel") return vercelRow(localModelId(model))?.context ?? 0;
  if (p === "starter") return STARTER_CONTEXT;
  if (p === "nvidia") return nvidiaModelInfo(localModelId(model)).contextLength ?? 0;
  const list = cachedMarket()?.models ?? [];
  return (list.find((m) => m.id === model) ?? list.find((m) => m.id === baseId(model)))?.context ?? 0;
}

export type Fullness = "roomy" | "filling" | "nearly-full";
/** Where the colour changes. A choice, not a finding: research agrees answers
 *  get worse as more is sent, and names no safe percentage. */
export const fullness = (used: number): Fullness => (used >= 0.85 ? "nearly-full" : used >= 0.6 ? "filling" : "roomy");

/** `left` is 0 to 1, or null when there is nothing honest to show yet. */
export interface MeterView { reading: Reading | null; limit: number; left: number | null; level: Fullness }

export function meterView(r: Reading | null, limit: number): MeterView {
  const used = r && limit ? Math.min(1, r.tokens / limit) : null;
  return { reading: r, limit, left: used === null ? null : 1 - used, level: fullness(used ?? 0) };
}

export function useContextMeter(model: string): MeterView {
  const r = useSyncExternalStore(contextMeter.subscribe, contextMeter.get, () => null);
  const limit = contextLimit(model);
  // The shop's own list carries the sizes, and only the picker loads it.
  useEffect(() => {
    if (!model || !r || limit || !["openrouter", "vercel"].includes(modelProvider(model))) return;
    void (modelProvider(model) === "vercel" ? fetchVercelCatalog() : fetchMarket()).then(emitLimits, () => { /* offline: tokens without a percentage */ });
  }, [model, limit, r]);
  return meterView(r, limit);
}
// The list landed: a new object, so readers draw again with the limit known.
function emitLimits() { if (reading) { reading = { ...reading }; emit(); } }

/** The parts in plain words, biggest first, in tokens. */
export function meterParts(r: Reading): Array<{ label: string; tokens: number }> {
  const s = r.sizes;
  const rows: Array<[string, number]> = [
    ["Recent messages, word for word", s.chat], ["Summary of older messages", s.summary],
    ["Books", s.books], ["Notes it found for you", s.notes], ["Pinned files", s.pinned],
    ["Looked up during the reply", s.lookups], ["The app's instructions and tools", s.rules],
  ];
  const sum = rows.reduce((n, [, v]) => n + v, 0) || 1;
  return rows.filter(([, v]) => v > 0).map(([label, v]) => ({ label, tokens: Math.round((v / sum) * r.tokens) })).sort((a, b) => b.tokens - a.tokens);
}
