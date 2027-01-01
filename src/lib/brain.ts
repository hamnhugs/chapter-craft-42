// Choosing the model that answers, for people who don't know what a model is.
//
// There is no built-in choice. Any id written into the app goes stale: the old
// default (google/gemini-2.5-flash) was switched off by OpenRouter and every
// new account met an error. So the walkthrough reads today's live list, offers
// at most three plain choices, and proves the pick works by letting it say
// hello before it is saved.

import { findModels, replyCost, type MarketModel } from "@/lib/modelMarket";
import { NVIDIA_FEATURED, namespacedNvidiaId, nvidiaNoThinkingBody } from "@/lib/nvidiaCatalog";
import { providerConfigured, providerKey, resolveModel } from "@/lib/providers/registry";
import { ProviderError } from "@/lib/providers/types";

export interface Keys { apiKey?: string; geminiApiKey?: string; vercelApiKey?: string; nvidiaKeyLast4?: string }
export interface Brain { id: string; name: string }
export type BrainKind = "free" | "value" | "smart";
export interface BrainCard {
  kind: BrainKind;
  /** Tried in order until one says hello. Only the free card has spares: a
   *  person who tapped "Free" asked for free, not for one certain model. */
  tries: Brain[];
  /** Questions a dollar buys, for the ones that cost money. */
  perDollar: number | null;
}

const MONTH = 30 * 86_400_000;
const MIN_CONTEXT = 64_000;
/** A "deal" costs at most this for one long Chat turn. */
const DEAL_USD = 0.004;
/** OpenRouter's own "any free model that can do this" address. */
const FREE_ROUTER = "openrouter/free";

const brain = (m: MarketModel): Brain => ({ id: m.id, name: m.name.replace(/\s*\(free\)$/i, "") });

export function questionsPerDollar(m: MarketModel): number | null {
  const c = replyCost(m);
  if (!c) return null;
  const n = 1 / c;
  const step = n >= 1000 ? 500 : n >= 100 ? 50 : n >= 20 ? 5 : 1;
  return Math.max(1, Math.floor(n / step) * step);
}

/** The short list, from today's ranking. Cards with nothing behind them are
 *  left out, so an odd day shows two choices and never a dead one. */
export function brainCards(models: MarketModel[], now = Date.now()): BrainCard[] {
  const fit = findModels(models, "used", { tools: true })
    .filter((m) => m.tools === true && m.context >= MIN_CONTEXT && !(m.retires && Date.parse(m.retires) - now < MONTH))
    // Smartest first. Untested ones (many free models) follow, most used first.
    .sort((a, b) => (b.intelligence ?? -1) - (a.intelligence ?? -1));
  const free = fit.filter((m) => m.free && m.id !== FREE_ROUTER).slice(0, 3).map(brain);
  if (free.length && models.some((m) => m.id === FREE_ROUTER)) free.push({ id: FREE_ROUTER, name: "Any free one" });
  // Well-used ones only: a high score nobody relies on is not a safe first pick.
  const paid = fit.filter((m) => !m.free && !m.variant && m.intelligence !== null && (m.rank ?? 1e9) <= 60 && replyCost(m) !== null);
  const value = paid.find((m) => m.vision && replyCost(m)! <= DEAL_USD) ?? null;
  const smart = paid.find((m) => m.id !== value?.id && (m.intelligence ?? 0) > (value?.intelligence ?? 0)) ?? null;
  const cards: BrainCard[] = [];
  if (free.length) cards.push({ kind: "free", tries: free, perDollar: null });
  if (value) cards.push({ kind: "value", tries: [brain(value)], perDollar: questionsPerDollar(value) });
  if (smart) cards.push({ kind: "smart", tries: [brain(smart)], perDollar: questionsPerDollar(smart) });
  return cards;
}

/** NVIDIA's are all free, so there is one card and several to try. */
export function nvidiaCards(): BrainCard[] {
  const list = NVIDIA_FEATURED.filter((m) => m.caps.tools).slice(0, 4);
  return [{ kind: "free", perDollar: null, tries: list.map((m) => ({ id: namespacedNvidiaId(m.localId), name: m.label })) }];
}

export function geminiCards(models: MarketModel[]): BrainCard[] {
  const list = models.filter((m) => m.free && m.tools !== false).slice(0, 4);
  return list.length ? [{ kind: "free", perDollar: null, tries: list.map(brain) }] : [];
}

/** Which card to point at. A suggestion only: nothing is picked for anyone. */
export function goodFirstPick(cards: BrainCard[], balance: number | null): BrainKind | null {
  const has = (k: BrainKind) => cards.some((c) => c.kind === k);
  if (balance !== null && balance > 0 && has("value")) return "value";
  return has("free") ? "free" : cards[0]?.kind ?? null;
}

// ── Saying hello ───────────────────────────────────────────────────────────

/** The model's own words, made safe to show large: one line, no markup. */
export function cleanHello(raw: string): string {
  const line = raw.replace(/<think>[\s\S]*?<\/think>/gi, "").replace(/[*_#`"“”]/g, "").replace(/\s+/g, " ").trim();
  if (!line || line.length > 160) return "";
  return line;
}

export type WakeFail = "money" | "key" | "offline" | "other";

export function wakeFailure(e: unknown): WakeFail {
  if (e instanceof ProviderError) {
    if (e.code === "credits") return "money";
    if (e.code === "auth" || e.code === "no_key") return "key";
    if (e.code === "network") return "offline";
  }
  return "other";
}

const HELLO_MS = 20_000;

/** One tiny real question. If this answers, Chat will. */
export async function sayHello(id: string, keys: Keys, signal?: AbortSignal): Promise<string> {
  const { adapter, provider, localId } = resolveModel(id);
  if (!providerConfigured(provider, keys)) throw new ProviderError(provider, "no_key", null, "No key");
  const ctl = new AbortController();
  const stop = () => ctl.abort();
  signal?.addEventListener("abort", stop);
  const timer = setTimeout(stop, HELLO_MS);
  try {
    const text = await adapter.completeChat({
      model: localId,
      // Room for a model that thinks before it speaks.
      maxTokens: 1000,
      apiKey: providerKey(provider, keys),
      extraBody: provider === "nvidia" ? nvidiaNoThinkingBody(localId) : provider === "openrouter" || provider === "vercel" ? { reasoning: { effort: "low" } } : undefined,
      signal: ctl.signal,
      messages: [
        { role: "system", content: "You are Bookworm, a kind little worm who reads books with people. Answer with one short, happy sentence of at most ten easy words. No emoji." },
        { role: "user", content: "Say hi and tell me you just woke up and want to read." },
      ],
    });
    return cleanHello(text);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", stop);
  }
}

export type WakeResult = { ok: true; brain: Brain; hello: string } | { ok: false; why: WakeFail };

/** Try each in turn; the first that answers wins. Running out of money, a bad
 *  key or no internet would fail the next one the same way, so those stop. */
export async function wake(
  tries: Brain[], keys: Keys, onTry?: (b: Brain) => void, signal?: AbortSignal, hello = sayHello,
): Promise<WakeResult> {
  let why: WakeFail = "other";
  for (const b of tries) {
    if (signal?.aborted) break;
    onTry?.(b);
    try { return { ok: true, brain: b, hello: await hello(b.id, keys, signal) }; }
    catch (e) {
      why = wakeFailure(e);
      if (why !== "other") break;
    }
  }
  return { ok: false, why };
}

