// Something to do on the phone at a time: a saved program, or a task in the
// person's words with the exact text to post.
//
// The person approves it once, on a card that shows everything, the text
// included. The app keeps the clock (Schedules.kt) and only says "it is time"
// once the phone is unlocked: Bookworm never unlocks a phone. So one can be
// late. A little late, it says so and starts; more than three hours, it asks.

import { useSyncExternalStore } from "react";
import { onNative, sendNative } from "@/lib/nativeShell";
import { askPhone, phoneCan } from "@/lib/phone/phoneLink";
import { plainWords, timesIn } from "@/lib/phone/phoneWords";
import { programRunner } from "@/lib/phone/programRunner";
import { programStore } from "@/lib/phone/programs";
import type { PhoneProgram } from "@/lib/phone/programTypes";
import { screenAgent } from "@/lib/phone/screenAgent";

const KEY = "cc-phone-schedules";
export const MAX_SCHEDULES = 30;
const ON_TIME_MS = 2 * 60_000;
export const ASK_AFTER_MS = 3 * 3600_000;
export const NOTICE_MS = 10_000;
/** A finished one stays in the list this long, to be read. */
const KEEP_MS = 24 * 3600_000;

export type ScheduleWhen = { at: number } | { hour: number; minute: number; /** 1 = Sunday … 7 = Saturday */ days: number[] };
export type ScheduleRun = { program: string } | { said: string; hint?: string; text?: string };
export interface Schedule {
  id: string; name: string; when: ScheduleWhen; run: ScheduleRun;
  /** 0: it is over. */
  nextAt: number;
  approvedAt: number;
  last?: { at: number; line: string };
}

/** The next time after `from`. 0 = never again. */
export function nextTime(w: ScheduleWhen, from = Date.now()): number {
  if ("at" in w) return w.at > from ? w.at : 0;
  for (let d = 0; d <= 7; d++) {
    const t = new Date(from);
    t.setDate(t.getDate() + d);
    t.setHours(w.hour, w.minute, 0, 0);
    if (t.getTime() > from && w.days.includes(t.getDay() + 1)) return t.getTime();
  }
  return 0;
}

