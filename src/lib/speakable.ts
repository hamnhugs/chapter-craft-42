// Speaking a reply while it is still being written (hands-free).
//
// The voice used to wait for the whole reply, tool rounds included, before it
// said a word: the text streamed onto the screen, the voice got the finished
// string. Now ChatContext hands hands-free each finished sentence as it
// arrives (SendOpts.onSpeakable), and useReadAloud.speakStream starts the
// first one while the model is still on the second.

/** Where the last finished sentence in `text` ends (0 = none yet), counting
 *  the space after it: a . ! ? or … (and any closing quote or bracket) that is
 *  followed by a space or a line break, so "3.5" and a sentence still being
 *  written don't count. A line break alone also ends one (a list item, a short
 *  heading). */
export function lastSentenceEnd(text: string): number {
  let end = 0;
  const re = /[.!?…]["'”’)\]]*\s|\n/g;
  for (let m = re.exec(text); m; m = re.exec(text)) end = m.index + m[0].length;
  return end;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** What is left of `final` to say when `spoken` has been said already.
 *  The usual case is that `final` simply carries on from `spoken`. When the
 *  app rewrote the reply after it streamed (a claim corrected, a cap), the
 *  sentences it still shares with what was said are skipped and the rest is
 *  said, so nothing is repeated and the correction is still heard. */
export function leftToSay(spoken: string, final: string): string {
  if (!spoken) return final;
  if (final.startsWith(spoken)) return final.slice(spoken.length);
  const split = (t: string) => t.split(/(?<=[.!?…])\s+|\n+/).map((x) => x.trim()).filter(Boolean);
  const said = split(spoken).map(norm);
  const all = split(final);
  let i = 0;
  while (i < all.length && i < said.length && norm(all[i]) === said[i]) i++;
  return all.slice(i).join(" ");
}
