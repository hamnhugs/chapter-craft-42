// What each model has actually cost, on this device.
//
// OpenRouter reports the real price of every request on its last chunk, and
// Chat already sums it per reply — then forgets it on reload. This keeps a
// running total per model, so the picker can say "you have paid $0.42 for
// this one" instead of only quoting a price list. Device-only on purpose:
// OpenRouter's own per-model history needs a management key nobody should be
// asked to paste here.

import type { TokenUsage } from "@/lib/providers/types";

export interface Spend { usd: number; replies: number; inTok: number; outTok: number; turn?: string }
type Ledger = Record<string, Spend>;

const keyFor = (userId: string) => `cc-model-spend:${userId}`;

export function readSpend(userId: string | null | undefined): Ledger {
  if (!userId) return {};
  try {
    const v = JSON.parse(localStorage.getItem(keyFor(userId)) || "{}");
    return v && typeof v === "object" ? v : {};
  } catch { return {}; }
}

/** One provider request's usage. A turn can take several (tool rounds);
 *  `turn` keeps them counted as one reply. */
export function recordSpend(userId: string | null | undefined, model: string, turn: string, u: TokenUsage): void {
  if (!userId || !model) return;
  const l = readSpend(userId);
  const s = l[model] || { usd: 0, replies: 0, inTok: 0, outTok: 0 };
  l[model] = {
    usd: s.usd + (u.costUsd || 0),
    replies: s.replies + (s.turn === turn ? 0 : 1),
    inTok: s.inTok + (u.inputTokens || 0),
    outTok: s.outTok + (u.outputTokens || 0),
    turn,
  };
  try { localStorage.setItem(keyFor(userId), JSON.stringify(l)); } catch { /* full: the next one may fit */ }
}

/** This reader's own average reply, once there are enough to mean something. */
export function averageReply(l: Ledger): { inTok: number; outTok: number; replies: number } | null {
  let r = 0, i = 0, o = 0;
  for (const s of Object.values(l)) if (s.inTok > 0) { r += s.replies; i += s.inTok; o += s.outTok; }
  return r >= 3 ? { inTok: Math.round(i / r), outTok: Math.round(o / r), replies: r } : null;
}
