import { resolveUtilityModel } from "@/lib/chatHistory";
import { nvidiaNoThinkingBody } from "@/lib/nvidiaCatalog";
import { providerConfigured, providerKey, resolveModel } from "@/lib/providers/registry";
import { steadyStream } from "@/lib/providers/steadyStream";
import { STARTER_MODEL_ID } from "@/lib/providers/registry";
import type { UtilityKeys } from "@/lib/utilityAsk";
import type { Ask } from "./crew";

/**
 * Which model each of the crew is, and how it is asked.
 *
 * Chosen by rehearsal (docs/living-bubbles/rehearse.mjs, 254 calls on
 * 2027-01-01). Lettering has to be there while the words are still coming, and
 * the small model does it well. Directing and drawing are where the wit is: the
 * bigger model answered sooner than the small one and was far funnier. About
 * $0.007 to direct and $0.017 to draw. Same provider as the chat, so no new key.
 */
type Kind = "direct" | "letter" | "draw";
const CREW: Record<"openrouter" | "vercel" | "gemini", Record<Kind, string[]>> = {
  openrouter: {
    direct: ["anthropic/claude-sonnet-5.6", "anthropic/claude-haiku-5.5"],
    letter: ["anthropic/claude-haiku-5.5", "openai/gpt-6-luna"],
    draw: ["anthropic/claude-sonnet-5.6", "anthropic/claude-haiku-5.5"],
  },
  // The same models under the same names, on the reader's Vercel credit.
  vercel: {
    direct: ["vercel:anthropic/claude-sonnet-5.6", "vercel:anthropic/claude-haiku-5.5"],
    letter: ["vercel:anthropic/claude-haiku-5.5", "vercel:openai/gpt-6-luna"],
    draw: ["vercel:anthropic/claude-sonnet-5.6", "vercel:anthropic/claude-haiku-5.5"],
  },
  gemini: { direct: ["gemini:gemini-3.5-flash-lite"], letter: ["gemini:gemini-3.5-flash-lite"], draw: ["gemini:gemini-3.5-flash-lite"] },
};
/** Models that failed this session: the next one on the list is asked instead. */
const out = new Set<string>();
let misses = 0, restUntil = 0;

function candidates(keys: UtilityKeys, kind: Kind): string[] {
  const chat = keys.selectedModel;
  const own = keys.utilityModel.trim();
  const { provider } = resolveModel(chat);
  const list = own ? [own] : provider === "openrouter" || provider === "vercel" || provider === "gemini" ? CREW[provider][kind] : [];
  return [...list, resolveUtilityModel(own, chat)].filter((m, i, a) => !!m && a.indexOf(m) === i && !out.has(m));
}

/** Free questions are paid for by us and free models are rationed to a few
 *  requests a minute: there the bubbles run on reflexes alone. */
export function crewAvailable(keys: UtilityKeys): boolean {
  const m = keys.selectedModel;
  if (!m || m === STARTER_MODEL_ID || ((/:free$/i.test(m) || /^vercel:.*-free$/i.test(m)) && !keys.utilityModel.trim()) || Date.now() < restUntil) return false;
  return providerConfigured(resolveModel(m).provider, keys);
}

export function crewAsk(getKeys: () => UtilityKeys): Ask {
  return async ({ system, user, maxTokens, kind, onText, signal }) => {
    let failed: unknown = new Error("no model for this");
    for (const model of candidates(getKeys(), kind).slice(0, 3)) {
      const keys = getKeys(), { adapter, provider, localId } = resolveModel(model);
      if (!providerConfigured(provider, keys)) continue;
      const messages = [{ role: "system", content: system }, { role: "user", content: user }];
      let text = "";
      try {
        const stream = steadyStream((s) => adapter.streamChat({
          model: localId, messages, signal: s, apiKey: providerKey(provider, keys),
          cacheStablePrefixCount: 1, sessionId: `bubbles-${kind}`,
          extraBody: provider === "nvidia" ? { ...nvidiaNoThinkingBody(localId), max_tokens: maxTokens }
            : provider === "openrouter" || provider === "vercel" ? { max_tokens: maxTokens, reasoning: { enabled: false } } : { max_tokens: maxTokens },
        }), { signal, idleMs: 20_000 });
        for await (const ev of stream) if (ev.type === "text") { text += ev.delta; onText?.(text); }
        if (text.trim()) { misses = 0; return text; }
        failed = new Error("empty answer");
      } catch (e) {
        if (signal?.aborted) throw e;
        failed = e;
        if (text.length > 40) return text;
      }
      out.add(model);
    }
    // Two whole rounds with no answer: leave it be for a while. Nobody asked
    // for this, so nobody is told.
    if (++misses >= 2) { restUntil = Date.now() + 5 * 60_000; misses = 0; out.clear(); }
    throw failed;
  };
}
