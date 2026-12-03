// The calendar's data, as the cards and the live view draw it.
//
// Equilibrium answers with more than a small card needs and in its own wording
// (docs/api.md in ~/Work/program-launchpad). Everything is turned into these
// shapes at the door, so one change over there is one change here.

import { callEquilibrium, type EquilibriumAnswer } from "@/lib/equilibriumLink";

export interface CalBook {
  id: string;
  title: string;
}
export interface CalTask {
  id: string;
  title: string;
  /** pending, done, missed, dropped. */
  status: string;
  running: boolean;
  minutes: number;
  blockId: string | null;
  /** A library book this task is about ("read Dune"), when it was planned from here. */
  book: CalBook | null;
}
export interface CalBlock {
  id: string;
  title: string;
  /** Minutes after midnight. */
  start: number;
  end: number;
  kind: string;
  skipped: boolean;
  moved: boolean;
  tasks: CalTask[];
}
export interface CalDay {
  date: string;
  weekday: string;
  blocks: CalBlock[];
  loose: CalTask[];
}
/** What a day card keeps: the day, and when "now" was. */
export interface DayCardData {
  day: CalDay;
  today: string;
  /** Minutes after midnight when it was read. */
  now: number;
}
export interface WeekCardData {
  weekOf: string;
  today: string;
  days: { date: string; weekday: string; items: number; done: number }[];
  /** The next few things from now on, soonest first. */
  next: { title: string; date: string; weekday: string; start: number | null }[];
}
/** A receipt: one thing Chat changed. */
export interface ChangeCardData {
  /** added, done, started, paused, missed, let go, back, moved, changed, deleted, skipped, restored. */
  verb: string;
  what: "task" | "block" | "goal" | "day";
  title: string;
  date?: string;
  weekday?: string;
  /** "9:30pm–10pm", already in words. */
  when?: string;
  book?: CalBook | null;
  /** What the live view should glow, when it is showing. */
  focusId?: string;
  /** More than one thing was made at once ("every day"). */
  count?: number;
}

const num = (v: unknown, d = 0): number => (typeof v === "number" && Number.isFinite(v) ? v : d);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

export function bookOf(link: unknown): CalBook | null {
  if (!link || typeof link !== "object") return null;
  const l = link as Record<string, unknown>;
  if (l.app !== "bookworm" || l.kind !== "book" || typeof l.id !== "string") return null;
  return { id: l.id, title: text(l.label) || "a book" };
}

export function toTask(t: any): CalTask {
  return {
    id: text(t?.id),
    title: text(t?.title),
    status: text(t?.status) || "pending",
    running: t?.running === true,
    minutes: num(t?.estimated_minutes, 30),
    blockId: typeof t?.block_id === "string" ? t.block_id : null,
    book: bookOf(t?.link),
  };
}
export function toDay(d: any): CalDay {
  return {
    date: text(d?.date),
    weekday: text(d?.weekday),
    blocks: (Array.isArray(d?.blocks) ? d.blocks : []).map(
      (b: any): CalBlock => ({
        id: text(b?.id),
        title: text(b?.title),
        start: num(b?.start),
        end: num(b?.end),
        kind: text(b?.kind) || "work",
        skipped: b?.skipped === true,
        moved: b?.moved === true,
        tasks: (Array.isArray(b?.tasks) ? b.tasks : []).map(toTask),
      }),
    ),
    loose: (Array.isArray(d?.loose_tasks) ? d.loose_tasks : []).map(toTask),
  };
}

/** "HH:MM" from Equilibrium to minutes after midnight. */
export function minutesOf(hhmm: unknown): number {
  const m = /^(\d{1,2}):(\d{2})/.exec(text(hhmm));
  return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
}

/** 870 → "2:30pm", 540 → "9am": the way a person says it. */
export function sayTime(min: number): string {
  const h24 = Math.floor(min / 60) % 24;
  const m = min % 60;
  const h = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h}${m ? `:${String(m).padStart(2, "0")}` : ""}${h24 < 12 ? "am" : "pm"}`;
}
export const sayRange = (start: number, end: number): string => `${sayTime(start)}–${sayTime(end)}`;

/** 95 → "1 h 35 min", 30 → "30 min". */
export function sayMinutes(min: number): string {
  const m = Math.max(0, Math.round(min));
  if (m < 60) return `${m} min`;
  return m % 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m / 60} h`;
}

/** "2026-12-03" → "Thu 3". */
export function sayDate(date: string): string {
  const d = new Date(`${date}T12:00:00`);
  if (Number.isNaN(d.getTime())) return date;
  return `${d.toLocaleDateString("en-US", { weekday: "short" })} ${d.getDate()}`;
}

