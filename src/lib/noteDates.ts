import { supabase } from "@/integrations/supabase/client";

/**
 * When a note was entered, and how to say it. One home for both, so every
 * list, card and tool gives the same answer. docs/chat-fixes/notes.md
 *
 * What the columns really mean on knowledge_entries:
 * - created_at: when THIS ROW was written. A correction writes a new row
 *   (supersede_knowledge_entry), so for a corrected note it is the day of the
 *   correction. The day it was first entered is on the retired row behind it.
 * - updated_at: bumped by the app's own upkeep too (search vectors, the
 *   nightly one-line summary, refiling, reviews). It is NOT "last edited" and
 *   is never shown as that.
 */

// ── Calendar arithmetic, in the reader's own time zone ─────────────────────

const pad = (n: number) => String(n).padStart(2, "0");

export function parseDate(v: string | number | Date | null | undefined): Date | null {
  if (v === null || v === undefined || v === "") return null;
  const d = v instanceof Date ? v : new Date(v);
  return Number.isNaN(d.getTime()) || d.getTime() <= 0 ? null : d;
}

/** Whole calendar days from `a` to `b`. Counted from the dates, never from
 *  elapsed hours: a day is 23 or 25 hours long when the clocks change. */
export function calendarDays(a: Date, b: Date): number {
  return Math.round(
    (Date.UTC(b.getFullYear(), b.getMonth(), b.getDate()) - Date.UTC(a.getFullYear(), a.getMonth(), a.getDate())) / 86_400_000,
  );
}

/** Milliseconds until the date changes here. */
export function msToMidnight(now: Date): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime();
}

/** "Today 3:42 PM", "Yesterday", "Dec 21", "Dec 21, 2025". `long` keeps the
 *  time on every one of them. "" when there is no usable date. */
