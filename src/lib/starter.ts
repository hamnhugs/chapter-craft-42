// The free first questions: how many are left. The count is kept by the server
// (starter_status); this only remembers its last answer.
import { useSyncExternalStore } from "react";
import { checkCredits, creditsAnswer } from "@/lib/credits";
import { supabase } from "@/integrations/supabase/client";

/** Tokens one request may hold: what supabase/functions/starter-chat accepts. */
export const STARTER_CONTEXT = 60_000;

export interface StarterState {
  /** Can one be asked now? False too when the month's money has run out. */
  open: boolean;
  left: number;
  each: number;
}

let state: StarterState | null = null;
let forUser: string | null = null;
let asking: Promise<StarterState | null> | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
const subs = new Set<() => void>();
const set = (next: StarterState | null) => { state = next; subs.forEach((f) => f()); };

export function readStatus(rows: unknown): StarterState | null {
  const r = (Array.isArray(rows) ? rows[0] : rows) as Record<string, unknown> | undefined;
  if (!r || typeof r.questions_left !== "number" || typeof r.questions_each !== "number") return null;
  return { open: r.is_open === true && r.questions_left > 0, left: r.questions_left, each: r.questions_each };
}

/** Ask the server. Null when it can't say: not switched on yet, or offline. */
export function checkStarter(userId: string): Promise<StarterState | null> {
  if (forUser !== userId) { forUser = userId; asking = null; set(null); }
  return (asking ??= (async () => {
    void checkCredits(userId);
    try {
      void supabase.rpc("free_mode_ongoing" as never).then(({ data }) => { ongoing = data === true; }, () => { /* older database */ });
      const { data, error } = await supabase.rpc("starter_status" as never);
      const next = error ? null : readStatus(data);
      if (forUser === userId && (next || !error)) set(next);
      return next;
    } catch { return null; } finally { asking = null; }
  })());
}

/** After an answer: look again once the bill has been settled. */
export function noteStarterUsed(): void {
  clearTimeout(timer);
  timer = setTimeout(() => { if (forUser) void checkStarter(forUser); }, 1200);
}

let ongoing = false;
/** Free mode is the everyday kind (sponsor-paid, a daily allowance), not the
 *  first few questions: running out means "tomorrow", not "add a key". */
export const freeModeOngoing = () => ongoing;

/** Not known yet counts as yes: the server has the last word either way. */
export const starterUsable = () => state === null || state.open || creditsAnswer();
export const useStarter = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => state, () => state);
