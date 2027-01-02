/**
 * A moment: one exchange with Chat kept whole. The question, the answer, and
 * the place in the book it was about, saved as one ordinary note, so it opens
 * at that page, turns up in search, and Chat can answer from it later.
 *
 * Before this, holding a reply kept its words alone in a side list that
 * nothing else could read: no question, no book, no way back.
 * docs/moments/README.md
 */
import { supabase } from "@/integrations/supabase/client";
import { anchorQuote, approxPage } from "@/lib/bookSearch";
import { pageText, verifyPassagePage } from "@/lib/bookPages";
import { QUOTE_MAX, QUOTE_MIN, writeCardFields, type CardLocator } from "@/lib/cardLocators";
import { contentTokens } from "@/lib/highlights";
import { deleteKnowledgeEntry, embedEntriesSoon } from "@/lib/knowledgeApi";
import { cleanHook, fallbackHook } from "@/lib/notesIndex";
import { cleanNoteBody } from "@/lib/noteHygiene";
import { findPageMentions, markdownLinksToText, parsePageHref } from "@/lib/pageLinks";
import type { SavedNoteEvent } from "@/lib/toolEventView";
import { createWiki, type Wiki } from "@/lib/wikisApi";
import type { BookDocument } from "@/types/library";

/** The tag that marks a whole moment. */
export const MOMENT_TAG = "moment";
/** Where moments go when Chat has no notebook open. */
export const MOMENTS_NOTEBOOK = "Moments";
const TITLE_MAX = 110;
const ANSWER_MAX = 20_000;

export interface Exchange { question: string; answer: string }
interface Msg { role: string; content: string; displayOnly?: boolean }

const said = (m: Msg | undefined) => !!m && !m.displayOnly && typeof m.content === "string" && !!m.content.trim() && !m.content.startsWith("❌");

/** The exchange around one bubble: a reply with the question before it, or a
 *  question with the reply after it. */
export function exchangeAt(messages: readonly Msg[], i: number): Exchange | null {
  const m = messages[i];
  if (!said(m)) return null;
  if (m.role === "assistant") {
    for (let k = i - 1; k >= 0; k--) {
      if (messages[k].role === "user") return { question: said(messages[k]) ? messages[k].content.trim() : "", answer: m.content.trim() };
    }
    return { question: "", answer: m.content.trim() };
  }
  let answer = "";
  for (let k = i + 1; k < messages.length && messages[k].role !== "user"; k++) {
    if (said(messages[k])) { answer = messages[k].content.trim(); break; }
  }
  return { question: m.content.trim(), answer };
}

const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();

/** What the moment is called: the question, or the answer's first sentence. */
export function momentTitle({ question, answer }: Exchange): string {
  const q = oneLine(markdownLinksToText(question));
  const t = q.length >= 4 ? q : fallbackHook(markdownLinksToText(answer), TITLE_MAX) || q || "A moment";
  const up = t.charAt(0).toUpperCase() + t.slice(1);
  return up.length > TITLE_MAX ? `${up.slice(0, TITLE_MAX - 1).replace(/\s+\S*$/, "")}…` : up;
}

const asQuote = (s: string) => s.trim().split("\n").map((l) => `> ${l}`.trimEnd()).join("\n");

/** The note's text: the question on top, the answer under it, both as said. */
export function momentBody({ question, answer }: Exchange): string {
  const a = answer.length > ANSWER_MAX ? `${answer.slice(0, ANSWER_MAX)}…` : answer;
  if (!answer) return question;
  return question ? `> **You asked**\n>\n${asQuote(question)}\n\n${a}` : a;
}

/** "Save that": Chat writes the note, and the app keeps the exchange it came
 *  from with it, folded, word for word. Null when the message asks for a
 *  note about something else. */
export function exchangeToKeep(userText: string, before: readonly Msg[]): Exchange | null {
  const t = oneLine(userText);
  if (t.length > 120 || !/\b(that|this|it|moment|answer|what you (just )?said)\b|^(yes|yeah|yep|sure|ok|okay|please|do it|go ahead|save it)\b/i.test(t)) return null;
  for (let i = before.length - 1; i >= 0; i--) {
    if (before[i].role === "assistant" && said(before[i])) {
      const ex = exchangeAt(before, i);
      return ex && ex.question ? ex : null;
    }
  }
  return null;
}

export function withExchange(body: string, ex: Exchange | null | undefined): string {
  if (!ex?.question || body.includes("**You asked**")) return body;
  const a = ex.answer.length > ANSWER_MAX ? `${ex.answer.slice(0, ANSWER_MAX)}…` : ex.answer;
  return `${body.trimEnd()}\n\n> [!quote]- The moment this came from\n> **You asked**\n>\n${asQuote(ex.question)}\n>\n> **Chat said**\n>\n${asQuote(a)}`;
}

