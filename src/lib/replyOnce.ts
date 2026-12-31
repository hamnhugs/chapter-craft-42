/**
 * One answer per reply (docs/autosave-no-repeat.md).
 *
 * A model may write its whole answer and THEN call a tool. The loop sends the
 * tool's result back and asks for more, and the model, seeing the question
 * and a result, answers again in other words. Two guards:
 *
 *  1. Nothing left to say: the answer is on screen and the round only filed
 *     notes, successfully, on a standing instruction. The turn ends there;
 *     the saved-note card is the receipt.
 *  2. Otherwise the tool result carries ALREADY_ANSWERED_NOTE.
 */

/** Tools that only file things away: their success needs no second reply. */
const FILING_TOOLS = new Set(["create_memory_entry", "update_memory_entry", "link_memory_entries"]);

/** Prose this long is an answer; shorter is "let me check that". */
const ANSWER_MIN_CHARS = 160;

/** The closing words announce more to come. */
const MORE_TO_COME = /(\b(let me|i['’]?ll|i will|i['’]?m going to|i am going to|now i|next,? i|one moment|hold on)\b[^.!?\n]*[.!?…]?|[:…]|\.\.\.)\s*$/i;

/** Does this prose already answer, rather than narrate the next step? */
export function readsAsAnswer(prose: string): boolean {
  const t = String(prose || "").trim();
  return t.length >= ANSWER_MIN_CHARS && !MORE_TO_COME.test(t);
}

export function nothingLeftToSay(o: {
  /** An answer is on screen, from this round or an earlier one. */
  answered: boolean;
  /** The user's own message asked for a save: more steps may follow it. */
  askedInMessage: boolean;
  calls: ReadonlyArray<{ name: string; ok: boolean }>;
}): boolean {
  return o.answered && !o.askedInMessage && o.calls.length > 0 && o.calls.every((c) => c.ok && FILING_TOOLS.has(c.name));
}

export const ALREADY_ANSWERED_NOTE =
  "The text you wrote before this call is already on the user's screen. Don't write it again, reword it or sum it up. Add only what this result changes or adds; if that is nothing, reply with one short line at most.";

/** Put the note FIRST in a tool result, so a length cut can't drop it. */
export function withAnsweredNote(result: unknown): unknown {
  return result && typeof result === "object" && !Array.isArray(result)
    ? { reply_note: ALREADY_ANSWERED_NOTE, ...(result as Record<string, unknown>) }
    : { reply_note: ALREADY_ANSWERED_NOTE, result };
}