const DAY = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const clock = (h: number, m: number) => `${h % 12 || 12}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
export function sayTime(w: ScheduleWhen, now = Date.now()): string {
  if ("at" in w) {
    const t = new Date(w.at), day = (x: number) => new Date(x).setHours(0, 0, 0, 0);
    const away = Math.round((day(w.at) - day(now)) / 86_400_000);
    const date = away === 0 ? "Today" : away === 1 ? "Tomorrow" : t.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
    return `${date} at ${clock(t.getHours(), t.getMinutes())}`;
  }
  const d = [...w.days].sort();
  const days = d.length === 7 ? "day" : d.join() === "2,3,4,5,6" ? "weekday" : d.join() === "1,7" ? "Saturday and Sunday" : d.map((x) => DAY[x - 1]).join(", ").replace(/, ([^,]*)$/, " and $1");
  return `Every ${days} at ${clock(w.hour, w.minute)}`;
}

// ── Keeping them ────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;
function readOne(s: Loose): Schedule | null {
  const w = s?.when, r = s?.run;
  const when = Number.isFinite(w?.at) ? { at: Number(w.at) } : Number.isInteger(w?.hour) && Number.isInteger(w?.minute) && Array.isArray(w?.days) && w.days.length ? { hour: w.hour, minute: w.minute, days: w.days.map(Number) } : null;
  const run = typeof r?.program === "string" ? { program: r.program } : typeof r?.said === "string" ? { said: r.said, ...(r.hint ? { hint: String(r.hint) } : {}), ...(r.text ? { text: String(r.text) } : {}) } : null;
  return when && run && typeof s.id === "string" ? { id: s.id, name: String(s.name ?? "").slice(0, 60), when, run, nextAt: Number(s.nextAt) || 0, approvedAt: Number(s.approvedAt) || 0, ...(s.last ? { last: { at: Number(s.last.at) || 0, line: String(s.last.line ?? "") } } : {}) } : null;
}
function load(): Schedule[] {
  try { const a = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(a) ? a.map(readOne).filter((x): x is Schedule => !!x) : []; } catch { return []; }
}

let all: Schedule[] = load();
const subs = new Set<() => void>();
function put(next: Schedule[], sync = true): void {
  const kept = next.filter((s) => s.nextAt || Date.now() - (s.last?.at ?? 0) < KEEP_MS);
  localStorage.setItem(KEY, JSON.stringify(kept)); // full: throws, and nothing has changed
  all = kept;
  for (const cb of Array.from(subs)) cb();
  if (sync) void tellPhone();
}
const change = (id: string, p: Partial<Schedule>, sync = false) => put(all.map((s) => (s.id === id ? { ...s, ...p } : s)), sync);

/** The app's list is this list. `exact` false: Android may be some minutes late. */
export async function tellPhone(): Promise<{ ok: boolean; exact: boolean }> {
  if (!phoneCan("schedule")) return { ok: false, exact: false };
  const a = await askPhone("schedule", { items: all.filter((s) => s.nextAt).map((s) => ({ id: s.id, at: s.nextAt })) });
  return { ok: a.ok, exact: a.exact !== false };
}

export const schedules = {
  get: () => all,
  subscribe: (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; },
  /** From the person's own yes to the card. Throws, in plain words. */
  approve(s: Omit<Schedule, "nextAt" | "approvedAt">): Schedule {
    const nextAt = nextTime(s.when);
    if (!nextAt) throw new Error("That time has already passed.");
    const others = all.filter((x) => x.id !== s.id);
    if (others.filter((x) => x.nextAt).length >= MAX_SCHEDULES) throw new Error(`There is room for ${MAX_SCHEDULES}. Cancel one first.`);
    const full: Schedule = { ...s, nextAt, approvedAt: Date.now() };
    put([...others, full]);
    return full;
  },
  cancel(id: string): void { put(all.filter((s) => s.id !== id)); if (due?.item.id === id) settle("no"); queue = queue.filter((q) => q.item.id !== id); },
  find(name: string): Schedule | undefined {
    const n = plainWords(name).replace(/ /g, "");
    return n ? all.find((s) => s.nextAt && plainWords(s.name).replace(/ /g, "") === n) ?? all.find((s) => s.nextAt && plainWords(s.name).replace(/ /g, "").includes(n)) : undefined;
  },
  reload(): void { all = load(); for (const cb of Array.from(subs)) cb(); },
};
export const useSchedules = (): Schedule[] => useSyncExternalStore(schedules.subscribe, schedules.get, schedules.get);

// ── When it is time ─────────────────────────────────────────────────────────

export interface Due { item: Schedule; at: number; phase: "notice" | "ask"; line: string }
let due: Due | null = null;
let queue: { item: Schedule; at: number }[] = [];
let settle: (a: "yes" | "no") => void = () => {};
/** Shows it in Chat: a run's card, or a question. */
let show: ((what: { due: Due } | { program: PhoneProgram; runId: string } | { task: string; said: string; text?: string } | { line: string }) => void) | null = null;
const dueSubs = new Set<() => void>();
const setDue = (d: Due | null) => { due = d; for (const cb of Array.from(dueSubs)) cb(); };
export const dueNow = {
  get: () => due,
  subscribe: (cb: () => void) => { dueSubs.add(cb); return () => { dueSubs.delete(cb); }; },
  /** "Yes" starts it now; "no" leaves it out this time. */
  answer: (a: "yes" | "no"): boolean => { if (!due) return false; settle(a); return true; },
  setShow: (cb: typeof show) => { show = cb; if (cb) void pump(); },
};

/** The app says it is time. Taken once, whatever it repeats. */
export function comeDue(id: string, at: number): void {
  const item = all.find((s) => s.id === id && s.nextAt);
  // Cancelled since, or changed to another time.
  if (!item || item.nextAt > Date.now() + 60_000) { sendNative({ type: "schedule-got", id }); return; }
  if (queue.some((q) => q.item.id === id) || due?.item.id === id) return;
  queue.push({ item, at: Number(at) || item.nextAt });
  void pump();
}

const busy = () => screenAgent.active() || programRunner.active();
let pumping = false;
async function pump(): Promise<void> {
  if (pumping || due || !show || !queue.length || busy()) return;
  pumping = true;
  const { item, at } = queue.shift()!;
  try {
    // Told to the app only now: had the page died before this, it comes again.
    sendNative({ type: "schedule-got", id: item.id });
    const late = Date.now() - at;
    change(item.id, { nextAt: nextTime(item.when), last: { at: Date.now(), line: "Not done." } }, true);
    if (late > ON_TIME_MS) {
      const ask = late > ASK_AFTER_MS;
      const was = `${item.name} was set for ${"at" in item.when ? sayTime(item.when).replace(/^(Today|Tomorrow) at /, "") : clock(item.when.hour, item.when.minute)}. I could not do it then.`;
      const line = ask ? `${was} Shall I still do it?` : `${was} I'll start in ten seconds. Say stop to leave it.`;
      const answered = new Promise<"yes" | "no">((r) => { settle = r; });
      setDue({ item, at, phase: ask ? "ask" : "notice", line });
      show({ due: due! });
      const spoken = screenAgent.say(line);
      const a = await (ask ? answered : Promise.race([answered, spoken.then(() => new Promise<"yes">((r) => setTimeout(() => r("yes"), NOTICE_MS)))]));
      setDue(null);
      if (a === "no") { change(item.id, { last: { at: Date.now(), line: "You left it out." } }); return; }
    }
    start(item);
  } catch (e) {
    console.error("[schedule]", e);
  } finally { pumping = false; setTimeout(() => void pump(), 0); }
}

