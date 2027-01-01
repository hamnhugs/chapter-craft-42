// The model behind the screen agent: the one chosen for Chat, asked for one
// small answer at a time. A picture goes to it only if it can see; otherwise to
// the model chosen for pictures, if there is one.

import { acceptsForcedTool } from "@/lib/claimCheck";
import { cachedMarket } from "@/lib/modelMarket";
import { vercelRow } from "@/lib/vercelCatalog";
import { nvidiaModelInfo, nvidiaNoThinkingBody } from "@/lib/nvidiaCatalog";
import type { AgentBrain } from "@/lib/phone/screenAgent";
import { NO_MODEL_MESSAGE, providerConfigured, providerKey, providerLabel, resolveModel } from "@/lib/providers/registry";
import { steadyStream } from "@/lib/providers/steadyStream";

export interface ScreenModelPick { model: string; visionModel: string; apiKey: string; geminiApiKey: string; vercelApiKey: string; nvidiaKeyLast4: string }

/** Can it look at a picture? When that is not known: no. */
export function canSee(id: string): boolean {
  if (!id) return false;
  const { provider, localId } = resolveModel(id);
  if (provider === "gemini" || provider === "starter") return true;
  if (provider === "nvidia") return nvidiaModelInfo(localId).caps.vision;
  if (provider === "vercel") return vercelRow(localId)?.inputs.includes("image") === true;
  return cachedMarket()?.models.find((m) => m.id === id)?.vision === true;
}

type Args = Record<string, unknown>;
/** The last {"do": …} in some text: small models write the call out instead of
 *  making it. What it asks for is checked like any other. */
export function actInText(text: string): Args | null {
  for (let from = text.lastIndexOf("{"); from >= 0; from = from ? text.lastIndexOf("{", from - 1) : -1) {
    for (let to = text.indexOf("}", from); to >= 0; to = text.indexOf("}", to + 1)) {
      try {
        const o = JSON.parse(text.slice(from, to + 1));
        const a = o?.do ? o : o?.arguments?.do ? o.arguments : null;
        if (a) return a;
      } catch { /* a longer piece may read */ }
    }
  }
  return null;
}

export function makeBrain(get: () => ScreenModelPick): AgentBrain {
  const usable = (id: string) => !!id && providerConfigured(resolveModel(id).provider, get());
  const eyes = () => { const p = get(); return canSee(p.model) ? p.model : usable(p.visionModel) ? p.visionModel : ""; };
  return {
    ready: () => usable(get().model),
    sees: () => !!eyes(),
    async next({ messages, tools, image, force, signal }) {
      const p = get();
      const model = (image && eyes()) || p.model;
      if (!model) throw new Error(NO_MODEL_MESSAGE);
      const { adapter, provider, localId } = resolveModel(model);
      if (!providerConfigured(provider, p)) throw new Error(`${providerLabel(provider)} needs its key in Settings.`);
      // Some NVIDIA models take a picture or tools, not both; then the call comes as text.
      const bare = provider === "nvidia" && image && nvidiaModelInfo(localId).imagesDisableTools === true;
      const sent = bare ? [...messages, { role: "user", content: "Answer with JSON only, like {\"do\":\"tap\",\"n\":3}. The fields are: do (open_app, tap, long_press, type, scroll, key, wait, ask, say, done, give_up), n, text, app, dir, key, seconds, x, y, note." }] : messages;
      const stream = steadyStream((s) => adapter.streamChat({
        model: localId, messages: sent, tools: bare ? undefined : tools,
        toolChoice: !bare && force && acceptsForcedTool(model) ? { type: "function", function: { name: "act" } } : undefined,
        signal: s, apiKey: providerKey(provider, p),
        extraBody: provider === "nvidia" ? nvidiaNoThinkingBody(localId) : provider === "openrouter" || provider === "vercel" ? { reasoning: { effort: "low" } } : undefined,
      }), { signal, idleMs: 60_000 });
      let text = "";
      const calls = new Map<number, { name: string; args: string }>();
      for await (const ev of stream) {
        if (ev.type === "text") text += ev.delta;
        else if (ev.type === "tool_call_delta") {
          const c = calls.get(ev.index) ?? { name: "", args: "" };
          if (ev.name) c.name = ev.name;
          c.args += ev.argsDelta ?? "";
          calls.set(ev.index, c);
        }
      }
      // One thing at a time: a second call was made without seeing the first one's screen.
      const first = [...calls.entries()].sort((a, b) => a[0] - b[0])[0]?.[1];
      let args: Args | null = null;
      if (first) { try { const o = JSON.parse(first.args || "{}"); args = o && typeof o === "object" ? o : null; } catch { args = actInText(first.args); } }
      return { args: args ?? actInText(text), text };
    },
  };
}
