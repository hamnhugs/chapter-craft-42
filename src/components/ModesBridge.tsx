import React, { useEffect, useRef } from "react";
import { useChat } from "@/context/ChatContext";
import { useTheme } from "@/context/ThemeContext";
import { useVoice } from "@/context/VoiceContext";
import { useChatSettings } from "@/hooks/useChatSettings";
import { usePlan } from "@/hooks/usePlan";
import { expressionLevel } from "@/lib/expression/store";
import { getMemoryMode, setMemoryMode } from "@/lib/knowledgeApi";
import { registerModes, type ModeChange, type ModeState } from "@/lib/modesTool";
import { isNativeShell, nativeBarge } from "@/lib/nativeShell";
import { useVoicePrefs, voicePrefs } from "@/lib/voicePrefs";
import type { ThemeId } from "@/lib/themes";

/** Hands the app's switches to Chat's change_modes tool (lib/modesTool.ts).
 *  Draws nothing. */
const ModesBridge: React.FC = () => {
  const chat = useChat();
  const settings = useChatSettings();
  const theme = useTheme();
  const { handsFree } = useVoice();
  const { isPaid } = usePlan();
  const prefs = useVoicePrefs();
  const latest = useRef({ chat, settings, theme, handsFree, isPaid, prefs });
  latest.current = { chat, settings, theme, handsFree, isPaid, prefs };

  // A session Chat started waits for the reply that is still being written.
  const held = useRef(false);
  const { isLoading } = chat;
  useEffect(() => {
    if (isLoading || !held.current) return;
    held.current = false;
    // The newest reply, unless it is older than the request (a stopped turn).
    const m = [...chat.messages].reverse().find((x) => !x.displayOnly);
    const words = m?.role === "assistant" ? m.content?.trim() || m.toolEvents?.at(-1)?.summary : "";
    latest.current.handsFree.release(words || "Hands-free is on.");
  }, [isLoading, chat.messages]);

  useEffect(() => {
    const now = async (): Promise<ModeState> => {
      const memory = await getMemoryMode().catch(() => "recording" as const);
      const l = latest.current;
      return {
        hands_free: l.handsFree.active,
        read_aloud: l.settings.autoReadReplies,
        deep_research: l.isPaid && l.chat.chatDeepResearch,
        off_the_record: memory === "retrieval",
        when_i_pause: l.prefs.patience,
        interrupt_by_talking: l.prefs.bargeIn && (!isNativeShell || nativeBarge()),
        pocket_screen: l.prefs.pocket,
        talk_while_working: l.prefs.company,
        hands_free_speed: l.settings.handsFreeTtsRate,
        reading_speed: l.settings.ttsRate,
        reply_sentences: l.settings.maxReplySentences,
        theme: l.theme.themeId,
        expression: expressionLevel.get(),
      };
    };
    return registerModes({
      read: now,
      apply: async (c: ModeChange) => {
        const { settings: s, chat: t, theme: look, isPaid: paid } = latest.current;
        const not: Partial<Record<keyof ModeState, string>> = {};
        if (c.read_aloud !== undefined) s.setAutoReadReplies(c.read_aloud);
        if (c.deep_research !== undefined) {
          if (c.deep_research && !paid) not.deep_research = "it is a Pro feature";
          else { t.setChatDeepResearch(c.deep_research); t.setVoiceDeepResearch(c.deep_research); }
        }
        if (c.off_the_record !== undefined) {
          try { await setMemoryMode(c.off_the_record ? "retrieval" : "recording"); } catch { not.off_the_record = "it could not be saved"; }
        }
        if (c.when_i_pause) voicePrefs.set("patience", c.when_i_pause);
        if (c.interrupt_by_talking !== undefined) {
          if (c.interrupt_by_talking && isNativeShell && !nativeBarge()) not.interrupt_by_talking = "it needs version 4.9 or newer of the Android app";
          else voicePrefs.set("bargeIn", c.interrupt_by_talking);
        }
        if (c.pocket_screen !== undefined) voicePrefs.set("pocket", c.pocket_screen);
        if (c.talk_while_working !== undefined) voicePrefs.set("company", c.talk_while_working);
        if (c.hands_free_speed) s.setHandsFreeTtsRate(c.hands_free_speed);
        if (c.reading_speed) s.setTtsRate(c.reading_speed);
        if (c.reply_sentences !== undefined) s.setMaxReplySentences(c.reply_sentences);
        if (c.expression) expressionLevel.set(c.expression);
        if (c.theme) look.setThemeId(c.theme as ThemeId);
        // Believe the app, not the request: wait for each to read back.
        const asked = (Object.keys(c) as Array<keyof ModeChange>).filter((k) => !(k in not));
        for (let i = 0; i < 20; i++) {
          await new Promise((r) => setTimeout(r, 50));
          const state = await now();
          const wrong = asked.filter((k) => state[k] !== c[k]);
          if (!wrong.length) break;
          if (i === 19) for (const k of wrong) not[k] = "the app did not take it";
        }
        return not;
      },
      startHandsFree: () => {
        held.current = true;
        const p = latest.current.handsFree.startHeld();
        void p.then((a) => { if (a === "refused" || a === "unsupported") held.current = false; });
        return p;
      },
      stopHandsFree: () => { held.current = false; latest.current.handsFree.stop(); },
    });
  }, []);

  return null;
};

export default ModesBridge;
