// What is known about the pages of one book, and how it is judged. Pure.
//
// "Covered" used to be the last page shown divided by the page count, so
// opening page 200 from a link counted 200 pages as read, and nothing said in
// Chat counted at all. Here every page needs its own evidence:
//
//   read    it was on screen, with someone there, for long enough to read it
//   heard   Listen spoke at least 80% of its words
//   told    the reader said so
//   before  estimated from time spent before pages were recorded
//   talked  a reply in Chat drew on it (lib/coverage/talked.ts). Kept apart:
//           hearing about a page is not reading it.
//
// See docs/two-voices/README.md for the sources behind the numbers.

import { count, has, join, parse, tidy, within, without, type Range } from "@/lib/coverage/ranges";
import type { Chapter } from "@/types/library";

export const LAYERS = ["read", "heard", "told", "before", "talked"] as const;
export type Layer = (typeof LAYERS)[number];

export interface Marks extends Record<Layer, Range[]> {
  /** Pages begun and not finished: milliseconds so far. */
  part: Record<string, number>;
  /** "I haven't read that": wipes older evidence, on every device. */
  clears: { pages: Range[]; at: number }[];
  /** The newest clear this copy has already obeyed. */
  seen: number;
  at: number;
}

export const noMarks = (): Marks => ({ read: [], heard: [], told: [], before: [], talked: [], part: {}, clears: [], seen: 0, at: 0 });

/** Average silent reading of non-fiction is 238 words a minute (Brysbaert
 *  2019). Someone going more than twice that is skimming, not reading. */
export const SKIM_WPM = 500;
/** KOReader's floor: a page seen for less was being leafed past. */
export const MIN_PAGE_MS = 5_000;
export const MAX_PAGE_MS = 90_000;
/** A page whose words could not be counted is taken as an ordinary one. */
const USUAL_WORDS = 250;
export const HEARD_SHARE = 0.8;
/** Blank pages and half-empty chapter ends never get their own evidence. */
const DONE_SHARE = 0.9;
const MAX_PART = 200;
const MAX_CLEARS = 40;

export const neededMs = (words: number | null | undefined): number =>
  Math.min(MAX_PAGE_MS, Math.max(MIN_PAGE_MS, ((words ?? USUAL_WORDS) / SKIM_WPM) * 60_000));

/** Time on a page. It becomes "read" when there has been enough of it. */
export function dwell(m: Marks, page: number, ms: number, words: number | null, now: number): Marks {
  if (ms <= 0 || has(m.read, page)) return m;
  const total = (m.part[page] ?? 0) + ms;
  const part = { ...m.part };
  if (total >= neededMs(words)) {
    delete part[page];
    return { ...m, part, read: join(m.read, [[page, page]]), at: now };
  }
  part[page] = Math.round(total);
  const keys = Object.keys(part);
  if (keys.length > MAX_PART) delete part[keys.reduce((a, b) => (part[a] <= part[b] ? a : b))];
  return { ...m, part, at: now };
}

export const mark = (m: Marks, layer: Layer, pages: Range[], now: number): Marks => ({ ...m, [layer]: join(m[layer], pages), at: now });

const wiped = (m: Marks, pages: Range[]): Marks => {
  const next = { ...m, part: Object.fromEntries(Object.entries(m.part).filter(([p]) => !has(pages, Number(p)))) };
  for (const l of LAYERS) next[l] = without(m[l], pages);
  return next;
};

export function clear(m: Marks, pages: Range[], now: number): Marks {
  // Past everything already known, so a clock running behind cannot lose to it.
  const at = Math.max(now, m.seen + 1);
  return { ...wiped(m, pages), clears: [...m.clears, { pages: tidy(pages), at }].slice(-MAX_CLEARS), seen: at, at: now };
}

/** Obey clears made elsewhere since this copy last looked. */
export function obey(m: Marks, clears: Marks["clears"]): Marks {
  const fresh = clears.filter((c) => c.at > m.seen);
  if (!fresh.length) return m;
  return { ...fresh.reduce((out, c) => wiped(out, c.pages), m), seen: Math.max(...fresh.map((c) => c.at)) };
}

/** Several devices' copies as one. Each only ever writes its own, so there is
 *  nothing to overwrite: evidence adds up, and a clear beats what is older. */
export function merge(copies: readonly Marks[]): Marks {
  const clears = copies.flatMap((c) => c.clears);
  return copies.map((c) => obey(c, clears)).reduce((a, b) => {
    const out = { ...a, clears: [], seen: Math.max(a.seen, b.seen), at: Math.max(a.at, b.at), part: { ...a.part } };
    for (const l of LAYERS) out[l] = join(a[l], b[l]);
    for (const [p, ms] of Object.entries(b.part)) out.part[p] = (out.part[p] ?? 0) + ms;
    return out;
  }, noMarks());
}

/** From storage or the database. */
export function readMarks(v: unknown): Marks {
  const o = (v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : 0);
  const m = noMarks();
  for (const l of LAYERS) m[l] = parse(o[l]);
  if (o.part && typeof o.part === "object") for (const [p, ms] of Object.entries(o.part)) if (Number(p) >= 1 && num(ms)) m.part[p] = num(ms);
  if (Array.isArray(o.clears)) m.clears = o.clears.flatMap((c: { pages?: unknown; at?: unknown } | null) => (num(c?.at) ? [{ pages: parse(c!.pages), at: num(c!.at) }] : []));
  m.seen = num(o.seen);
  m.at = num(o.at);
  return m;
}

// ── What it adds up to ─────────────────────────────────────────────────────

export type ChapterState = "read" | "part" | "talked" | "none";
export interface ChapterCoverage { id: string; name: string; from: number; to: number; read: Range[]; talked: Range[]; state: ChapterState }
export interface Coverage {
  pages: number;
  /** Read, heard, said to be read, or estimated. */
  read: Range[];
  /** Talked about in Chat and not read. */
  talked: Range[];
  /** The part of `read` that is only an estimate. */
  guessed: Range[];
  pagesRead: number;
  pct: number;
  chapters: ChapterCoverage[];
  /** The first page not read after the first stretch that was. */
  next: number | null;
  known: boolean;
}

export function coverageOf(pageCount: number, chapters: ReadonlyArray<Pick<Chapter, "id" | "name" | "startPage" | "endPage">>, m: Marks): Coverage {
  const pages = Math.max(0, pageCount);
  const all = (rs: Range[]) => (pages ? within(rs, 1, pages) : rs);
  const sure = all(join(m.read, m.heard, m.told));
  const read = all(join(sure, m.before));
  const talked = all(without(m.talked, read));
  const pagesRead = count(read);
  const done = pages > 0 && pagesRead >= pages * 0.97;
  const next = read.length && !done ? read[0][1] + 1 : null;
  return {
    pages, read, talked, guessed: without(all(m.before), sure), pagesRead,
    pct: !pages || !pagesRead ? 0 : done ? 100 : Math.min(99, Math.max(1, Math.round((pagesRead / pages) * 100))),
    chapters: chapters.map((c) => {
      const r = within(read, c.startPage, c.endPage), t = within(talked, c.startPage, c.endPage);
      const size = Math.max(1, c.endPage - c.startPage + 1);
      return {
        id: c.id, name: c.name, from: c.startPage, to: c.endPage, read: r, talked: t,
        state: count(r) >= size * DONE_SHARE ? "read" : r.length ? "part" : t.length ? "talked" : "none",
      };
    }),
    next: next !== null && pages && next > pages ? null : next,
    known: pagesRead > 0 || talked.length > 0,
  };
}
