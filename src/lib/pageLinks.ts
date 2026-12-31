import { createContext } from "react";

/**
 * Page mentions that open the book — "p. 29" in a Chat reply, a table cell,
 * a saved note — jump to that spot in the reader and light the words there.
 *
 * Two ways a mention becomes a link:
 *
 *   1. Chat writes one on purpose:  [p. 29](page:29 "the exact words there")
 *      or, with several books loaded, [p. 29](page:<book id>:29 "…").
 *      The quoted words are what make the jump exact: page numbers Chat
 *      knows are estimates (from a chapter's page range), so the reader
 *      looks for the words and goes to the page that really has them
 *      (lib/locatePassage.ts). This is the "page + cited text" contract the
 *      LLM citation APIs use (Anthropic Citations: cited_text +
 *      start_page_number) — the model supplies the words, the app finds them.
 *   2. Plain text — "page 29", "p. 29", "pp. 29–31", "pages 29-31" — is
 *      linked by remarkPageMentions below as a backup, so a mention is never
 *      dead text. Without words it opens that page.
 *
 * Which book: the link's own id, else the one book the surrounding reply or
 * note is about (PageLinkContext). When that is ambiguous the link asks.
 * Researched 2026-12-21: docs/page-links/README.md.
 */

export interface PageHref {
  /** A book id or its first 8+ characters, when the link names one. */
  bookRef: string | null;
  page: number;
}

/** page:29 · page:3fa85f64:29 · page:3fa85f64-…-…:29 (tolerant of spaces, "p:" and "pg:"). */
const HREF_RE = /^\s*(?:page|pg|p)\s*:\s*(?:([0-9a-f]{8}(?:-[0-9a-f-]{1,28})?)\s*[:/]\s*)?(\d{1,5})\s*$/i;

export function parsePageHref(href: string | null | undefined): PageHref | null {
  if (!href) return null;
  let h = href;
  try { h = decodeURIComponent(href); } catch { /* keep as is */ }
  const m = HREF_RE.exec(h);
  if (!m) return null;
  const page = Number(m[2]);
  if (!Number.isInteger(page) || page < 1) return null;
  return { bookRef: m[1] ? m[1].toLowerCase() : null, page };
}

export const isPageHref = (href: string | null | undefined): boolean => parsePageHref(href) != null;

export interface PageLinkBook { id: string; title: string }

export interface PageLinkContextValue {
  /** Books this text is about, most likely first. One → links go straight there. */
  books: PageLinkBook[];
  /** Every book in the library, for links that name a book by id. */
  library: PageLinkBook[];
  open: (bookId: string, page: number, quote: string | null) => void;
}

export const PageLinkContext = createContext<PageLinkContextValue | null>(null);

/**
 * The book(s) a link may mean. A named book wins (looked up in the library,
 * by full id or prefix); otherwise the context's books. Empty → no book
 * known: the mention stays plain text.
 */
export function resolvePageBooks(href: PageHref, ctx: PageLinkContextValue | null): PageLinkBook[] {
  if (!ctx) return [];
  if (href.bookRef) {
    const ref = href.bookRef;
    const hit = ctx.library.find((b) => b.id.toLowerCase() === ref)
      || ctx.library.find((b) => b.id.toLowerCase().startsWith(ref));
    if (hit) return [hit];
    // A mangled id: fall back to what the text is about rather than nothing.
  }
  const seen = new Set<string>();
  return ctx.books.filter((b) => (seen.has(b.id) ? false : (seen.add(b.id), true)));
}

// ── Plain-text mentions → links (a remark plugin) ──────────────────────────

/**
 * "page 29", "Page 29", "p. 29", "p.29", "pg. 29", "pp. 29–31", "pages 29-31",
 * "pages 29 and 31" (links the first). Not "29 pages", not "page" alone, not
 * inside words ("homepage 2"). The number must not run on into a decimal or
 * a word ("page 2b" / "p. 3.5" stay text).
 */
export const PAGE_MENTION_RE =
  /(?<![\p{L}\p{N}])(?:pages?|pgs?\.?|pp?\.)\s?(\d{1,5})(?:\s?(?:[–—-]|to|and|&)\s?(\d{1,5}))?(?![\p{L}\p{N}]|[.,]\d)/giu;

type MdNode = { type: string; value?: string; url?: string; title?: string | null; children?: MdNode[] };

/** Find mentions in one string: [{start, end, page}]. */
export function findPageMentions(text: string): Array<{ start: number; end: number; page: number }> {
  const out: Array<{ start: number; end: number; page: number }> = [];
  for (const m of text.matchAll(PAGE_MENTION_RE)) {
    const page = Number(m[1]);
    if (!Number.isInteger(page) || page < 1) continue;
    out.push({ start: m.index ?? 0, end: (m.index ?? 0) + m[0].length, page });
  }
  return out;
}

const SKIP_PARENTS = new Set(["link", "linkReference", "inlineCode", "code", "math", "inlineMath", "definition", "html"]);

/** remark: wrap plain page mentions in page: links. Inside links/code they stay text. */
export function remarkPageMentions() {
  const walk = (node: MdNode) => {
    if (!node.children || SKIP_PARENTS.has(node.type)) return;
    const next: MdNode[] = [];
    for (const child of node.children) {
      if (child.type !== "text" || !child.value) {
        walk(child);
        next.push(child);
        continue;
      }
      const hits = findPageMentions(child.value);
      if (hits.length === 0) { next.push(child); continue; }
      let last = 0;
      for (const h of hits) {
        if (h.start > last) next.push({ type: "text", value: child.value.slice(last, h.start) });
        next.push({ type: "link", url: `page:${h.page}`, title: null, children: [{ type: "text", value: child.value.slice(h.start, h.end) }] });
        last = h.end;
      }
      if (last < child.value.length) next.push({ type: "text", value: child.value.slice(last) });
    }
    node.children = next;
  };
  return (tree: MdNode) => { walk(tree); };
}

/**
 * Markdown links → their visible words, for speech and plain copies:
 * "[p. 29](page:29 \"dark chocolate\")" reads as "p. 29".
 */
export function markdownLinksToText(s: string): string {
  return (s || "").replace(/(!?)\[([^\]\n]*)\]\(\s*[^()\s]*(?:\s+"[^"\n]*")?\s*\)/g, (_m, bang: string, text: string) => (bang ? "" : text));
}
