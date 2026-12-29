// The line to the phone: one question, one answer, matched by id.
//
// The app (android/…/PhoneActions.kt) holds the fixed list of things that can
// be done and says which it knows in its "info" message; an app older than
// that says nothing and Chat is never offered the tool. In a browser there is
// no phone at all.

import { useSyncExternalStore } from "react";
import { isNativeShell, onNative, sendNative } from "@/lib/nativeShell";

export type PhoneAnswer = { ok: boolean; code?: string; error?: string; [key: string]: unknown };
type Transport = (fields: Record<string, unknown>) => Promise<PhoneAnswer>;

/** Contacts permission is asked for inside a call, so leave time for a person. */
const TIMEOUT_MS = 8_000;
const PEOPLE_TIMEOUT_MS = 45_000;
/** Looking for a button takes the app up to 8 seconds, and settling a little more. */
const SCREEN_TIMEOUT_MS = 15_000;

let actions: readonly string[] = [];
/** The app keeps this page running behind other apps for a program (4.4+). */
let programs = false;
let standIn: Transport | null = null;
const subs = new Set<() => void>();
const waiting = new Map<string, (a: PhoneAnswer) => void>();
let seq = 0;

function setActions(list: readonly string[]): void {
  actions = list;
  for (const cb of Array.from(subs)) cb();
}

if (isNativeShell) {
  onNative("info", (msg) => { programs = msg.programs === true; setActions(Array.isArray(msg.phone) ? msg.phone.map(String) : []); });
  onNative("phone-result", (msg) => {
    const { type: _type, id, ...answer } = msg;
    const done = waiting.get(String(id));
    waiting.delete(String(id));
    done?.(answer as PhoneAnswer);
  });
}

export const phoneCan = (action: string): boolean => actions.includes(action);
export const phoneLinked = (): boolean => actions.length > 0;
const subscribe = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };
export const usePhoneLinked = (): boolean => useSyncExternalStore(subscribe, phoneLinked, () => false);
export const programsLinked = (): boolean => phoneLinked() && programs;
export const useProgramsLinked = (): boolean => useSyncExternalStore(subscribe, programsLinked, () => false);

export function askPhone(action: string, fields: Record<string, unknown> = {}): Promise<PhoneAnswer> {
  if (!phoneCan(action)) return Promise.resolve({ ok: false, code: "old_app", error: "The installed Bookworm app cannot do that yet. Updating it adds this." });
  if (standIn) return standIn({ ...fields, action });
  const id = `p${Date.now()}-${++seq}`;
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      waiting.delete(id);
      resolve({ ok: false, code: "no_answer", error: "The phone did not answer, so it is not known whether that happened." });
    }, action === "call" || action === "text" ? PEOPLE_TIMEOUT_MS : action === "screen" ? SCREEN_TIMEOUT_MS : TIMEOUT_MS);
    waiting.set(id, (a) => { clearTimeout(timer); resolve(a); });
    sendNative({ ...fields, type: "phone", id, action });
  });
}

/** Tests and the lab page put a pretend phone here. */
export function setPhoneStandIn(list: readonly string[], t: Transport | null): void {
  standIn = t;
  programs = !!t;
  setActions(list);
}
