import { useMemo } from "react";
import { useChat } from "@/context/ChatContext";
import { resolvePocketCaption, type PocketCaption } from "@/lib/sprite/pocketCaption";
import type { HandsFreeController } from "@/hooks/useHandsFree";

/** What the pocket screen shows under the worm. The ordering lives in
 *  lib/sprite/pocketCaption.ts; this only gathers the signals. Note it is the
 *  whole assistant message, not `speakProgress.text`: the point of that
 *  screen is reading the answer AFTER the voice has finished, so a fragment
 *  that disappears with the audio was the wrong thing to show. */
export function usePocketCaption(handsFree: HandsFreeController): PocketCaption | null {
  const { messages } = useChat();
  return useMemo(() => {
    let lastUserText: string | null = null;
    let lastUserId: string | null = null;
    let assistantText: string | null = null;
    let assistantId: string | null = null;
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (!assistantText && m.role === "assistant" && m.content?.trim()) {
        assistantText = m.content;
        assistantId = m.id ?? `a${i}`;
      }
      if (!lastUserText && m.role === "user" && m.content?.trim()) {
        lastUserText = m.content;
        lastUserId = m.id ?? `u${i}`;
      }
      if (assistantText && lastUserText) break;
    }
    return resolvePocketCaption({
      handsFreeActive: handsFree.active,
      state: handsFree.state,
      interim: handsFree.interim,
      saying: handsFree.saying,
      assistantText,
      assistantId,
      lastUserText,
      lastUserId,
    });
  }, [handsFree.active, handsFree.state, handsFree.interim, handsFree.saying, messages]);
}
