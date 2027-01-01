// The record in words: for Chat's instructions, and for its tool.

import { coverage } from "@/lib/coverage/store";
import { count, say, type Range } from "@/lib/coverage/ranges";
import type { Coverage } from "@/lib/coverage/marks";
import type { BookDocument } from "@/types/library";

const MOST_BOOKS = 3;
const MOST_CHAPTERS = 40;

const chapterLine = (c: Coverage["chapters"][number], name: string): string => {
  const bits = [
    c.state === "read" ? "read" : c.read.length ? `read pages ${say(c.read, 6)}` : "",
    c.talked.length ? `talked about pages ${say(c.talked, 6)}` : "",
  ].filter(Boolean);
  return `- ${name} (pages ${c.from}-${c.to}): ${bits.join("; ") || "not yet"}`;
};

/** `clean` makes a title safe to put in a prompt. */
export function coverageLines(book: BookDocument, clean: (s: string) => string): string[] {
  const c = coverage.of(book);
  const head = `"${clean(book.title)}" (book_id ${book.id}, ${c.pages || "?"} pages): `;
  if (!c.known) return [`${head}nothing recorded as read or talked about yet.`];
  return [
    `${head}${c.pagesRead ? `read ${c.pct}%, pages ${say(c.read)}` : "no pages read"}${c.talked.length ? `; talked about in Chat but not read: pages ${say(c.talked)}` : ""}${c.guessed.length ? `. Pages ${say(c.guessed)} are an estimate from time spent, not certain` : ""}.`,
    ...c.chapters.slice(0, MOST_CHAPTERS).map((ch) => chapterLine(ch, clean(ch.name))),
    ...(c.chapters.length > MOST_CHAPTERS ? [`- ${c.chapters.length - MOST_CHAPTERS} later chapters: ask book_coverage`] : []),
  ];
}

export function coverageNote(books: readonly BookDocument[], clean: (s: string) => string): string {
  if (!books.length) return "";
  return [
    "[What the reader has covered, recorded by the app page by page. Use it: build on what they have read, do not retell it as new, and do not assume they know the rest. Asked what is covered or what is left, answer from this and nothing else. Never read the list out unless asked.",
    ...books.slice(0, MOST_BOOKS).flatMap((b) => coverageLines(b, clean)),
    ...(books.length > MOST_BOOKS ? [`${books.length - MOST_BOOKS} more loaded books: ask book_coverage.`] : []),
    "]",
  ].join("\n");
}

/** Which pages "chapters 1 and 2", "pages 10-20" or "all of it" means. */
export function pagesFor(book: Pick<BookDocument, "chapters" | "pageCount">, args: Record<string, unknown>): { pages: Range[]; missing: string[] } {
  const missing: string[] = [];
  const pages: Range[] = [];
  const top = book.pageCount || 99_999;
  if (args.whole_book === true) pages.push([1, top]);
  for (const ref of Array.isArray(args.chapters) ? args.chapters : []) {
    const s = String(ref).trim();
    const same = (a: string) => a.toLowerCase().replace(/\s+/g, " ").trim();
    const byName = book.chapters.filter((c) => c.id === s || same(c.name) === same(s));
    const c = byName.length === 1 ? byName[0] : null;
    if (c) pages.push([c.startPage, c.endPage]); else missing.push(s);
  }
  for (const ref of Array.isArray(args.pages) ? args.pages : []) {
    const m = /^\s*(\d{1,5})(?:\s*(?:-|–|to)\s*(\d{1,5}))?\s*$/.exec(String(ref));
    const a = Number(m?.[1]), b = Number(m?.[2] ?? m?.[1]);
    if (m && a >= 1 && b >= a && a <= top) pages.push([a, Math.min(b, top)]); else missing.push(`page ${ref}`);
  }
  return { pages, missing };
}

export const pagesText = (rs: readonly Range[]) => `${count(rs)} page${count(rs) === 1 ? "" : "s"}`;
