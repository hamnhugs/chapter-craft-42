// Vercel AI Gateway: OpenAI-shaped chat, called straight from the browser with
// the reader's own key. Shapes checked against the live API on 2027-01-01
// (docs/vercel-gateway/README.md says what was and wasn't).
//
// What differs from OpenRouter, and matters:
//   · only a short list of headers passes its preflight, so send no others
//   · a refused key arrives as a network failure (see lib/vercelAccount.ts)
//   · the cost can sit in `usage.cost` or in the last delta's metadata

import { listCost, VERCEL_API } from "@/lib/vercelCatalog";
import { checkVercel } from "@/lib/vercelAccount";
import { withCacheBreakpoint } from "./openrouterAdapter";
import { mapFinishReason, normalizeUsage, sseJson, ToolCallIndexer } from "./sse";
import {
  ProviderError, type ChatCompleteRequest, type ChatProviderAdapter, type ChatStreamEvent, type ChatStreamRequest, type TokenUsage,
} from "./types";

const MAX_TOKENS = 8000;
const NO_KEY = "Add your Vercel key first";
const MONEY = "Your Vercel credit has run out. You can add as little as $1, and chat carries on.";

/* eslint-disable @typescript-eslint/no-explicit-any */
function fail(status: number, body: any): ProviderError {
  const err = body?.error ?? body ?? {};
  const type = String(err.type ?? ""), said = String(err.message ?? "").trim().slice(0, 400);
  const make = (code: ConstructorParameters<typeof ProviderError>[1], msg: string) => new ProviderError("vercel", code, status, msg);
  if (status === 401) return make("auth", "Vercel didn't accept your key. Make a new one and paste it in Settings.");
  if (status === 402) {
    return make("credits", type === "quota_for_entity_exceeded"
      ? "Vercel stopped this because a spending limit you set was reached. Raise it on your key's page at Vercel."
      : MONEY);
  }
  if (status === 403) {
    if (type === "customer_verification_required") return make("credits", "Vercel wants a card on file before it gives out its free credit. Add one at Vercel, then ask again.");
    if (/free/i.test(said)) return make("credits", "Vercel's free credit doesn't cover this model. Add $1 or pick another model.");
    return make("auth", `Vercel won't run this model for you${said ? `: ${said}` : "."}`);
  }
  if (status === 429) return make("rate_limit", "Vercel is asking you to slow down. Wait a moment and ask again.");
  return make(status >= 500 ? "server" : status === 400 || status === 404 ? "bad_request" : "upstream", `Vercel error (${status})${said ? `: ${said}` : ""}`);
}

async function send(req: { apiKey?: string; signal?: AbortSignal }, body: Record<string, unknown>): Promise<Response> {
  if (!req.apiKey) throw new ProviderError("vercel", "no_key", null, NO_KEY);
  let res: Response;
  try {
    res = await fetch(`${VERCEL_API}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json", Authorization: `Bearer ${req.apiKey}`,
        "http-referer": window.location.origin, "x-title": "Chapter Craft",
      },
      body: JSON.stringify(body),
      signal: req.signal,
    });
  } catch (e) {
    if (req.signal?.aborted || (e as Error)?.name === "AbortError") throw e;
    const c = await checkVercel(req.apiKey, req.signal);
    if (c.ok === false && c.why === "key") throw fail(401, null);
    if (c.ok === false && c.why === "card") throw fail(403, { error: { type: "customer_verification_required" } });
    if (c.ok && c.balance !== null && c.balance <= 0) throw fail(402, null);
    throw new ProviderError("vercel", "network", null, c.ok ? "Vercel didn't answer that one. Ask again." : "Couldn't reach Vercel. Are you online?");
  }
  if (!res.ok) throw fail(res.status, await res.json().catch(() => null));
  return res;
}

const amount = (v: unknown): number | undefined => {
  const x = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(x) ? x : undefined;
};

/** One usage for the request, with the best cost there is: what the reply was
 *  billed, or failing that the price list. Never a made-up 0. */
function settle(model: string, usage: TokenUsage | null, billed: number | undefined): TokenUsage | null {
  if (!usage && billed === undefined) return null;
  const u = usage ?? {};
  return { ...u, costUsd: u.costUsd ?? billed ?? listCost(model, u) };
}

export const vercelAdapter: ChatProviderAdapter = {
  id: "vercel",

  async *streamChat(req: ChatStreamRequest): AsyncGenerator<ChatStreamEvent, void, unknown> {
    const res = await send(req, {
      model: req.model,
      messages: withCacheBreakpoint(req),
      ...(req.tools ? { tools: req.tools, tool_choice: req.toolChoice ?? "auto" } : {}),
      stream: true,
      stream_options: { include_usage: true },
      max_tokens: MAX_TOKENS,
      ...(req.extraBody || {}),
    });
    const indexer = new ToolCallIndexer();
    let usage: TokenUsage | null = null, billed: number | undefined;
    for await (const parsed of sseJson(res)) {
      if (parsed?.error) throw fail(Number(parsed.error.status_code ?? parsed.error.status) || (/rate/i.test(String(parsed.error.type)) ? 429 : 502), parsed);
      if (parsed?.usage) usage = normalizeUsage(parsed.usage) ?? usage;
      const choice = parsed?.choices?.[0];
      const delta = choice?.delta;
      const meta = delta?.provider_metadata?.gateway ?? choice?.provider_metadata?.gateway ?? parsed?.provider_metadata?.gateway;
      billed = amount(meta?.cost) ?? billed;
      if (typeof delta?.reasoning === "string" && delta.reasoning) yield { type: "reasoning", delta: delta.reasoning };
      if (Array.isArray(delta?.reasoning_details) && delta.reasoning_details.length) yield { type: "reasoning_details", details: delta.reasoning_details };
      if (delta?.content) yield { type: "text", delta: delta.content };
      for (const tc of Array.isArray(delta?.tool_calls) ? delta.tool_calls : []) {
        yield {
          type: "tool_call_delta", index: indexer.resolve(tc), id: tc.id || undefined,
          name: tc.function?.name || undefined, argsDelta: tc.function?.arguments || undefined,
        };
      }
      if (choice?.finish_reason) yield { type: "finish", reason: mapFinishReason(choice.finish_reason), native: String(choice.finish_reason) };
    }
    const total = settle(req.model, usage, billed);
    if (total) yield { type: "usage", usage: total };
  },

  async completeChat(req: ChatCompleteRequest): Promise<string> {
    const res = await send(req, {
      model: req.model, messages: req.messages, stream: false,
      ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
      ...(req.extraBody || {}),
    });
    const data = await res.json();
    const choice = data?.choices?.[0];
    const meta = choice?.message?.provider_metadata?.gateway ?? data?.provider_metadata?.gateway;
    req.onMeta?.({
      finish: choice?.finish_reason ? mapFinishReason(choice.finish_reason) : undefined,
      usage: settle(req.model, normalizeUsage(data?.usage), amount(meta?.cost)) ?? undefined,
    });
    return (choice?.message?.content || "").trim();
  },
};
