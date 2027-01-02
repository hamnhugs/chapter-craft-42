// One small question to the background model, with whatever key there is.

import { resolveUtilityModel } from "@/lib/chatHistory";
import { nvidiaNoThinkingBody } from "@/lib/nvidiaCatalog";
import { NO_MODEL_MESSAGE, providerConfigured, providerKey, resolveModel } from "@/lib/providers/registry";
import { freeState, freeUtilityModel, isPaidModel, noteRefusal } from "@/lib/freeMode";

export interface UtilityKeys { selectedModel: string; utilityModel: string; apiKey: string; geminiApiKey: string; vercelApiKey: string; nvidiaKeyLast4: string }

export async function utilityAsk(keys: UtilityKeys, system: string, user: string, maxTokens: number, signal?: AbortSignal): Promise<string> {
  const chosen = resolveUtilityModel(keys.utilityModel, keys.selectedModel);
  // Free mode: a background job never spends money that isn't there, and
  // never takes the few requests a free chat model has.
  const model = freeState().on && isPaidModel(chosen) ? freeUtilityModel(keys) ?? "" : chosen;
  const { adapter, provider, localId } = resolveModel(model);
  if (!model || !providerConfigured(provider, keys)) throw new Error(NO_MODEL_MESSAGE);
  try {
    return await adapter.completeChat({
      model: localId,
      maxTokens,
      apiKey: providerKey(provider, keys),
      extraBody: provider === "nvidia" ? nvidiaNoThinkingBody(localId) : undefined,
      signal,
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    });
  } catch (e) {
    // What the account says counts for the conversation too.
    noteRefusal(model, (e as { code?: string })?.code, (e as Error)?.message);
    throw e;
  }
}
