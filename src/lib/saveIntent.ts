/**
 * Did the person ask Chat to save something THIS turn?
 *
 * A plain question only gets an answer. Notes are written when the person
 * asks ("save that list to my notebook", "remember this", "add it to my
 * notes"), says yes to Chat's offer to save, or has given a STANDING
 * instruction: a saved prompt, or an earlier message, that says to save
 * automatically (docs/autosave-no-repeat.md). Until 2026-12-25 the standing
 * instruction was overruled, so automatic saving only worked on messages that
 * happened to contain a word like "save".
 */

const ASK_TO_SAVE = new RegExp(
  [
    String.raw`\b(save|saving|remember|memori[sz]e|bookmark|jot|pin)\b`,
    String.raw`\b(note|write|jot|put|copy)\s+(it|this|that|these|those|them|the\s+\w+)\s+(down|in|into|to)\b`,
    String.raw`\b(note|write)\s+(down|that|this|it)\b`,
    String.raw`\b(make|take|add|create|keep)\s+(a\s+|some\s+)?(note|notes|record)\b`,
    String.raw`\b(add|put|file|store|keep|log|record|stick|send|write|copy|collect)\b[^.?!]{0,40}\b(note|notes|notebook|notebooks|memory)\b`,
    String.raw`\b(make|create|start|build)\s+(me\s+)?(a\s+|another\s+)?(new\s+)?notebook\b`,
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

const STANDING_WHEN = /\b(auto-?sav\w*|automatic(ally)?|autonomous(ly)?|proactively|always|whenever|every time|each time|from now on|as (we|you|i) go|for (each|every)|every|without (\w+\s+){0,3}(asking|being asked|confirmation|permission))\b/i;
const STANDING_SAVE = /\b(auto-?sav\w*|save|saving|store|record|log|capture|file|take|keep|create|add)\b/i;
const STANDING_WHAT = /\b(notes?|notebooks?|memory|memories|neurons?|pointers?|cards?|facts?|takeaways|key (points|ideas|concepts)|concepts?|insights?|auto-?sav\w*)\b/i;
const STANDING_OFF = /\b(stop|quit|turn off|disable)\b|\b(don'?t|do not|never|no)\s+(\w+\s+){0,3}(auto\w*|sav\w*|store|record|take|keep|create|add|capture)\b|\bnever automatically\b|\bonly\s+(\w+\s+){0,3}(when|if)\s+(i|the user|asked)\b/i;
/** Talking ABOUT automatic saving, not asking for it. */
const STANDING_TALK = /\b(why|fail(s|ed|ing)?|broken|bug|didn'?t|doesn'?t|isn'?t|not working)\b/i;

/**
 * Does this text give a standing instruction about saving? "on" for "save
 * notes automatically as we go", "off" for "stop saving notes
 * automatically", null when it says nothing. Read sentence by sentence, so
 * "do NOT save raw summaries" beside "automatically save a pointer" does not
 * switch it off.
 */
export function standingSaveSignal(text: string | null | undefined): "on" | "off" | null {
  let off = false;
  for (const s of String(text || "").match(/[^.!?\n]+[.!?]*/g) || []) {
    if (!STANDING_WHEN.test(s) || !STANDING_SAVE.test(s) || !STANDING_WHAT.test(s) || STANDING_TALK.test(s)) continue;
    if (/\?\s*$/.test(s) && !/^\s*(and\s+|please\s+)?(can|could|would|will) you\b/i.test(s)) continue;
    if (STANDING_OFF.test(s)) { off = true; continue; }
    return "on";
  }
  return off ? "off" : null;
}

/** Standing permission for this turn. The latest thing the user said in the
 *  conversation wins over the saved prompt. */
export function savesAutomatically(promptText: string | null | undefined, userMessages: readonly string[]): boolean {
  for (let i = userMessages.length - 1; i >= 0; i--) {
    const signal = standingSaveSignal(userMessages[i]);
    if (signal) return signal === "on";
  }
  return standingSaveSignal(promptText) === "on";
}

/** The user said not to save THIS time. Beats a standing instruction. */
export function askedNotToSave(userText: string): boolean {
  return NEGATED.test(String(userText || ""));
}

/** What the model hears when it tries to save on a plain question. */
export const NOT_ASKED_TO_SAVE =
  "Not saved: the user asked a question, not for a note. Saving happens only when the user asks for it, in their message or in a standing instruction. Don't say anything was saved. If you have already answered, don't answer again; otherwise answer now. You may offer in one short line at the end, e.g. \"Want me to save this to your notebook?\"";
