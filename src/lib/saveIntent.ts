/**
 * Did the person ask Chat to save something THIS turn?
 *
 * A plain question only gets an answer. Notes are written when the person
 * asks ("save that list to my notebook", "remember this", "add it to my
 * notes") or says yes to Chat's offer to save. A saved prompt that says
 * "save automatically" does not change that (docs/found-in-a-book/README.md).
 */

const ASK_TO_SAVE = new RegExp(
  [
    String.raw`\b(save|saving|remember|memori[sz]e|bookmark|jot|pin)\b`,
    String.raw`\b(note|write|jot|put|copy)\s+(it|this|that|these|those|them|the\s+\w+)\s+(down|in|into|to)\b`,
    String.raw`\b(note|write)\s+(down|that|this|it)\b`,
    String.raw`\b(make|take|add|create|keep)\s+(a\s+|some\s+)?(note|notes|record)\b`,
    String.raw`\b(add|put|file|store|keep|log|record|stick|send)\b[^.?!]{0,40}\b(note|notes|notebook|notebooks|memory)\b`,
    String.raw`\b(keep|store|record|log|file)\s+(it|this|that|these|those|them)\b`,
  ].join("|"),
  "i",
);

const NEGATED = /\b(don'?t|do not|never|no need to|without)\s+(\w+\s+){0,2}(save|saving|remember|note|store|keep|add)/i;

const YES = /^\s*(yes|yeah|yep|yup|sure|ok|okay|please|please do|do it|go ahead|go for it|sounds good|yes please|save it|ya|si|absolutely|definitely)\b[\s.!]*$/i;

/** Chat's last reply offered to save ("Want me to save this to your notebook?"). */
function offeredToSave(prevAssistant: string | null | undefined): boolean {
  if (!prevAssistant) return false;
  const tail = prevAssistant.slice(-400);
  return /\?/.test(tail) && /\b(save|note|notebook|remember|keep)\b/i.test(tail);
}

export function askedToSave(userText: string, prevAssistant?: string | null): boolean {
  const t = String(userText || "");
  if (!t.trim()) return false;
  if (NEGATED.test(t)) return false;
  if (ASK_TO_SAVE.test(t)) return true;
  return YES.test(t) && offeredToSave(prevAssistant);
}

/** What the model hears when it tries to save on a plain question. */
export const NOT_ASKED_TO_SAVE =
  "Not saved: the user asked a question, not for a note. Saving happens only when the user asks for it in their message (a saved prompt that says to save automatically does not change this). Answer the question; don't say anything was saved. You may offer in one short line at the end, e.g. \"Want me to save this to your notebook?\"";
