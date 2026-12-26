// Is the speaker finished, or just breathing?
//
// Hands-free used to send whatever it had the moment the browser's recogniser
// closed, and the recogniser closes on a pause: a breath mid-sentence was sent
// as a whole message. Now a pause only starts a wait, and the WORDS so far
// decide how long it is. "Tell me about the" is held much longer than "What
// happens in chapter two?". Any new word starts the wait over.
//
// The waits are tuned on real speech, not guessed: 1,755 mid-thought pauses
// and 1,738 finished turns in LiveKit's eot-bench. The same recordings are why
// there is no audio model here. The method, the numbers and what was turned
// down are in docs/hands-free-everywhere/README.md.
//
// English only, like the recogniser (rec.lang = "en-US"). Another language
// would fall into "unsure", which is the safe middle.

export type TurnGuess =
  /** Reads as a whole thought: a question, a yes, a thank-you. */
  | "done"
  /** Could go either way. */
  | "unsure"
  /** Stops on a word that needs another one, or asks for a moment. */
  | "unfinished";

export type Patience = "quick" | "normal" | "patient";

const words = (s: string) => s.split(" ").filter(Boolean);
const setOf = (s: string) => new Set(words(s));

/** Nobody ends a request on one of these. Particles that do end sentences
 *  ("turn it on", "look it up", "read it over") are left out on purpose. */
const NEEDS_MORE = setOf(
  "the a an my your his her their our its and or but so because cause cuz if when while although though unless until " +
  "whether than as of to from with without into onto between about for at by during through toward towards against per via " +
  "i we they he she i'm i'll i'd i've we're we'll we've they're he's she's it's there's that's who's what's where's " +
  "is are was were be been being has have had do does did can could will would should might may must " +
  "gonna wanna gotta trying going want wanted wants need needed needs let's called named " +
  "very really quite pretty just also like maybe basically actually probably some any every each both either neither " +
  "um uh umm uhh uhm erm hmm er ah mm well then plus including especially",
);

/** Questions really do end on these ("what is it about", "who is it for"). */
const ENDS_A_QUESTION = setOf(
  "about for from with to of at by like through into is are was were am do does did can could will would should have has had need want mean going then",
);

