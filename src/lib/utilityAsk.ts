// One small question to the background model, with whatever key there is.

import { resolveUtilityModel } from "@/lib/chatHistory";
import { nvidiaNoThinkingBody } from "@/lib/nvidiaCatalog";
import { NO_MODEL_MESSAGE, providerConfigured, providerKey, resolveModel } from "@/lib/providers/registry";

export interface UtilityKeys { selectedModel: string; utilityModel: string; apiKey: string; geminiApiKey: string; vercelApiKey: string; nvidiaKeyLast4: string }

export async function utilityAsk(keys: UtilityKeys, system: string, user: string, maxTokens: number, signal?: AbortSignal): Promise<string> {
  const model = resolveUtilityModel(keys.utilityModel, keys.selectedModel);
  const { adapter, provider, localId } = resolveModel(model);
  if (!model || !providerConfigured(provider, keys)) throw new Error(NO_MODEL_MESSAGE);
  return adapter.completeChat({
    model: localId,
    maxTokens,
    apiKey: providerKey(provider, keys),
    extraBody: provider === "nvidia" ? nvidiaNoThinkingBody(localId) : undefined,
    signal,
    messages: [{ role: "system", content: system }, { role: "user", content: user }],
  });
}
