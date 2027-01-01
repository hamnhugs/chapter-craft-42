// Everything the front page says out loud, in one place, so it can be recorded
// (docs/front-door/record.mjs) and each word lit by the recording's own clock.
// No imports that need the app: the recorder runs this file with plain Node.
import { answer, LINES } from "./pages.ts";

export const SAID = {
  found: "Walden and Frankenstein. Thoreau finds it wholesome. The creature is miserable.",
  nothing: "Nothing to save yet. Ask who disagrees about being alone.",
  saved: "Saved, with both places. You didn’t touch a book.",
};
export const onPage = (say: string, page: string | number | undefined) => `${say} It’s on page ${page}.`;
export const pageCalled = (n: number, title: string) => `Page ${n}. ${title}.`;

/** A line is known by its letters: how it is spaced or split doesn't matter. */
export const bare = (s: string) => s.replace(/\s+/g, "");
export function keyOf(s: string): string {
  let a = 0x811c9dc5, b = 5381;
  for (const c of bare(s)) { const n = c.codePointAt(0)!; a = Math.imul(a ^ n, 16777619) >>> 0; b = (Math.imul(b, 33) + n) >>> 0; }
  return a.toString(36) + b.toString(36);
}

export function everythingSaid(doc: Document): string[] {
  const text = (e: Element) => e.textContent!.replace(/\s+/g, " ").trim();
  const replies = ["hello", "zzz", "can I use it while driving"].map((q) => { const r = answer(q); return "say" in r ? r.say : ""; });
  return [...new Set([
    ...[...doc.querySelectorAll("[data-passage], [data-read]")].map(text),
    ...Object.values(SAID),
    ...LINES.map((l) => onPage(l.say, doc.getElementById(l.line)?.closest(".fd-leaf")?.id.slice(1))),
    ...[...doc.querySelectorAll(".fd-leaf h2")].map((h, i) => pageCalled(i + 1, text(h))),
    ...replies,
  ])].filter(Boolean);
}

/** `at`: letters before a word, then the millisecond it starts, over and over. */
export interface Clip { file: string; at: number[] }
/** When each of these words starts, in seconds. */
export function startsOf(words: string[], at: number[]): number[] {
  let letters = 0, k = 0;
  return words.map((w) => {
    while (k + 2 < at.length && at[k + 2] <= letters) k += 2;
    letters += bare(w).length;
    return (at[k + 1] ?? 0) / 1000;
  });
}
