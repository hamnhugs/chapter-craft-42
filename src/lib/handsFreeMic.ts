// Will the browser really open the microphone?
//
// Hands-free can be asked for in words, so the start may come seconds after
// the last tap. Chrome opens the mic without a tap once the site has
// permission; Safari's recogniser wants a tap; a blocked or unanswered
// permission stops both. Nothing says beforehand which it will be, so the
// recogniser is started and its own answer is believed. Until then nobody may
// say hands-free is on. The rules, with sources: docs/chat-fixes/voice.md.

import { toast } from "sonner";
import { isNativeShell } from "@/lib/nativeShell";

/** "waiting": the permission question is on screen, unanswered. */
export type MicAnswer = "open" | "refused" | "waiting";

const ANSWER_MS = 2500;

export interface MicCheck {
  /** What is known soon enough to tell someone. */
  soon: Promise<MicAnswer>;
  /** The real answer, however long the permission question stays up. */
  final: Promise<"open" | "refused">;
  cancel: () => void;
}

/** Opens a recogniser, sees whether it starts, and closes it again. Call it
 *  straight from the tap or keypress where there is one. */
export function checkMic(SR: new () => any): MicCheck {
  let r: any = null;
  const close = () => {
    const was = r;
    r = null;
    if (!was) return;
    was.onstart = was.onerror = was.onend = null;
    try { if (was.abort) was.abort(); else was.stop(); } catch { /* already closed */ }
  };
  const final = new Promise<"open" | "refused">((resolve) => {
    const answer = (a: "open" | "refused") => { close(); resolve(a); };
    try {
      r = new SR();
      r.onstart = () => answer("open");
      // Only a refusal is a refusal. A busy mic or a lost connection is retried
      // by the session itself.
      r.onerror = (e: any) => answer(/^(?:not-allowed|service-not-allowed)$/.test(String(e?.error)) ? "refused" : "open");
      r.onend = () => answer("refused");
      r.start();
    } catch { answer("refused"); }
  });
  const soon = Promise.race([final, new Promise<MicAnswer>((res) => { setTimeout(() => res("waiting"), ANSWER_MS); })]);
  return { soon, final, cancel: close };
}

/** The mic was refused: what to do about it, and one button to do it. */
export async function sayMicRefused(start: () => void): Promise<void> {
  let blocked = false;
  try { blocked = (await navigator.permissions.query({ name: "microphone" as PermissionName })).state === "denied"; } catch { /* not every browser says */ }
  toast.error("Hands-free is not on", {
    id: "hands-free-refused",
    duration: 60_000,
    description: isNativeShell
      ? "Android is blocking the microphone. Allow it for BookWorm in the phone's app settings, then tap Start."
      : blocked
        ? "This browser is blocking the microphone here. Allow it with the icon beside the web address, then tap Start."
        : "Your browser wants a tap before it opens the microphone.",
    action: { label: "Start", onClick: start },
  });
}