export function friendlyDate(
  value: string | number | Date | null | undefined,
  { now = new Date(), long = false, locale }: { now?: Date; long?: boolean; locale?: string } = {},
): string {
  const d = parseDate(value);
  if (!d) return "";
  const time = d.toLocaleTimeString(locale, { hour: "numeric", minute: "2-digit" });
  const days = calendarDays(d, now);
  if (days === 0) return `Today ${time}`;
  if (days === 1) return long ? `Yesterday ${time}` : "Yesterday";
  const day = d.toLocaleDateString(locale, {
    month: "short", day: "numeric", ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return long ? `${day}, ${time}` : day;
}

/** "Monday, December 21, 2026 at 3:42 PM" */
export function exactDate(value: string | number | Date | null | undefined, locale?: string): string {
  const d = parseDate(value);
  return d ? d.toLocaleString(locale, { dateStyle: "full", timeStyle: "short" }) : "";
}

// ── For Chat: plain, unambiguous, in the user's time zone ───────────────────

/** "2026-12-21" */
export function localDay(value: string | number | Date | null | undefined): string {
  const d = parseDate(value);
  return d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` : "";
}

/** "Monday 2026-12-21 15:42" */
export function localStamp(value: string | number | Date | null | undefined): string {
  const d = parseDate(value);
  return d ? `${d.toLocaleDateString("en-US", { weekday: "long" })} ${localDay(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}` : "";
}

/** Rides with each message, never in the cached instructions: without it the
 *  model has no idea what "yesterday" is. */
export function clockNote(now = new Date()): string {
  let zone = "";
  try { zone = Intl.DateTimeFormat().resolvedOptions().timeZone || ""; } catch { /* unnamed zone */ }
  return `[App note: it is ${localStamp(now)} for the user${zone ? ` (${zone})` : ""}. Dates on their notes are in this time zone.]`;
}

/** Local calendar days, both ends included → instants to query between.
 *  null = no range asked for; { error } = a day we can't read. */
export function dayRange(from: unknown, to: unknown): { start?: string; end?: string } | { error: string } | null {
  const read = (v: unknown, plus: number): string | null | undefined => {
    const s = String(v ?? "").trim();
    if (!s) return undefined;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    const d = m && new Date(+m[1], +m[2] - 1, +m[3]);
    if (!m || !d || localDay(d) !== s) return null;
    return new Date(+m[1], +m[2] - 1, +m[3] + plus).toISOString();
  };
  const start = read(from, 0), end = read(to, 1);
  if (start === null || end === null) return { error: "saved_from and saved_to must be real days written YYYY-MM-DD." };
  if (!start && !end) return null;
  if (start && end && start >= end) return { error: "saved_from is after saved_to." };
  return { ...(start ? { start } : {}), ...(end ? { end } : {}) };
}

// ── First entered, and corrected ────────────────────────────────────────────

export interface RetiredRow { id: string; superseded_by: string; created_at: string; valid_to: string | null }
export interface NoteDates {
  /** The day the note was first written down. */
  entered: string | null;
  /** When its text was last corrected, if it was. */
  corrected: string | null;
}

/** A correction retires the old row in the same transaction that writes the
 *  new one, so the two stamps match. Resolving a clash with "keep this one"
 *  also points the loser at the winner, but the winner was not rewritten and
 *  keeps its own date. */
const SAME_WRITE_MS = 2_000;

export function resolveNoteDates(row: { id: string; created_at?: string | null }, retired: readonly RetiredRow[]): NoteDates {
  const own = parseDate(row.created_at);
  if (!own) return { entered: null, corrected: null };
  let first = own;
  let corrected = false;
  const seen = new Set([row.id]);
  const walk = (id: string, at: Date) => {
    for (const r of retired) {
      if (r.superseded_by !== id || seen.has(r.id)) continue;
      const closed = parseDate(r.valid_to), made = parseDate(r.created_at);
      if (!closed || !made || Math.abs(closed.getTime() - at.getTime()) > SAME_WRITE_MS) continue;
      seen.add(r.id);
      if (id === row.id) corrected = true;
      if (made < first) first = made;
      walk(r.id, made);
    }
  };
  walk(row.id, own);
  return { entered: first.toISOString(), corrected: corrected ? own.toISOString() : null };
}

const TTL_MS = 60_000;
let retiredCache: { at: number; rows: Promise<RetiredRow[]> } | null = null;
export function forgetRetiredRows(): void { retiredCache = null; }
if (typeof window !== "undefined") {
  try { window.addEventListener("knowledge-entries-changed", forgetRetiredRows); } catch { /* non-browser */ }
}

/** Every retired version (few: one per correction). A failure means dates
 *  fall back to the row's own, never an error on screen. */
export function fetchRetiredRows(): Promise<RetiredRow[]> {
  if (retiredCache && Date.now() - retiredCache.at < TTL_MS) return retiredCache.rows;
  const rows = (async () => {
    try {
      const out: RetiredRow[] = [];
      for (let from = 0; from < 10_000; from += 1000) {
        const { data, error } = await (supabase.from("knowledge_entries") as any)
          .select("id, superseded_by, created_at, valid_to")
          .not("superseded_by", "is", null)
          .order("id", { ascending: true })
          .range(from, from + 999);
        if (error || !Array.isArray(data)) return out;
        out.push(...data);
        if (data.length < 1000) break;
      }
      return out;
    } catch {
      return [];
    }
  })();
  retiredCache = { at: Date.now(), rows };
  return rows;
}

/** Dates for a handful of notes, by id. Missing ids are simply absent. */
export async function fetchNoteDates(ids: string[]): Promise<Map<string, NoteDates>> {
  const out = new Map<string, NoteDates>();
  if (ids.length === 0) return out;
  try {
    const [{ data }, retired] = await Promise.all([
      (supabase.from("knowledge_entries") as any).select("id, created_at").in("id", ids),
      fetchRetiredRows(),
    ]);
    for (const r of Array.isArray(data) ? data : []) out.set(r.id, resolveNoteDates(r, retired));
  } catch { /* dates are an extra */ }
  return out;
}

/** The same dates as a tool result's fields. */
export function dateFields(d: NoteDates | undefined): { saved_at?: string; corrected_at?: string } {
  return {
    ...(d?.entered ? { saved_at: localStamp(d.entered) } : {}),
    ...(d?.corrected ? { corrected_at: localStamp(d.corrected) } : {}),
  };
}

/** Living notes first entered in a range although their text was corrected
 *  later, so the living row itself falls outside it. */
export function correctedNotesFrom(range: { start?: string; end?: string }, retired: readonly RetiredRow[]): string[] {
  const next = new Map(retired.map((r) => [r.id, r.superseded_by]));
  const inRange = (iso: string) => {
    const t = Date.parse(iso);
    return (!range.start || t >= Date.parse(range.start)) && (!range.end || t < Date.parse(range.end));
  };
  const out = new Set<string>();
  for (const r of retired) {
    if (!inRange(r.created_at)) continue;
    let id = r.superseded_by;
    for (let i = 0; i < 50 && next.has(id); i++) id = next.get(id)!;
    out.add(id);
  }
  return [...out];
}

// ── The list's order ────────────────────────────────────────────────────────

export type NoteOrder = "newest" | "oldest";
const ORDER_KEY = "notes_order";
export function readNoteOrder(): NoteOrder {
  try { return localStorage.getItem(ORDER_KEY) === "oldest" ? "oldest" : "newest"; } catch { return "newest"; }
}
export function saveNoteOrder(o: NoteOrder): void {
  try { localStorage.setItem(ORDER_KEY, o); } catch { /* this visit only */ }
}
/** By the day entered. Notes without a date go last either way. */
export function sortByEntered<T extends { id: string }>(notes: readonly T[], dates: Map<string, NoteDates>, order: NoteOrder): T[] {
  const at = (n: T) => parseDate(dates.get(n.id)?.entered)?.getTime() ?? null;
  return [...notes].sort((a, b) => {
    const x = at(a), y = at(b);
    if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
    return order === "newest" ? y - x : x - y;
  });
}
