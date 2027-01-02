// Background jobs on the house: chapter lines, summaries, shelves and the
// rest answered by free models on the app's own accounts, picked fresh every
// day by the server (supabase/functions/background-ask). Nobody chooses a
// model for them, needs a key for them, or sees any of it.
//
// While the admin has it switched off, or the database is older, every job
// runs the way it always did: on the person's own model and key.

import { useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";

export const HOUSE_PREFIX = "house:";

let on = false;
let forUser: string | null = null;
const subs = new Set<() => void>();
const set = (next: boolean) => { if (next !== on) { on = next; subs.forEach((f) => f()); } };

/** Ask once per sign-in. An older database says no. */
export async function checkBackground(userId: string | null): Promise<boolean> {
  if (forUser === userId) return on;
  forUser = userId;
  if (!userId) { set(false); return false; }
  try {
    const { data, error } = await supabase.rpc("background_on" as never);
    if (forUser === userId) set(!error && (data as unknown) === true);
  } catch { /* offline: as it was */ }
  return on;
}

export const backgroundOn = (): boolean => on;
export const useBackgroundOn = (): boolean => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, backgroundOn, () => false);

/** The model a job should use: the house, by the job's name
 *  (supabase/functions/_shared/background-jobs.ts), or the one given. */
export const modelFor = (job: string, own: string): string => (on ? HOUSE_PREFIX + job : own);

/** The same for the settings object most jobs are handed. */
export const forJob = <T extends { model: string }>(job: string, settings: T): T => (on ? { ...settings, model: HOUSE_PREFIX + job } : settings);

/** What a card says while a job waits for a free model. Not an error. */
export const WAITING_LINE = "Waiting for a free turn. It carries on by itself.";
/** No free model could answer. The server keeps the question and runs it
 *  later; asking the same thing again then finds the answer. */
export class WaitingError extends Error {
  constructor(message = WAITING_LINE) { super(message); this.name = "WaitingError"; }
}
/** Also through an error that another wrapped in its own words. */
export const isWaiting = (e: unknown): boolean => e instanceof WaitingError || ((e as { cause?: unknown })?.cause !== undefined && isWaiting((e as { cause?: unknown }).cause));

/** Tests. */
export function _setBackground(next: boolean): void { forUser = "test"; set(next); }
