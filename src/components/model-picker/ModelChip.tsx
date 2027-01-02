import React from "react";
import { useChatSettings } from "@/hooks/useChatSettings";
import { resolveSaved } from "@/lib/modelMarket";
import { cachedLists } from "@/lib/shops";
import { openModelPicker } from "@/lib/modelPickerNav";
import { openSetup } from "@/lib/setupNav";
import { modelProvider, providerConfigured } from "@/lib/providers/registry";
import { creditsAnswer, dollars, useCredits } from "@/lib/credits";
import { useStarter } from "@/lib/starter";
import "@/styles/model-chip.css";

/** Which model answers next, in Chat's top corner. Tapping it opens the picker. */
const ModelChip: React.FC = () => {
  const { selectedModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4, loaded } = useChatSettings();
  const starter = useStarter();
  const credits = useCredits();
  if (!loaded) return null;
  if (!selectedModel) {
    return (
      <button type="button" className="mp-chip" onClick={() => openSetup()} title="Choose what answers in Chat">
        <span className="mp-chip-off" aria-hidden />
        <span className="mp-chip-name">Choose a model</span>
      </button>
    );
  }
  if (modelProvider(selectedModel) === "starter" && credits && creditsAnswer(credits)) {
    return (
      <button type="button" className="mp-chip" onClick={() => openSetup("connect")} title="Your credits answer with a stronger model. See Settings, Account.">
        <span className="mp-chip-name">{dollars(credits.usd)} of credits</span>
      </button>
    );
  }
  if (modelProvider(selectedModel) === "starter") {
    return (
      <button type="button" className="mp-chip" onClick={() => openSetup("connect")} title="Your first questions are free. Tap to keep going after them.">
        {starter && !starter.open && <span className="mp-chip-off" aria-hidden />}
        <span key={starter?.left} className="mp-chip-name">
          {!starter ? "Free questions" : starter.open ? `${starter.left} free ${starter.left === 1 ? "question" : "questions"} left` : "Keep asking"}
        </span>
      </button>
    );
  }
  const m = resolveSaved(selectedModel, cachedLists());
  const ready = providerConfigured(modelProvider(selectedModel), { apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 });
  return (
    <button
      type="button"
      className="mp-chip"
      onClick={() => openModelPicker({ connect: !ready && ["openrouter", "vercel"].includes(modelProvider(selectedModel)) })}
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