/** Everything a day holds, block tasks and loose ones. */
export const dayTasks = (d: CalDay): CalTask[] => [...d.blocks.flatMap((b) => (b.skipped ? [] : b.tasks)), ...d.loose];
const open = (t: CalTask) => t.status === "pending" || t.status === "missed";

/** How many things a day has to show, and how many are done. A block with no
 *  tasks of its own still counts as one thing on the day. */
export function dayCounts(d: CalDay): { items: number; done: number } {
  let items = d.loose.length;
  let done = d.loose.filter((t) => t.status === "done").length;
  for (const b of d.blocks) {
    if (b.skipped) continue;
    if (b.tasks.length === 0) items += 1;
    items += b.tasks.length;
    done += b.tasks.filter((t) => t.status === "done").length;
  }
  return { items, done };
}

export interface AgendaRow {
  key: string;
  /** Minutes after midnight, or null for a task with no block. */
  start: number | null;
  end: number | null;
  title: string;
  kind: string;
  blockId: string | null;
  skipped: boolean;
  tasks: CalTask[];
}

/** A day as a list, earliest first, loose tasks last. */
export function agenda(d: CalDay): AgendaRow[] {
  const rows: AgendaRow[] = [...d.blocks]
    .sort((a, b) => a.start - b.start)
    .map((b) => ({ key: b.id, start: b.start, end: b.end, title: b.title, kind: b.kind, blockId: b.id, skipped: b.skipped, tasks: b.tasks }));
  if (d.loose.length) rows.push({ key: "loose", start: null, end: null, title: "Any time", kind: "loose", blockId: null, skipped: false, tasks: d.loose });
  return rows;
}

/** The thing to look at now: what is running, else what is going on, else what
 *  comes next today. Null when the day is over or empty. */
export function nextUp(d: CalDay, now: number): { row: AgendaRow; state: "running" | "now" | "next" } | null {
  const rows = agenda(d).filter((r) => !r.skipped);
  const running = rows.find((r) => r.tasks.some((t) => t.running));
  if (running) return { row: running, state: "running" };
  const current = rows.find((r) => r.start !== null && r.end !== null && r.start <= now && now < r.end);
  if (current) return { row: current, state: "now" };
  const next = rows.find((r) => r.start !== null && r.start > now);
  return next ? { row: next, state: "next" } : null;
}

/** The bar's one line for a day. */
export function peekLine(d: CalDay | null, now: number): string {
  if (!d) return "Calendar";
  const up = nextUp(d, now);
  if (!up) {
    const left = dayTasks(d).filter(open).length;
    return left ? `${left} left today, no more blocks` : "Nothing more today";
  }
  const { row, state } = up;
  if (state === "running") return `Now: ${row.tasks.find((t) => t.running)?.title ?? row.title}`;
  if (state === "now") return `Now: ${row.title}, until ${sayTime(row.end ?? 0)}`;
  const wait = (row.start ?? 0) - now;
  return `Next: ${row.title} at ${sayTime(row.start ?? 0)}${wait <= 90 ? `, in ${sayMinutes(wait)}` : ""}`;
}

export function weekCard(days: CalDay[], weekOf: string, today: string, now: number): WeekCardData {
  const next: WeekCardData["next"] = [];
  for (const d of days) {
    if (d.date < today) continue;
    for (const r of agenda(d)) {
      if (r.skipped || r.kind === "loose") continue;
      if (d.date === today && (r.end ?? 0) <= now) continue;
      if (next.length < 3) next.push({ title: r.title, date: d.date, weekday: d.weekday, start: r.start });
    }
  }
  return { weekOf, today, days: days.map((d) => ({ date: d.date, weekday: d.weekday, ...dayCounts(d) })), next };
}

/** How the live view reaches Equilibrium. Swapped out by the lab page and the tests. */
export type CalendarTransport = (method: "GET" | "PATCH", path: string, body?: unknown) => Promise<EquilibriumAnswer>;
const real: CalendarTransport = (method, path, body) => callEquilibrium(method, path, body);
let transport: CalendarTransport = real;
export const setCalendarTransport = (t: CalendarTransport | null): void => {
  transport = t ?? real;
};
/** A stand-in is answering (the lab page): there is a calendar to show without a link. */
export const calendarIsStandIn = (): boolean => transport !== real;
export const calendarCall: CalendarTransport = (method, path, body) => transport(method, path, body);

/** The sentence a failed call came back with. */
export const errorOf = (a: EquilibriumAnswer): string => (a.ok ? "" : (a as Extract<EquilibriumAnswer, { ok: false }>).error);
