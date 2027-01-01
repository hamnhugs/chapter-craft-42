// The same model is often for sale in two shops: OpenRouter and Vercel. This
// pairs them up and works out what a person's money really buys in each.
//
// Two different things make the price:
//   · the price per word, which is usually the same and sometimes is not, in
//     either direction (2027-01-01: of 177 models in both, 127 level, 44
//     dearer on Vercel, 6 cheaper). Read live, never assumed.
//   · what the shop keeps when you add money. That is a flat rule, below.

import { baseId, cachedMarket, replyCost, TYPICAL, type MarketModel } from "@/lib/modelMarket";
import { cachedVercelCatalog, fetchVercelCatalog, type VercelRow } from "@/lib/vercelCatalog";
import { localModelId, namespacedId } from "@/lib/providers/registry";
import type { ProviderId } from "@/lib/providers/types";

// ── Pairing ────────────────────────────────────────────────────────────────

/** The same maker under OpenRouter's name → Vercel's. */
const MAKERS: Record<string, string> = {
  "x-ai": "spacexai", mistralai: "mistral", qwen: "alibaba", "bytedance-seed": "bytedance",
  "meta-llama": "meta", "particle-ai": "particle", "z-ai": "zai",
};

/** One key for one model in either shop. The maker must match too: a name
 *  alone is not proof of the same thing. */
export function twinKey(id: string): string {
  const [maker, ...rest] = baseId(localModelId(id)).toLowerCase().split("/");
  return `${MAKERS[maker] ?? maker}/${rest.join("/").replace(/[^a-z0-9]/g, "")}`;
}

/** Vercel's list as the picker shows it. It publishes no usable ranking or test
 *  scores, so those are taken from the same model's row on OpenRouter. */
export function toVercelMarket(rows: VercelRow[], others: MarketModel[]): MarketModel[] {
  const known = new Map<string, MarketModel>();
  for (const m of others) if (m.provider === "openrouter" && !m.variant) known.set(twinKey(m.id), m);
  return rows.map((r) => {
    const t = known.get(twinKey(r.id));
    const [maker] = r.id.split("/");
    const p = r.price;
    return {
      id: namespacedId("vercel", r.id), provider: "vercel", name: r.name,
      maker: t?.maker ?? maker[0].toUpperCase() + maker.slice(1), description: r.description,
      released: r.released, rank: t?.rank ?? null,
      price: p ? {
        prompt: p.input, completion: p.output, cacheRead: p.cacheRead,
        tiers: p.inputTiers.map((x) => ({
          minPromptTokens: x.min, promptUsd: x.cost, completionUsd: p.outputTiers.find((o) => o.min === x.min)?.cost ?? p.output,
        })),
      } : "varies",
      free: !!p && p.input === 0 && p.output === 0,
      context: r.context, maxOutput: r.maxOutput || null,
      tools: r.tags.includes("tool-use"), vision: r.inputs.includes("image"), files: r.inputs.includes("pdf"), audio: r.inputs.includes("audio"),
      reasoning: r.tags.includes("reasoning"), openWeights: !!r.openWeights, retires: null, knowledgeCutoff: r.knowledge ?? null,
      scores: t?.scores ?? [], intelligence: t?.intelligence ?? null, slug: t?.slug ?? null, variant: null,
    };
  });
}

let made: { rows: VercelRow[]; others: MarketModel[] | undefined; list: MarketModel[] } | null = null;
function build(rows: VercelRow[]): MarketModel[] {
  const others = cachedMarket()?.models;
  if (made?.rows !== rows || made.others !== others) made = { rows, others, list: toVercelMarket(rows, others ?? []) };
  return made.list;
}
/** On this device already; never touches the network. */
export function cachedVercelMarket(): MarketModel[] | null {
  const c = cachedVercelCatalog();
  return c ? build(c.rows) : null;
}
export const fetchVercelMarket = async (force = false): Promise<MarketModel[]> => build((await fetchVercelCatalog(force)).rows);

/** Every list on this device, for putting a name to a saved id. */
export const cachedLists = (): MarketModel[][] => [cachedMarket()?.models ?? [], cachedVercelMarket() ?? []];

/** The same model in the other shop, if it is there. Free versions are left
 *  out: free against paid is not a comparison of shops. */
export function findTwin(m: MarketModel, openrouter: MarketModel[], vercel: MarketModel[]): MarketModel | null {
  if (m.variant || m.free) return null;
  const key = twinKey(m.id);
  const there = m.provider === "openrouter" ? vercel : m.provider === "vercel" ? openrouter : [];
  return there.find((x) => !x.variant && !x.free && twinKey(x.id) === key) ?? null;
}

// ── Money ──────────────────────────────────────────────────────────────────

export type Shop = Extract<ProviderId, "openrouter" | "vercel">;
/** What OpenRouter keeps of a card top-up, and the least it sells. From
 *  openrouter.ai's pricing page and terms, 2027-01-01. Vercel adds no fee of
 *  its own and sells from $1; its card processing fee is not published, so it
 *  is said in words and never guessed at here. */
export const OPENROUTER_FEE = { rate: 0.055, least: 0.8, from: 5 } as const;

/** Credit you end up with after paying this much by card. 0 = not for sale. */
export function creditFor(shop: Shop, pay: number): number {
  if (shop === "vercel") return pay >= 1 ? pay : 0;
  const credit = Math.min(pay - OPENROUTER_FEE.least, pay / (1 + OPENROUTER_FEE.rate));
  // A cent's grace: $5.80 is exactly $5 of credit, and floats are not.
  return credit >= OPENROUTER_FEE.from - 0.005 ? credit : 0;
}

export interface Buys { shop: Shop; credit: number; replies: number }
/** Replies that a payment buys. Null when the model has no fixed price. */
export function buys(m: MarketModel, pay: number, basis: { inTok: number; outTok: number } = TYPICAL): Buys | null {
  if (m.provider !== "openrouter" && m.provider !== "vercel") return null;
  const each = replyCost(m, basis);
  if (!each) return null;
  const credit = creditFor(m.provider, pay);
  return { shop: m.provider, credit, replies: Math.floor(credit / each + 1e-9) };
}

/** Which shop gives more, in one sentence. */
export function verdict(a: MarketModel, b: MarketModel, pay: number, basis: { inTok: number; outTok: number } = TYPICAL): string {
  const v = a.provider === "vercel" ? a : b, o = a.provider === "vercel" ? b : a;
  const bv = buys(v, pay, basis), bo = buys(o, pay, basis);
  const cv = replyCost(v, basis), co = replyCost(o, basis);
  if (!bv || !bo || !cv || !co) return "";
  const diff = cv / co - 1;
  const words = Math.abs(diff) < 0.02 ? "Both charge the same for the model itself."
    : `The model itself costs ${Math.round(Math.abs(diff) * 100)}% ${diff > 0 ? "more" : "less"} on Vercel.`;
  if (bo.replies === 0) return `${words} OpenRouter doesn't sell this little: it starts at $5 plus a $0.80 fee.`;
  if (bv.replies === bo.replies) return `${words} For $${pay} you get the same from either.`;
  const [win, lose, name] = bv.replies > bo.replies ? [bv, bo, "Vercel"] : [bo, bv, "OpenRouter"];
  const more = win.replies / Math.max(1, lose.replies) - 1;
  const gap = more < 0.01 ? "slightly more" : more >= 1 ? `${(more + 1).toFixed(1).replace(/\.0$/, "")} times as many` : `${Math.round(more * 100)}% more`;
  return `${words} For $${pay}, ${name} gives you ${gap} replies, with OpenRouter's top-up fee counted.`;
}