// ── Where in the book ───────────────────────────────────────────────────────

export interface Pointer { page: number | null; bookRef: string | null; quote: string | null }

const LINK_RE = /\[[^\]\n]*\]\(\s*([^()\s]+)(?:\s+"([^"\n]*)")?\s*\)/g;
const QUOTED_RE = /[“"]([^“”"\n]{24,400})[”"]/g;

/** Every place a reply points at, surest first: a page link that carries the
 *  words, then words it quotes, then a bare page. */
export function pointersIn(answer: string): Pointer[] {
  const linked: Pointer[] = [], bare: Pointer[] = [];
  for (const m of answer.matchAll(LINK_RE)) {
    const href = parsePageHref(m[1]);
    if (!href) continue;
    const quote = m[2] && m[2].trim().length >= QUOTE_MIN ? m[2].trim() : null;
    (quote ? linked : bare).push({ page: href.page, bookRef: href.bookRef, quote });
  }
  const plain = answer.replace(LINK_RE, " ");
  const quoted = [...plain.matchAll(QUOTED_RE)].map((m) => ({ page: null, bookRef: null, quote: m[1].trim() }));
  for (const h of findPageMentions(plain)) bare.push({ page: h.page, bookRef: null, quote: null });
  return [...linked, ...quoted.slice(0, 4), ...bare.slice(0, 2)];
}

/** The sentence on a page that has most to do with the exchange. */
export function closestSentence(page: string, about: string): string | null {
  const want = new Set(contentTokens(about));
  let best: string | null = null, top = 0;
  for (const raw of page.replace(/\s+/g, " ").match(/[^.!?]{20,}[.!?]?/g) || []) {
    const s = raw.trim();
    const words = contentTokens(s);
    if (words.length < 4) continue;
    const score = (1 + words.filter((w) => want.has(w)).length) / Math.sqrt(words.length + 6);
    if (score > top) { top = score; best = s; }
  }
  return best ? best.slice(0, QUOTE_MAX) : null;
}

export interface PlaceDeps {
  books: readonly BookDocument[];
  /** Books the reply was about, most likely first. */
  bookIds: readonly string[];
  loadText: (chapterId: string) => Promise<{ ok: boolean; text?: string }>;
  loadBookFile?: (id: string) => Promise<string>;
  /** The page open in the reader while they asked, if it was this book. */
  reading?: { bookId: string; page: number } | null;
  /** Test seams. */
  pageOf?: typeof verifyPassagePage;
  wordsOn?: typeof pageText;
}

const MAX_CHAPTERS = 40;
const onPage = (b: BookDocument, page: number) => b.chapters.filter((c) => page >= c.startPage && page <= c.endPage);

/** The spot in the book this exchange is about, or null. Only ever words that
 *  are really there: a guess that can't be found is no place at all. */
export async function findPlace(ex: Exchange, deps: PlaceDeps): Promise<CardLocator | null> {
  const byId = new Map(deps.books.map((b) => [b.id, b]));
  const about = deps.bookIds.map((id) => byId.get(id)).filter((b): b is BookDocument => !!b && b.chapters.length > 0).slice(0, 4);
  const texts = new Map<string, string>();
  const textOf = async (id: string) => {
    if (!texts.has(id)) {
      const r = await deps.loadText(id).catch(() => ({ ok: false, text: "" }));
      texts.set(id, r.ok ? r.text || "" : "");
    }
    return texts.get(id)!;
  };
  const anchor = async (book: BookDocument, quote: string, page: number | null): Promise<CardLocator | null> => {
    const first = page ? onPage(book, page) : [];
    for (const ch of [...first, ...book.chapters.filter((c) => !first.includes(c))].slice(0, MAX_CHAPTERS)) {
      const text = await textOf(ch.id);
      const hit = text && anchorQuote(text, quote);
      if (!hit) continue;
      const loc: CardLocator = {
        chapter_id: ch.id, char_start: hit.start, char_end: hit.end,
        page: approxPage(ch, hit.start, text.length),
        quote: text.slice(hit.start, Math.min(hit.end, hit.start + QUOTE_MAX)),
        book_id: book.id, book_title: (book.title || "Untitled").slice(0, 80), chapter_name: (ch.name || "").slice(0, 80),
      };
      if (String(book.fileName || "").toLowerCase().endsWith(".pdf")) {
        const found = await (deps.pageOf ?? verifyPassagePage)(book.id, deps.loadBookFile, loc.quote, page || loc.page, { range: [ch.startPage, ch.endPage], budgetMs: 5000 }).catch(() => null);
        if (found) {
          loc.page = found.page;
          loc.page_checked = true;
          if (found.label !== String(found.page)) loc.page_label = found.label;
        }
      }
      return loc;
    }
    return null;
  };
  /** A page with no words to go by: the sentence there closest to the talk. */
  const page = async (book: BookDocument, n: number): Promise<CardLocator | null> => {
    const words = await (deps.wordsOn ?? pageText)(book.id, deps.loadBookFile, n).catch(() => "");
    const s = words ? closestSentence(words, `${ex.question} ${ex.answer}`) : null;
    return s ? anchor(book, s, n) : null;
  };

  for (const p of pointersIn(ex.answer)) {
    const named = p.bookRef ? deps.books.find((b) => b.id.toLowerCase().startsWith(p.bookRef!)) : undefined;
    for (const b of named ? [named] : about) {
      const loc = p.quote ? await anchor(b, p.quote.slice(0, QUOTE_MAX), p.page) : null;
      if (loc) return loc;
      if (p.page && (named || about.length === 1)) {
        const near = await page(b, p.page);
        if (near) return near;
      }
    }
  }
  const r = deps.reading;
  const open = r && about.find((b) => b.id === r.bookId);
  return open ? page(open, r.page) : null;
}

// ── Saving ──────────────────────────────────────────────────────────────────

/** The open notebook, or the one kept for moments (made the first time). */
export async function momentsNotebook(active: Wiki | null | undefined, wikis: readonly Wiki[]): Promise<{ wiki: Wiki; made: boolean }> {
  if (active) return { wiki: active, made: false };
  const kept = wikis.find((w) => w.name.trim().toLowerCase() === MOMENTS_NOTEBOOK.toLowerCase());
  if (kept) return { wiki: kept, made: false };
  return { wiki: await createWiki({ name: MOMENTS_NOTEBOOK, description: "Questions you asked and the answers you kept.", cover_color: "#F59E0B" }), made: true };
}

const changed = () => { try { window.dispatchEvent(new Event("knowledge-entries-changed")); } catch { /* non-browser */ } };

export async function saveMoment(ex: Exchange, place: CardLocator | null, wiki: Pick<Wiki, "id" | "name">): Promise<SavedNoteEvent> {
  const title = momentTitle(ex);
  const { data, error } = await supabase.rpc("memory_entry_upsert" as any, {
    _id: null, _wiki_id: wiki.id, _title: title, _content: cleanNoteBody(momentBody(ex)),
    _entry_type: "fact", _tags: [MOMENT_TAG], _confidence: 0.9,
  });
  if (error) throw error;
  const id = data as unknown as string;
  embedEntriesSoon(id);
  const spot = place ? await writeCardFields(id, { locators: [place], author: "user" }) : await writeCardFields(id, { author: "user" });
  const hook = cleanHook(fallbackHook(markdownLinksToText(ex.answer || ex.question)));
  if (hook) await writeCardFields(id, { hook }).catch(() => null);
  changed();
  const kept = place && spot.written ? place : null;
  return {
    entryId: id, kind: "saved", title, notebookId: wiki.id, notebookName: wiki.name, at: new Date().toISOString(),
    ...(kept ? { bookId: kept.book_id ?? null, bookTitle: kept.book_title ?? null, page: kept.page || null, pageLabel: kept.page_label ?? null, quote: kept.quote } : {}),
  };
}

export async function undoMoment(entryId: string): Promise<boolean> {
  try { await deleteKnowledgeEntry(entryId); } catch { return false; }
  changed();
  return true;
}

// ── Asking ──────────────────────────────────────────────────────────────────

const ASKS_NOTES = /\b(in|from|through|search|check|look (at|in|through)|according to|read|find)\b[^.?!]{0,24}\b(my|our|the) (saved )?(notes?|notebooks?|moments?)\b|\b(what|which|when|where|did|do|have|has)\b[^.?!]{0,40}\b(i|we|i've|we've)\b[^.?!]{0,24}\b(saved?|noted?|kept|wrote down|written down|jotted)\b|\bmy (saved )?(notes?|moments?) (say|said|on|about)\b/i;

/** "What did I save about sleep?" is for all their notes, whichever notebook
 *  Chat has open, or none. */
export function asksAboutNotes(text: string | null | undefined): boolean {
  const t = oneLine(String(text || ""));
  return t.length > 0 && t.length < 600 && ASKS_NOTES.test(t);
}
