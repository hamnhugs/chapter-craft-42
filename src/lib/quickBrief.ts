// What the quick voice may know: a short card about the book in play.
//
// The second voice (lib/companion.ts) used to see nothing but titles, so it
// could only ever say "I'm looking". With this card it can answer the easy
// things at once ("what's this book about?", "what did I highlight?") while
// the main model works, and anything the card does not settle still goes to
// the main model. Built from what the app already holds in memory (the book's
// stored summary, its chapter gists, the highlights store), so it costs no
// request and is always as fresh as the library. Kept small on purpose: a
// fast model reads it on every spoken turn.
//
// Every part of it is data: summaries and gists are model-written, highlights
// are quotes from the book. The companion fences it and never obeys it.

import type { BookDocument } from "@/types/library";
import type { BookHighlight } from "@/lib/highlights";

const BOOKS = 2;
const SUMMARY_CHARS = 500;
const CHAPTERS = 14;
const GIST_CHARS = 90;
const HIGHLIGHTS = 5;
const QUOTE_CHARS = 160;
const MAX_CHARS = 2600;

const flat = (s: string | null | undefined, n: number) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/** The card, or "" when there is nothing worth knowing. */
export function quickBrief(books: readonly BookDocument[], highlightsOf: (bookId: string) => readonly BookHighlight[]): string {
  const parts: string[] = [];
  for (const b of books.slice(0, BOOKS)) {
    const lines = [`Book: ${flat(b.title, 120)}`];
    if (b.summary) lines.push(`Summary: ${flat(b.summary, SUMMARY_CHARS)}`);
    const chapters = b.chapters.slice(0, CHAPTERS).map((c) => (c.gist ? `${flat(c.name, 60)}: ${flat(c.gist, GIST_CHARS)}` : flat(c.name, 60))).filter(Boolean);
    if (chapters.length) lines.push(`Chapters${b.chapters.length > CHAPTERS ? ` (first ${CHAPTERS} of ${b.chapters.length})` : ""}:\n- ${chapters.join("\n- ")}`);
    const marks = [...highlightsOf(b.id)]
      .sort((x, y) => (x.created_at < y.created_at ? 1 : -1))
      .slice(0, HIGHLIGHTS)
      .map((h) => `"${flat(h.quote, QUOTE_CHARS)}"${h.page ? ` (page ${h.page})` : ""}${h.note ? `, their note: ${flat(h.note, 80)}` : ""}`);
    if (marks.length) lines.push(`Their latest highlights, newest first:\n- ${marks.join("\n- ")}`);
    if (lines.length > 1) parts.push(lines.join("\n"));
  }
  const card = parts.join("\n\n");
  return card.length > MAX_CHARS ? card.slice(0, MAX_CHARS) : card;
}
