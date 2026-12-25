/**
 * What a book's activity means: unopened, in use, or gone quiet — and which
 * books are worth asking about when the library offers to tidy itself.
 * Pure; the numbers come from lib/readingLog.ts.
 */
import type { BookActivity } from "@/lib/readingLog";

const DAY = 86_400_000;
/** No use for this long: the card says so. */
export const QUIET_DAYS = 60;
/** Old enough to ask about. */
export const ASK_UNOPENED_DAYS = 30;
export const ASK_QUIET_DAYS = 90;
/** "Keep" leaves a book out of the question for this long. */
export const KEEP_DAYS = 180;
/** Fewer than this is not a clear-out worth interrupting for. */
export const ASK_AT_LEAST = 3;
/** Each "Not now" in a row waits longer before asking again. */
export const ASK_AGAIN_DAYS = [14, 30, 90];

export type UseState = "unopened" | "active" | "quiet";

export interface BookUse {
  state: UseState;
  /** Last time it was read or taken to Chat; null when unknown. */
  lastUsedAt: number | null;
  /** Whole days without use. For an unopened book, days since it was added. */
  idleDays: number;
  /** Opened before counting began, on a date nobody recorded: idleDays is
   *  only "at least". */
  undated: boolean;
}

export function bookUse(a: BookActivity, opts: { addedAt: number; since: number; lastPage?: number; now?: number }): BookUse {
  const now = opts.now ?? Date.now();
  const days = (from: number) => Math.max(0, Math.floor((now - from) / DAY));
  const opened = a.opens > 0 || a.openedBefore || a.lastOpenedAt !== null || (opts.lastPage ?? 0) > 1;
  const lastUsedAt = Math.max(a.lastOpenedAt ?? 0, a.lastChatAt ?? 0) || null;
  if (!opened) {
    // Never opened, but its text may have been used through Chat.
    return { state: "unopened", lastUsedAt, idleDays: days(lastUsedAt ?? opts.addedAt), undated: false };
  }
  const idleDays = days(lastUsedAt ?? Math.max(opts.since, opts.addedAt));
  return { state: idleDays >= QUIET_DAYS ? "quiet" : "active", lastUsedAt, idleDays, undated: lastUsedAt === null };
}

/** "today", "3 days", "5 weeks", "4 months", "2 years". */
export function spanOfDays(days: number): string {
  const n = (v: number, unit: string) => `${v} ${unit}${v === 1 ? "" : "s"}`;
  if (days < 14) return n(days, "day");
  if (days < 60) return n(Math.floor(days / 7), "week");
  if (days < 730) return n(Math.floor(days / 30.44), "month");
  return n(Math.floor(days / 365.25), "year");
}

/** The same, for a card with no room: "3d", "5w", "4mo", "2y". */
function shortSpan(days: number): string {
  return spanOfDays(days).replace(/ days?/, "d").replace(/ weeks?/, "w").replace(/ months?/, "mo").replace(/ years?/, "y");
}

export function timeSpent(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return ms > 0 ? "<1m" : "0m";
  if (m < 60) return `${m}m`;
  return m % 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${Math.floor(m / 60)}h`;
}

/** The line on the card. */
export function idleLabel(u: BookUse): string {
  if (u.state === "unopened") return "Not opened";
  if (u.undated) return "Opened before";
  return u.idleDays === 0 ? "Today" : `${shortSpan(u.idleDays)} ago`;
}

/** Why the library is asking about this book. */
export function tidyReason(u: BookUse): string {
  if (u.state === "unopened") {
    return u.lastUsedAt ? `Never opened, last in Chat ${spanOfDays(u.idleDays)} ago` : `Added ${spanOfDays(u.idleDays)} ago, no record of you opening it`;
  }
  return u.undated ? `Not opened in at least ${spanOfDays(u.idleDays)}` : `Not used in ${spanOfDays(u.idleDays)}`;
}

export function worthAsking(u: BookUse): boolean {
  return u.state === "unopened" ? u.idleDays >= ASK_UNOPENED_DAYS : u.idleDays >= ASK_QUIET_DAYS;
}

// ── When to ask ──────────────────────────────────────────────────────────

export interface AskState { off?: boolean; next?: number; passes?: number }

const askKey = (userId: string | null) => `cc_library_tidy_${userId ?? "anon"}`;

export function loadAsk(userId: string | null): AskState {
  try { return (JSON.parse(localStorage.getItem(askKey(userId)) || "null") as AskState | null) ?? {}; } catch { return {}; }
}
export function saveAsk(userId: string | null, s: AskState) {
  try { localStorage.setItem(askKey(userId), JSON.stringify(s)); } catch { /* asks again next visit */ }
}
export function shouldAsk(s: AskState, count: number, now = Date.now()): boolean {
  return !s.off && count >= ASK_AT_LEAST && now >= (s.next ?? 0);
}
export function notNow(s: AskState, now = Date.now()): AskState {
  const passes = s.passes ?? 0;
  return { ...s, passes: passes + 1, next: now + ASK_AGAIN_DAYS[Math.min(passes, ASK_AGAIN_DAYS.length - 1)] * DAY };
}
/** They went through the list: a fresh start, and a month's peace. */
export function lookedThrough(s: AskState, now = Date.now()): AskState {
  return { ...s, passes: 0, next: now + 30 * DAY };
}
