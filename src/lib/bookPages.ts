/**
 * The real page of a passage, and what to call it.
 *
 * A note's anchor stores a chapter, character offsets and the quoted words.
 * Its page used to be a straight-line guess across the chapter's page range
 * (approxPage), which is badly off when a "chapter" spans 185 pages — Toxic
 * Superfoods' Table 3.1 was guessed as page 27 and is on page 23. Here the
 * words are looked up in the PDF's own page text (no rendering), the same
 * way the reader finds them, so the page saved, the page on the card, the
 * page in the note and the page the reader opens are one number.
 *
 * What the number is called (`label`):
 *   1. the PDF's page label, when the file has labels ("32", "xii");
 *   2. else a page number printed in the page's top or bottom margin;
 *   3. else the reader's page number (file page) — ebook→PDF conversions
 *      have no printed numbers, and the book's index then refers to a print
 *      edition this copy doesn't have.
 * See docs/found-in-a-book/README.md.
 */
import { loadPdfjs } from "@/lib/pdfjsLazy";
import { locateQuote, pageSearchOrder, pdfItemsText } from "@/lib/locatePassage";

/** One page's worth of what the lookup needs. Abstract so tests can feed text. */
export interface PageSource {
  numPages: number;
  text(page: number): Promise<string>;
  /** The page's own name (label or printed number), or null. */
  label(page: number): Promise<string | null>;
}

export interface FoundPage {
  page: number;
  /** "23", or the printed "32" when the book has printed numbers. */
  label: string;
}

/** Find the page holding `quote`, nearest to `estimate` first. The chapter's
 *  range is searched whole; past it, up to `maxPages` pages in all. */
export async function findQuotePage(
  src: PageSource,
  quote: string,
  estimate: number,
  opts: { range?: [number, number]; maxPages?: number; deadline?: number } = {},
): Promise<FoundPage | null> {
  const q = String(quote || "").trim();
  if (!q || src.numPages < 1) return null;
  const maxPages = opts.maxPages ?? 80;
  const order = pageSearchOrder(estimate, src.numPages, src.numPages);
  const [lo, hi] = opts.range ?? [1, src.numPages];
  // Chapter pages first (in nearest order), then the rest of the book.
  const inRange = order.filter((n) => n >= lo && n <= hi);
  const outside = order.filter((n) => n < lo || n > hi);
  const tryList = [...inRange, ...outside].slice(0, Math.max(maxPages, inRange.length));
  for (const n of tryList) {
    if (opts.deadline && Date.now() > opts.deadline) return null;
    let text = "";
    try { text = await src.text(n); } catch { continue; }
    if (locateQuote(text, q)) {
      let label: string | null = null;
      try { label = await src.label(n); } catch { /* unnamed page */ }
      return { page: n, label: label || String(n) };
    }
  }
  return null;
}

// ── Printed page numbers ──────────────────────────────────────────────────

const PAGE_NUMBER = /^\s*(?:page\s+)?(\d{1,4}|[ivxlcdm]{1,7})\s*$/i;

interface TextItemLike { str?: unknown; transform?: unknown; hasEOL?: unknown }

/** A number alone on a line in the top or bottom 9% of the page — a running
 *  head or folio. Null when there is none (or more than one candidate). */
export function printedNumber(items: ReadonlyArray<object>, pageHeight: number): string | null {
  if (!(pageHeight > 0)) return null;
  const rows = (items as ReadonlyArray<TextItemLike>)
    .filter((it) => typeof it.str === "string" && (it.str as string).trim() && Array.isArray(it.transform))
    .map((it) => ({ s: (it.str as string).trim(), y: Number((it.transform as number[])[5]) }));
  const band = pageHeight * 0.09;
  const candidates = rows.filter((r) => (r.y < band || r.y > pageHeight - band) && PAGE_NUMBER.test(r.s));
  // Alone on its line: a running head that also carries the title is skipped.
  // Of what's left, the footer (lowest) number wins.
  const lonely = candidates.filter((c) => rows.filter((r) => Math.abs(r.y - c.y) <= 2 && r !== c && !PAGE_NUMBER.test(r.s)).length === 0);
  if (lonely.length === 0) return null;
  lonely.sort((a, b) => a.y - b.y);
  const m = lonely[0].s.match(PAGE_NUMBER);
  return m ? m[1] : null;
}

const ROMAN: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100, d: 500, m: 1000 };
function isRoman(s: string | null): boolean {
  return !!s && /^[ivxlcdm]+$/i.test(s);
}
/** 32 → 32, "xii" → 12, anything else → null. */
export function folioValue(s: string | null): number | null {
  if (!s) return null;
  if (/^\d+$/.test(s)) return Number(s);
  if (!isRoman(s)) return null;
  let total = 0;
  const t = s.toLowerCase();
  for (let i = 0; i < t.length; i++) {
    const v = ROMAN[t[i]], next = ROMAN[t[i + 1]] ?? 0;
    total += v < next ? -v : v;
  }
  return total;
}

/** PDF page labels that are just 1, 2, 3… say nothing new. */
export function usefulLabels(labels: ReadonlyArray<string | null> | null | undefined): (string | null)[] | null {
  if (!labels || labels.length === 0) return null;
  const same = labels.every((l, i) => l == null || l === String(i + 1));
  return same ? null : labels.map((l) => (l && l.trim() ? l.trim() : null));
}

