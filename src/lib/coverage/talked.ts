// Which pages did that reply really talk about?
//
// Asking the model is unreliable, and a page number in a reply is not proof
// ("chapter five starts on page 88"). So the reply is checked against the text
// the model was actually given THIS turn: each sentence has to share enough of
// its rarer words with one passage. Matching words alone is fooled by similar
// passages about one time in four (arXiv 2606.23915), which is why only text
// read for this very reply is in the running, a close second place cancels the
// match unless both are the same page or next to it, and a page the reply
// names itself settles a tie.

import { approxPage } from "@/lib/bookSearch";
import { findPageMentions } from "@/lib/pageLinks";
import { cutPassages } from "@/lib/wormholes/passages";

/** Text from a book that went to the model for this reply. */
export interface Served { bookId: string; from: number; to: number; text: string; offset?: number; total?: number }
/** A page a reply drew on, and how far into the reply (0 to 1). */
export interface Talked { bookId: string; page: number; at: number }

const STOP = new Set(("about above after again against also although always among another around because been before being below between both came cannot come could does doing done down during each either else ever every from further goes going have having here himself herself however into itself just know like made make many maybe might more most much must never none nothing only other others over perhaps quite rather really said same says shall should since some something still such take tell than that their them then there these they thing things think this those though through together under until upon very want well were what when where whether which while whole whose will with within without would your yours chapter book page pages author writes written called means mean").split(" "));
/** "farming", "farmed" and "farms" are one word here. */
const stem = (w: string) => w.replace(/(?:ations?|ingly|edly|ings?|ness|ment|ies|ers?|ed|es|ly|s)$/, "").slice(0, 7);
const terms = (s: string): Set<string> => new Set(
  (s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[’']s\b/g, "").match(/[\p{L}]{4,}/gu) ?? []).filter((w) => !STOP.has(w)).map(stem).filter((w) => w.length > 2),
);

const MIN_TERMS = 4;
const MIN_SHARED = 3;
const SHARE = 0.38;
/** Less is asked of a passage on a page the reply itself names. */
const NAMED_SHARE = 0.22;
const CLEAR_WIN = 1.15;
const MAX_TEXT = 600_000;

export function talkedPages(reply: string, served: readonly Served[]): Talked[] {
  let room = MAX_TEXT;
  const passages = served.flatMap((s) => {
    const text = s.text.slice(0, Math.max(0, room));
    room -= text.length;
    return cutPassages(text).map((p) => ({
      bookId: s.bookId, terms: terms(p.text),
      page: approxPage({ startPage: s.from, endPage: s.to }, (s.offset ?? 0) + p.start, s.total ?? s.text.length),
    }));
  });
  if (!passages.length) return [];
  const df = new Map<string, number>();
  for (const p of passages) for (const t of p.terms) df.set(t, (df.get(t) ?? 0) + 1);
  const weight = (t: string) => Math.log(1 + passages.length / ((df.get(t) ?? 0) + 0.5));

  const plain = reply.replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_#>`|]/g, " ");
  const out = new Map<string, Talked>();
  let at = 0;
  for (const sentence of plain.split(/(?<=[.!?。！？])\s+|\n+/)) {
    at += sentence.length + 1;
    const want = [...terms(sentence)];
    if (want.length < MIN_TERMS) continue;
    const named = new Set(findPageMentions(sentence).map((m) => m.page));
    const full = want.reduce((n, t) => n + weight(t), 0);
    const ranked = passages.map((p) => {
      const shared = want.filter((t) => p.terms.has(t));
      const near = named.size > 0 && [...named].some((n) => Math.abs(n - p.page) <= 2);
      return { p, near, n: shared.length, share: shared.reduce((n, t) => n + weight(t), 0) / full };
    }).filter((r) => r.n >= MIN_SHARED && r.share >= (r.near ? NAMED_SHARE : SHARE))
      .sort((a, b) => Number(b.near) - Number(a.near) || b.share - a.share);
    const best = ranked[0];
    if (!best) continue;
    const rival = ranked.find((r) => r.p.bookId !== best.p.bookId || Math.abs(r.p.page - best.p.page) > 1);
    if (rival && !best.near && best.share < rival.share * CLEAR_WIN) continue;
    const key = `${best.p.bookId}:${best.p.page}`;
    if (!out.has(key)) out.set(key, { bookId: best.p.bookId, page: best.p.page, at: Math.min(1, at / Math.max(1, plain.length)) });
  }
  return [...out.values()];
}

/** What a tool result put in front of the model, if it was book text. */
export function servedBy(tool: string, result: unknown, chapterPages: (chapterId: string) => { bookId: string; from: number; to: number } | null): Served[] {
  const r = (result ?? {}) as Record<string, any>;
  if (tool === "get_chapter_text" && typeof r.text === "string" && r.text && r.book_id) {
    return [{ bookId: String(r.book_id), from: Number(r.start_page) || 1, to: Number(r.end_page) || 1, text: r.text, offset: Number(r.offset) || 0, total: Number(r.total_chars) || r.text.length }];
  }
  if ((tool === "search_book_text" || tool === "search_by_meaning") && Array.isArray(r.matches)) {
    return r.matches.flatMap((m: Record<string, any>) => {
      const page = Number(m.approx_page ?? m.page);
      const bookId = m.book_id ? String(m.book_id) : chapterPages(String(m.chapter_id ?? ""))?.bookId;
      return bookId && page >= 1 && typeof m.excerpt === "string" ? [{ bookId, from: page, to: page, text: m.excerpt }] : [];
    });
  }
  return [];
}
