import React from "react";
import { useChatSettings } from "@/hooks/useChatSettings";
import { cachedMarket, resolveSaved } from "@/lib/modelMarket";
import { openModelPicker } from "@/lib/modelPickerNav";
import { openSetup } from "@/lib/setupNav";
import { modelProvider, providerConfigured } from "@/lib/providers/registry";
import "@/styles/model-chip.css";

/** Which model answers next, in Chat's top corner. Tapping it opens the picker. */
const ModelChip: React.FC = () => {
  const { selectedModel, apiKey, geminiApiKey, nvidiaKeyLast4, loaded } = useChatSettings();
  if (!loaded) return null;
  if (!selectedModel) {
    return (
      <button type="button" className="mp-chip" onClick={() => openSetup()} title="Choose what answers in Chat">
        <span className="mp-chip-off" aria-hidden />
        <span className="mp-chip-name">Choose a model</span>
      </button>
    );
  }
  const m = resolveSaved(selectedModel, [cachedMarket()?.models ?? []]);
  const ready = providerConfigured(modelProvider(selectedModel), { apiKey, geminiApiKey, nvidiaKeyLast4 });
  return (
    <button
      type="button"
      className="mp-chip"
      onClick={() => openModelPicker({ connect: !ready && modelProvider(selectedModel) === "openrouter" })}
      aria-label={`Chat model: ${m.name}${ready ? "" : ", not connected"}. Change model`}
      title={ready ? "Change the model that answers" : "Connect a provider to use this model"}
    >
      {!ready && <span className="mp-chip-off" aria-hidden />}
      {/* Keyed, so a new model arrives the way things arrive in this theme. */}
      <span key={selectedModel} className="mp-chip-name">{m.name}</span>
      <span className="material-symbols-outlined text-base leading-none" aria-hidden>expand_more</span>
    </button>
  );
};

export default ModelChip;