// ── pdf.js adapter, cached per book ───────────────────────────────────────

type PdfDoc = {
  numPages: number;
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: object[] }>; view?: number[] }>;
  getPageLabels(): Promise<string[] | null>;
  destroy?(): Promise<void> | void;
};

interface CachedBook {
  source: PageSource;
  /** label → file page, for links written with a printed number. */
  pageForLabel(label: string): Promise<number | null>;
}

const books = new Map<string, Promise<CachedBook | null>>();
const MAX_BOOKS = 3;

export function pdfPageSource(doc: PdfDoc): CachedBook {
  const texts = new Map<number, Promise<{ text: string; printed: string | null }>>();
  let labels: Promise<(string | null)[] | null> | null = null;
  const pageInfo = (n: number) => {
    let p = texts.get(n);
    if (!p) {
      p = doc.getPage(n).then(async (page) => {
        const tc = await page.getTextContent();
        const h = Array.isArray(page.view) ? Number(page.view[3]) - Number(page.view[1] || 0) : 0;
        return { text: pdfItemsText(tc.items), printed: printedNumber(tc.items, h) };
      });
      p.catch(() => texts.delete(n));
      texts.set(n, p);
    }
    return p;
  };
  const getLabels = () => (labels ??= doc.getPageLabels().then(usefulLabels).catch(() => null));
  const source: PageSource = {
    numPages: doc.numPages,
    text: async (n) => (await pageInfo(n)).text,
    label: async (n) => {
      const l = await getLabels();
      if (l) return l[n - 1] ?? null;
      const mine = (await pageInfo(n)).printed;
      const v = folioValue(mine);
      if (v == null) return null;
      // A folio counts up one per page. A chapter number or a table value
      // in the margin doesn't, so a number is only trusted when a nearby
      // page agrees with it.
      for (const k of [1, -1, 2, -2]) {
        const m = n + k;
        if (m < 1 || m > doc.numPages) continue;
        let other: string | null = null;
        try { other = (await pageInfo(m)).printed; } catch { continue; }
        const ov = folioValue(other);
        if (ov != null && ov - v === k && isRoman(other) === isRoman(mine)) return mine;
      }
      return null;
    },
  };
  return {
    source,
    async pageForLabel(label) {
      const want = String(label).trim().toLowerCase();
      const l = await getLabels();
      if (l) {
        const i = l.findIndex((x) => x != null && x.toLowerCase() === want);
        return i >= 0 ? i + 1 : null;
      }
      return null;
    },
  };
}

async function openBook(bookId: string, loadBookFile: (id: string) => Promise<string>): Promise<CachedBook | null> {
  let p = books.get(bookId);
  if (!p) {
    p = (async () => {
      const url = await loadBookFile(bookId);
      if (!url) return null;
      const lib = await loadPdfjs();
      const doc = (await lib.getDocument({ url, disableAutoFetch: true }).promise) as unknown as PdfDoc;
      return pdfPageSource(doc);
    })().catch(() => null);
    books.set(bookId, p);
    p.then((b) => { if (!b) books.delete(bookId); });
    while (books.size > MAX_BOOKS) books.delete(books.keys().next().value as string);
  }
  return p;
}

/** Look one passage up in a book's PDF. Null when the book has no PDF, the
 *  words aren't found nearby, or time ran out — callers keep their estimate. */
export async function verifyPassagePage(
  bookId: string,
  loadBookFile: ((id: string) => Promise<string>) | undefined,
  quote: string,
  estimate: number,
  opts: { range?: [number, number]; maxPages?: number; budgetMs?: number } = {},
): Promise<FoundPage | null> {
  if (!loadBookFile || !bookId || !quote) return null;
  const deadline = Date.now() + (opts.budgetMs ?? 6000);
  const timeout = new Promise<null>((r) => setTimeout(() => r(null), opts.budgetMs ?? 6000));
  const work = (async () => {
    const book = await openBook(bookId, loadBookFile);
    if (!book) return null;
    return findQuotePage(book.source, quote, estimate, { range: opts.range, maxPages: opts.maxPages, deadline });
  })().catch(() => null);
  return Promise.race([work, timeout]);
}

/** The words on one page of a book's PDF; "" when it has none or can't be read. */
export async function pageText(bookId: string, loadBookFile: ((id: string) => Promise<string>) | undefined, page: number): Promise<string> {
  if (!loadBookFile || !bookId) return "";
  const book = await openBook(bookId, loadBookFile).catch(() => null);
  if (!book || page < 1 || page > book.source.numPages) return "";
  return book.source.text(page).catch(() => "");
}

/** File page for a printed page label (a link like "p. xii"); null if the
 *  book has no labels or none matches. */
export async function pageForLabel(
  bookId: string,
  loadBookFile: ((id: string) => Promise<string>) | undefined,
  label: string,
): Promise<number | null> {
  if (!loadBookFile) return null;
  const book = await openBook(bookId, loadBookFile).catch(() => null);
  return book ? book.pageForLabel(label) : null;
}

/** Test hook. */
export function resetBookPagesCache(): void {
  books.clear();
}
