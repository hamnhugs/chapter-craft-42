import React, { createContext, useContext, useEffect, useRef } from "react";
import { toast } from "sonner";
import { useApp } from "@/context/AppContext";
import { useChat } from "@/context/ChatContext";
import { useChatSettings } from "@/hooks/useChatSettings";
import { useReadAloud, type ReadAloudController } from "@/hooks/useReadAloud";
import { useHandsFree, type HandsFreeController } from "@/hooks/useHandsFree";
import { HANDS_FREE_OFF_NOTICE } from "@/lib/handsFreeStop";
import { parseModeCommand } from "@/lib/modeCommands";
import { PATIENCE_LABEL, useVoicePrefs, voicePrefs } from "@/lib/voicePrefs";
import { isNativeShell, takePendingWake, WAKE_PHRASE_EVENT } from "@/lib/nativeShell";
import { lastReply, parseVoiceNav, READER_TURN_EVENT, scrollByVoice, TAB_SPOKEN, type VoiceNav, type VoiceTab } from "@/lib/voiceNav";

/**
 * The app's voice: replies read aloud, and the hands-free conversation.
 *
 * It sits ABOVE the tabs on purpose. Both used to live in ChatPanel, which is
 * only mounted while Chat is the tab on screen, so when the AI opened a
 * notebook the panel unmounted, its cleanup ran, and hands-free was switched
 * off mid-conversation. Here a tab change is just a tab change.
 */
interface VoiceApi {
  readAloud: ReadAloudController;
  handsFree: HandsFreeController;
  /** "Go hands-free", typed: obeyed on the spot, inside the keypress that sent
   *  it. False = not a command, send it as a message. */
  typedCommand: (text: string) => boolean;
}

const VoiceContext = createContext<VoiceApi | null>(null);

export function useVoice(): VoiceApi {
  const v = useContext(VoiceContext);
  if (!v) throw new Error("useVoice needs a VoiceProvider above it");
  return v;
}

export const VoiceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { activeTab, activeBookId, setActiveTab } = useApp();
  const { sendMessage, takeBackTurn, messages } = useChat();
  const { voiceModel, handsFreeTtsRate } = useChatSettings();
  const readAloud = useReadAloud();
  const { speak, stop, pause, resume, isAudioActive } = readAloud;

  const { bargeIn } = useVoicePrefs(); // live: a session feels a change at once

  // "Go back": the tab before this one.
  const tabsRef = useRef({ now: activeTab, before: null as typeof activeTab | null });
  if (tabsRef.current.now !== activeTab) tabsRef.current = { now: activeTab, before: tabsRef.current.now };

  const readNav = (text: string): VoiceNav | null => {
    const nav = parseVoiceNav(text, { reading: activeTab === "viewer" && !!activeBookId });
    // Nowhere to go back to, or nothing said yet: let the model make sense of it.
    if (nav?.kind === "repeat" && !lastReply(messages)) return null;
    return nav?.kind === "back" && !tabsRef.current.before ? null : nav;
  };

  const obey = (text: string): string | null => {
    const mode = parseModeCommand(text, true);
    if (mode && "patience" in mode) {
      voicePrefs.set("patience", mode.patience);
      return `Okay. ${PATIENCE_LABEL[mode.patience]}.`;
    }
    if (mode && "handsFree" in mode && mode.handsFree) return "Hands-free is already on.";
    const nav = readNav(text);
    if (!nav) return null;
    switch (nav.kind) {
      case "tab":
        setActiveTab(nav.tab);
        return TAB_SPOKEN[nav.tab];
      case "back": {
        const to = tabsRef.current.before!;
        setActiveTab(to);
        return TAB_SPOKEN[to as VoiceTab] ?? "Back.";
      }
      case "repeat":
        // Spoken like any reply; useReadAloud still has its audio.
        return lastReply(messages)!.text;
      case "scroll":
        return scrollByVoice(nav.to) ? "" : "There's nothing to scroll here.";
      case "page":
      case "page-number":
        window.dispatchEvent(new CustomEvent(READER_TURN_EVENT, {
          detail: nav.kind === "page" ? { delta: nav.delta } : { page: nav.page },
        }));
        return "";
    }
  };

  const handsFree = useHandsFree({
    // endSession lets Chat close hands-free when asked to (change_modes).
    onUtterance: (text, ctl) => sendMessage(text, { voiceMode: true, modelOverride: voiceModel || undefined, endHandsFree: ctl.endSession }),
    takeBack: takeBackTurn,
    onLeftover: (text) => toast("Hands-free is off. This was not sent:", {
      description: `“${text}”`,
      duration: 20_000,
      action: { label: "Send", onClick: () => { void sendMessage(text).catch(() => { /* it says so itself */ }); } },
    }),
    localCommand: obey,
    isCommand: (text) => parseModeCommand(text, true) !== null || readNav(text) !== null,
    // Hands-free has its own speech speed (read-aloud buttons keep ttsRate).
    speak: (text, opts) => speak(text, { ...opts, rate: handsFreeTtsRate || undefined }),
    stopSpeaking: stop,
    pauseSpeaking: pause,
    resumeSpeaking: resume,
    isAudioActive,
    bargeIn,
  });

  // Wake phrase (Android app): "activate hands free mode" was heard, on any
  // tab. The confirmation is spoken BEFORE start() so the session's first
  // listen waits behind it (the mic gate) instead of hearing it.
  const latest = useRef({ handsFree, speak, rate: handsFreeTtsRate });
  latest.current = { handsFree, speak, rate: handsFreeTtsRate };
  useEffect(() => {
    if (!isNativeShell) return;
    const startFromWake = () => {
      if (!takePendingWake()) return;
      const v = latest.current;
      if (v.handsFree.active) return;
      try { v.speak("Hands-free is on.", { rate: v.rate || undefined }); } catch { /* still start */ }
      v.handsFree.start();
    };
    startFromWake(); // heard before the app had finished loading
    window.addEventListener(WAKE_PHRASE_EVENT, startFromWake);
    return () => window.removeEventListener(WAKE_PHRASE_EVENT, startFromWake);
  }, []);

  const typedCommand = (text: string): boolean => {
    const mode = parseModeCommand(text, handsFree.active);
    if (!mode) return false;
    if ("patience" in mode) {
      voicePrefs.set("patience", mode.patience);
      toast.success(`When you pause: ${PATIENCE_LABEL[mode.patience]}`);
    } else if (!mode.handsFree) {
      handsFree.stop();
      toast(handsFree.active ? HANDS_FREE_OFF_NOTICE : "Hands-free is already off.");
    } else if (handsFree.active) {
      toast("Hands-free is already on. Just talk.");
    } else {
      // Said only once the mic has really opened, and before it listens, so it
      // does not hear itself. A refusal shows its own message.
      void handsFree.startHeld().then((mic) => {
        if (mic === "unsupported") toast.error("Hands-free needs speech recognition. Try Chrome or Edge.");
        else handsFree.release("Hands-free is on.");
      });
    }
    return true;
  };

  return <VoiceContext.Provider value={{ readAloud, handsFree, typedCommand }}>{children}</VoiceContext.Provider>;
};