/** Asking for a moment. Said on its own or at the end of what came before. */
const HOLD_ON =
  /(?:^|\s)(?:hold on|hang on|wait|one (?:second|sec|moment|minute)|(?:give|gimme) (?:me )?(?:a|one) (?:second|sec|moment|minute)|just a (?:second|sec|moment|minute)|let me (?:think|see|check|look)(?: about (?:it|that|this))?|how do i (?:say|put) (?:this|it)|what(?:'s| is) (?:it|the word|that word))$/;

const QUESTION = /^(?:(?:and|so|but|okay|ok|hey|well|now|um|uh) )*(?:what|what's|whats|who|who's|when|where|where's|why|how|how's|which|is|are|was|were|do|does|did|can|could|will|would|should|have|has)\b/;

/** Whole answers and sign-offs. Matched against the entire utterance. */
const WHOLE_ANSWER =
  /^(?:(?:yes|yeah|yep|yup|no|nope|nah|okay|ok|sure|right|correct|exactly|perfect|great|cool|thanks|thank you|please|do it|go ahead|go for it|sounds good|that's (?:right|fine|it|all|correct|good)|got it|never ?mind|stop|next|continue|keep going|go on|again|say that again|repeat that)(?: |$))+$/;

const SIGN_OFF = /\b(?:please|thanks|thank you|right now|that's it|that's all)$/;

/** Sentences that are whole although their last word is on the list above:
 *  "yes it is", "I'd like that as well", "please do". */
const WHOLE_ANYWAY =
  /(?:\bas well|\bplease do|(?:^|\b(?:yes|yeah|yep|no|nope|sure|okay|ok) )(?:i|it|we|you|they|he|she|that|there) (?:is|are|was|were|am|do|does|did|can|could|will|would|should|have|has))$/;

/** Past this many words an opening "is that…" says nothing about how the
 *  sentence is going to end. */
const QUESTION_MAX_WORDS = 18;

export function normalizeSpeech(text: string): string {
  return String(text || "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Nothing but "um". Not a message, however long the silence after it. */
export function isOnlyFiller(text: string): boolean {
  const w = words(normalizeSpeech(text));
  return w.every((x) => /^(?:u+h*m+|u+h+|e+r+m*|h*m+|a+h+)$/.test(x));
}

export function guessTurn(text: string): TurnGuess {
  const raw = String(text || "").trim();
  const t = normalizeSpeech(raw);
  const w = words(t);
  if (!w.length) return "unfinished";
  if (HOLD_ON.test(t)) return "unfinished";
  // Recognisers that punctuate: a trailing comma or dash is a voice left
  // hanging. A full stop is NOT trusted the other way round, because they put
  // one after any fragment.
  if (/(?:[,\-–—:;]|\.{2,}|…)$/.test(raw)) return "unfinished";
  if (WHOLE_ANSWER.test(t)) return "done";
  const last = w[w.length - 1];
  const question = w.length >= 4 && w.length <= QUESTION_MAX_WORDS && QUESTION.test(t);
  if (WHOLE_ANYWAY.test(t)) return "unsure";
  if (NEEDS_MORE.has(last)) {
    return question && ENDS_A_QUESTION.has(last) ? "unsure" : "unfinished";
  }
  if (SIGN_OFF.test(t)) return "done";
  if (question) return "done";
  return "unsure";
}

/** Quiet to sit through before sending, in ms, counted from the last word. */
const WAIT_MS: Record<Patience, Record<TurnGuess, number>> = {
  quick: { done: 900, unsure: 1300, unfinished: 2500 },
  normal: { done: 1500, unsure: 2000, unfinished: 4000 },
  patient: { done: 2500, unsure: 3500, unfinished: 6000 },
};

/** The longer someone talks, the more pauses the message has, and each one is a
 *  chance to be cut off: at 2.7% a pause, a story with a dozen of them was lost
 *  about one time in four. So patience grows with the message, from 8 words up
 *  to 1.6 times the usual wait at 32. Short requests are answered as fast as
 *  before. Numbers: docs/context-meter/README.md. */
const LONG_FROM = 8, LONG_AT = 32, LONG_EXTRA = 0.6;
const MAX_WAIT_MS = 8000;

/** `learned` (1 or more) is how much slower this speaker has proved to be:
 *  see useHandsFree, which raises it when someone carries on after a send. */
export function turnWaitMs(text: string, patience: Patience = "normal", learned = 1): number {
  const n = words(normalizeSpeech(text)).length;
  const grown = 1 + LONG_EXTRA * Math.min(1, Math.max(0, (n - LONG_FROM) / (LONG_AT - LONG_FROM)));
  return Math.min(MAX_WAIT_MS, Math.round(WAIT_MS[patience][guessTurn(text)] * grown * learned));
}

/** What `full` adds to `sent`, by word count: "" when it only corrects it. */
export function wordsAfter(full: string, sent: string): string {
  const spoken = (s: string) => s.split(/\s+/).filter((w) => normalizeSpeech(w));
  const rest = spoken(full).slice(spoken(sent).length).join(" ");
  return isOnlyFiller(rest) ? "" : rest;
}

// ── The setting ─────────────────────────────────────────────────────────────

export const PATIENCE_KEY = "hands_free_patience";

/** Read at each pause, so a change in Settings applies to a live session. */
export function readPatience(): Patience {
  try {
    const v = localStorage.getItem(PATIENCE_KEY);
    if (v === "quick" || v === "patient") return v;
  } catch { /* storage blocked */ }
  return "normal";
}

export function savePatience(p: Patience): void {
  try { localStorage.setItem(PATIENCE_KEY, p); } catch { /* this session only */ }
}
