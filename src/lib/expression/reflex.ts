import { STILL, type Body } from "./score";

/**
 * The reflex: what the bubble does in the second before any AI has an opinion.
 * Only what the punctuation already says out loud, and kept small, because it
 * is a guess the Director is about to correct. No word lists: "I'm dying" is
 * as often a joke as not.
 */
export function oneFeel(text: string): { body: Body } | null {
  const tail = text.slice(-220).replace(/```[\s\S]*?(```|$)/g, "");
  if (tail.length < 4 || /^(❌|\()/.test(text)) return null;
  const bangs = (tail.match(/!/g) || []).length, dots = /(\.\.\.|…)\s*$/.test(tail), ask = /\?\s*$/.test(tail);
  const loud = (tail.match(/\b[A-Z]{4,}\b/g) || []).length;
  if (loud >= 2 || bangs >= 3) return { body: { ...STILL, spikes: 0.22, swell: 0.35 } };
  if (bangs) return { body: { ...STILL, swell: 0.3 } };
  if (dots) return { body: { ...STILL, wave: 0.22 } };
  if (ask) return { body: { ...STILL, puff: 0.14 } };
  return null;
}