function start(item: Schedule): void {
  const done = (line: string) => { if (all.some((s) => s.id === item.id)) change(item.id, { last: { at: Date.now(), line } }); };
  if ("program" in item.run) {
    const p = programStore.byId(item.run.program);
    if (!p) { const line = `${item.name}: its program is no longer on this phone.`; done(line); show?.({ line }); void screenAgent.say(line); return; }
    const runId = programRunner.run(p);
    show?.({ program: p, runId });
    const off = programRunner.subscribe(() => {
      const r = programRunner.get();
      if (r?.runId === runId && programRunner.active()) return;
      off();
      done(r?.runId !== runId || r.phase === "stopped" ? "Stopped." : r.phase === "failed" || r.problems.length ? `It did not finish. ${r.problems.join(". ")}` : "Done.");
    });
    return;
  }
  const { said, hint, text } = item.run;
  const id = crypto.randomUUID();
  // Approved with every word in view, so it may press what those words ask for.
  // Money still asks.
  screenAgent.start({ id, said, hint, text, mode: "auto", note: "The time the user chose has come. Do it now. Do not schedule it in the app." });
  show?.({ task: id, said, text });
  const off = screenAgent.subscribe(() => {
    const r = screenAgent.get();
    if (r?.task.id === id && screenAgent.active()) return;
    off();
    done(r?.task.id === id ? r.report ?? "Done." : "Stopped.");
  });
}

screenAgent.subscribe(() => { if (queue.length) void pump(); });
programRunner.subscribe(() => { if (queue.length) void pump(); });
onNative("schedule-due", (m) => comeDue(String(m.id), Number(m.at)));
// The app may have been installed again since: its list is made this one's.
onNative("info", () => { setTimeout(() => { if (all.some((s) => s.nextAt)) void tellPhone(); }, 0); });

// ── "Every weekday at 6 pm run Morning post" ────────────────────────────────

export function daysIn(text: string): number[] {
  const t = plainWords(text);
  if (/\b(?:every ?day|daily|every (?:morning|evening|night|afternoon))\b/.test(t)) return [1, 2, 3, 4, 5, 6, 7];
  if (/\bweek ?days?\b/.test(t)) return [2, 3, 4, 5, 6];
  if (/\bweek ?ends?\b/.test(t)) return [1, 7];
  return DAY.flatMap((d, i) => (new RegExp(`\\b${d.toLowerCase()}s?\\b`).test(t) ? [i + 1] : []));
}

/** A whole message that only puts a saved program on the clock; else null, and
 *  Chat makes sense of it. */
export function scheduleWords(text: string, now = Date.now()): { program: PhoneProgram; when: ScheduleWhen } | null {
  if (text.length > 140) return null;
  const t = plainWords(text).replace(/\b(?:please|hey|ok|okay|bookworm|can you|could you)\b/g, " ").replace(/\s+/g, " ").trim();
  const WHEN = "((?:every|each|on|daily|tomorrow|today|tonight|at)\\b.*)";
  const m = t.match(new RegExp(`^${WHEN} (?:run|start|do) (?:the |my )?(.+?)(?: program| routine)?$`)) ?? (() => { const r = t.match(new RegExp(`^(?:run|start|schedule) (?:the |my )?(.+?)(?: program| routine)? ${WHEN}$`)); return r && [r[0], r[2], r[1]]; })();
  const program = m && programStore.find(m[2]);
  const times = m ? timesIn(m[1]) : [];
  if (!program || times.length !== 1 || !times[0].sure) return null;
  const { hour, minute } = times[0];
  const days = daysIn(m[1]);
  if (/\b(?:every|each|daily)\b/.test(m[1])) return days.length ? { program, when: { hour, minute, days } } : null;
  if (days.length) return null; // "on Friday": this one or every one?
  const at = new Date(now);
  if (/\btomorrow\b/.test(m[1])) at.setDate(at.getDate() + 1);
  at.setHours(hour, minute, 0, 0);
  if (at.getTime() <= now) { if (/\b(?:today|tonight)\b/.test(m[1])) return null; at.setDate(at.getDate() + 1); }
  return { program, when: { at: at.getTime() } };
}

/** Tests. */
export const resetSchedules = (): void => { all = []; queue = []; due = null; pumping = false; settle = () => {}; for (const cb of Array.from(subs)) cb(); };
