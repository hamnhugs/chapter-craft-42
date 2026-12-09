// The live calendar: the one copy of "what the week looks like now" that the
// live view and the bar both draw. Cards in the transcript never read it.
//
// Equilibrium is the truth. This asks it again whenever Chat changed something
// (the "equilibrium-changed" event from equilibriumLink), when the tab comes
// back into view, and once a minute while something is looking, so a change
// made in Equilibrium itself turns up here without anyone asking.

import { useSyncExternalStore } from "react";
import { EQUILIBRIUM_CHANGED_EVENT } from "@/lib/equilibriumLink";
import { calendarCall, errorOf, minutesOf, toDay, type CalDay } from "./calendarData";

export interface CalendarLiveState {
  /** The seven days on show, Monday first. Null before the first answer. */
  days: CalDay[] | null;
  weekOf: string;
  /** Today's date, where the person lives. */
  today: string;
  /** Minutes after midnight at the last answer. */
  now: number;
  /** The day the list is showing. */
  selected: string;
  loading: boolean;
  /** One sentence when Equilibrium could not be read, else null. */
  error: string | null;
  /** A task or block Chat just touched; the view glows it briefly. */
  focusId: string | null;
}

const EMPTY: CalendarLiveState = { days: null, weekOf: "", today: "", now: 0, selected: "", loading: false, error: null, focusId: null };
let state: CalendarLiveState = EMPTY;
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | null = null;
let focusTimer: ReturnType<typeof setTimeout> | null = null;
let seq = 0;
/** The week being looked at: "" follows today. */
let wantWeek = "";

const set = (patch: Partial<CalendarLiveState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

/** Minutes after midnight on this device's clock, to keep "now" moving between answers. */
const deviceNow = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};

async function load(): Promise<void> {
  const mine = ++seq;
  set({ loading: true });
  const [week, day] = await Promise.all([
    calendarCall("GET", `/calendar${wantWeek ? `?week=${encodeURIComponent(wantWeek)}` : ""}`),
    calendarCall("GET", "/today"),
  ]);
  if (mine !== seq) return; // a newer ask is already out
  if (!week.ok) {
    set({ loading: false, error: errorOf(week) });
    return;
  }
  const w = week.data as any;
  const days: CalDay[] = (Array.isArray(w?.days) ? w.days : []).map(toDay);
  const today = day.ok ? String((day.data as any)?.today ?? "") : state.today;
  const now = day.ok ? minutesOf((day.data as any)?.time_now) : deviceNow();
  const inWeek = (d: string) => days.some((x) => x.date === d);
  const selected = inWeek(state.selected) ? state.selected : inWeek(today) ? today : (days[0]?.date ?? "");
  set({ days, weekOf: String(w?.week ?? days[0]?.date ?? ""), today, now, selected, loading: false, error: null });
}

function onVisible() {
  if (!document.hidden && listeners.size > 0) void load();
}
function onChanged() {
  if (listeners.size > 0) void load();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  if (listeners.size === 1 && typeof window !== "undefined") {
    void load();
    timer = setInterval(() => {
      if (!document.hidden) void load();
    }, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(EQUILIBRIUM_CHANGED_EVENT, onChanged);
  }
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) {
      if (timer) clearInterval(timer);
      timer = null;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(EQUILIBRIUM_CHANGED_EVENT, onChanged);
    }
  };
}

export const calendarLive = {
  get: (): CalendarLiveState => state,
  subscribe,
  refresh: (): Promise<void> => load(),
  /** Show a day. A day outside the week on show moves the week. */
  select(date: string): void {
    if (!date) return;
    if (state.days?.some((d) => d.date === date)) {
      set({ selected: date });
      return;
    }
    wantWeek = date;
    state = { ...state, selected: date };
    if (listeners.size > 0) void load();
  },
  /** Step a week back or forward. */
  shiftWeek(dir: 1 | -1): void {
    const base = new Date(`${state.weekOf || state.today}T12:00:00`);
    if (Number.isNaN(base.getTime())) return;
    base.setDate(base.getDate() + dir * 7);
    const next = `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}-${String(base.getDate()).padStart(2, "0")}`;
    wantWeek = next;
    state = { ...state, selected: next };
    void load();
  },
  /** Back to this week, on today. */
  goToday(): void {
    wantWeek = "";
    state = { ...state, selected: state.today };
    void load();
  },
  /** Glow one task or block for a moment: "this is what just changed". */
  focus(id: string | null | undefined, date?: string): void {
    if (date) this.select(date);
    if (!id) return;
    if (focusTimer) clearTimeout(focusTimer);
    set({ focusId: id });
    focusTimer = setTimeout(() => set({ focusId: null }), 4000);
  },
  /** Tick a task done from the live view. Shown at once, then checked against Equilibrium. */
  async complete(taskId: string): Promise<string | null> {
    const before = state.days;
    if (before) {
      const mark = (t: CalDay["loose"][number]) => (t.id === taskId ? { ...t, status: "done", running: false } : t);
      set({ days: before.map((d) => ({ ...d, loose: d.loose.map(mark), blocks: d.blocks.map((b) => ({ ...b, tasks: b.tasks.map(mark) })) })) });
    }
    const a = await calendarCall("PATCH", `/tasks/${encodeURIComponent(taskId)}`, { status: "done" });
    if (!a.ok) {
      set({ days: before, error: errorOf(a) });
      return errorOf(a);
    }
    void load();
    return null;
  },
  /** Tests and the lab page. */
  reset(): void {
    seq++;
    wantWeek = "";
    state = EMPTY;
    listeners.forEach((l) => l());
  },
};

export function useCalendarLive(): CalendarLiveState {
  return useSyncExternalStore(calendarLive.subscribe, calendarLive.get, calendarLive.get);
}

/** The day the list is showing, or null before the first answer. */
export const selectedDay = (s: CalendarLiveState): CalDay | null => s.days?.find((d) => d.date === s.selected) ?? null;
export const todayOf = (s: CalendarLiveState): CalDay | null => s.days?.find((d) => d.date === s.today) ?? null;
