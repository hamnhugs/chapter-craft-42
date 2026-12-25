import type { Wormhole } from "./types";

/**
 * When the worm may look, and when it may speak.
 *
 * Looking costs a few small calls to the reader's own model, so it waits for
 * a page that is really being read and stops at a daily count. Speaking costs
 * attention, which is dearer: at most one nudge every few pages, fewer each
 * time a find is waved away. A find that doesn't earn a nudge isn't lost; it
 * is there when the worm is tapped.
 */

/** Time on a page before it counts as being read. */
export const DWELL_MS = 9_000;
/** Pages looked at on its own in one day. A tap always looks. */
export const PAGES_PER_DAY = 60;
export const MIN_GAP_PAGES = 3;
const MAX_GAP_PAGES = 24;

const KEY = "cc_wormhole_manners";

export interface Manners {
  day: string;
  looked: number;
  /** Pages turned to (and read) since the last nudge. */
  sinceNudge: number;
  /** Pages that must pass between nudges. */
  gap: number;
}

const today = (now: Date) => `${now.getFullYear()}-${now.getMonth() + 1}-${now.getDate()}`;
export const fresh = (now = new Date()): Manners => ({ day: today(now), looked: 0, sinceNudge: MIN_GAP_PAGES, gap: MIN_GAP_PAGES });

export function rollDay(m: Manners, now = new Date()): Manners {
  return m.day === today(now) ? m : { ...m, day: today(now), looked: 0 };
}
export const mayLook = (m: Manners) => m.looked < PAGES_PER_DAY;
export const mayNudge = (m: Manners) => m.sinceNudge >= m.gap;
export const pageRead = (m: Manners): Manners => ({ ...m, sinceNudge: m.sinceNudge + 1 });
export const looked = (m: Manners): Manners => ({ ...m, looked: m.looked + 1 });
export const nudged = (m: Manners): Manners => ({ ...m, sinceNudge: 0 });
/** Opened: it was worth it, so the gap comes back down. */
export const welcomed = (m: Manners): Manners => ({ ...m, gap: Math.max(MIN_GAP_PAGES, Math.floor(m.gap / 2)) });
/** "Not a real link": leave more room before the next one. */
export const waved = (m: Manners): Manners => ({ ...m, gap: Math.min(MAX_GAP_PAGES, m.gap * 2) });

export function loadManners(): Manners {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || "null");
    if (v && typeof v.day === "string" && [v.looked, v.sinceNudge, v.gap].every((n) => Number.isFinite(n))) return rollDay(v);
  } catch { /* unreadable: start again */ }
  return fresh();
}
export function saveManners(m: Manners): void {
  try { localStorage.setItem(KEY, JSON.stringify(m)); } catch { /* this visit only */ }
}

// ── What was found, kept on the device ────────────────────────────────────

const FINDS = "cc_wormhole_finds";
const MAX_PAGES = 400;

interface PageFinds { at: number; library: string; links: Wormhole[] }
type Finds = Record<string, PageFinds>;

const keyOf = (uid: string, bookId: string, page: number) => `${uid}|${bookId}|${page}`;
function readFinds(): Finds {
  try { return (JSON.parse(localStorage.getItem(FINDS) || "{}") as Finds) || {}; } catch { return {}; }
}
function writeFinds(f: Finds) {
  const keys = Object.keys(f);
  if (keys.length > MAX_PAGES) {
    keys.sort((a, b) => f[a].at - f[b].at).slice(0, keys.length - MAX_PAGES).forEach((k) => delete f[k]);
  }
  try { localStorage.setItem(FINDS, JSON.stringify(f)); } catch { /* full: found again next time */ }
}

/** What this page led to last time, or null if it should be looked at. A page
 *  that led nowhere is looked at again once the library has changed; links to
 *  books that are gone are dropped. */
export function recall(uid: string, bookId: string, page: number, library: string, has: (bookId: string) => boolean): Wormhole[] | null {
  const hit = readFinds()[keyOf(uid, bookId, page)];
  if (!hit) return null;
  const links = hit.links.filter((l) => has(l.there.bookId));
  return links.length > 0 || hit.library === library ? links : null;
}
export function keep(uid: string, bookId: string, page: number, library: string, links: Wormhole[]): void {
  const f = readFinds();
  f[keyOf(uid, bookId, page)] = { at: Date.now(), library, links };
  writeFinds(f);
}
export function drop(uid: string, link: Wormhole): void {
  const f = readFinds();
  const hit = f[keyOf(uid, link.here.bookId, link.here.page)];
  if (!hit) return;
  hit.links = hit.links.filter((l) => l.id !== link.id);
  writeFinds(f);
}
export function forgetFinds(uid: string): void {
  const f = readFinds();
  for (const k of Object.keys(f)) if (k.startsWith(`${uid}|`)) delete f[k];
  writeFinds(f);
}

/** Short stamp for "the library as it is now". */
export function libraryStamp(bookIds: readonly string[]): string {
  let h = 0;
  for (const c of [...bookIds].sort().join()) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return `${bookIds.length}.${(h >>> 0).toString(36)}`;
}

// ── The trip: where "Back" goes ───────────────────────────────────────────

export interface Trip { from: { bookId: string; page: number; quote: string; title: string }; toBookId: string }
let trip: Trip | null = null;
const riders = new Set<() => void>();
export const tripStore = {
  get: () => trip,
  set: (t: Trip | null) => { trip = t; riders.forEach((r) => r()); },
  subscribe: (r: () => void) => { riders.add(r); return () => { riders.delete(r); }; },
};
