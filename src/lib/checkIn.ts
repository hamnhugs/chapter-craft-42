// "Are you there?" "I think I lost you." "Can you hear me?"
//
// A check-in only needs to hear that someone is still there, and it used to
// wait for the whole round trip to the model (notes, highlights, book text)
// to be told so, in the words of a written assistant. Said on its own, it is
// answered here at once, the way a person on a call would, and nothing is
// sent. Anything more than a check-in ("are you there? what about chapter
// two") is not matched and goes to the model as before.

import { normalizeSpeech } from "@/lib/turnEnd";

const LEAD = "(?:(?:hey|hi|hello|um|uh|oh|so|okay|ok|sorry|wait|i think|i guess|i mean)\\s+)*";
const ASK =
  "(?:are you (?:still )?(?:there|here|with me)|you (?:still )?there|can you (?:still )?hear me|did i lose you|(?:i )?(?:think i )?lost you|have i lost you|hello(?: hello)*|anyone there)";
const TAIL = "(?:\\s+(?:sorry|still|again|there|now|i think|or what|anymore))*";
const CHECK_IN = new RegExp(`^${LEAD}${ASK}${TAIL}$`);

/** The whole utterance is only a check-in. */
export const isCheckIn = (said: string): boolean => CHECK_IN.test(normalizeSpeech(said));

const LINES = ["Yep, I'm here. Go ahead.", "Still here. Go on.", "Yeah, I'm with you. Go ahead."];
let turn = 0;
/** What to say back: short, and never the same twice running. */
export const checkInReply = (): string => LINES[turn++ % LINES.length];
