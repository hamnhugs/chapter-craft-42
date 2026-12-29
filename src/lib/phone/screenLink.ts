// The hands: looking at and touching what is on the phone's screen, in any app.
//
// The app (android/…/ScreenHands.kt) does it through Android's accessibility
// service, which the person switches on in Android's own settings. The messages
// are in docs/screen-control/CONTRACT.md. What may be touched, and when to ask,
// is not decided here: screenGrant.ts.

import { useSyncExternalStore } from "react";
import { onNative } from "@/lib/nativeShell";
import { askPhone, phoneCan, usePhoneLinked, type PhoneAnswer } from "@/lib/phone/phoneLink";

export type SwipeDir = "up" | "down" | "left" | "right";
export type ScreenKey = "back" | "home" | "recents" | "enter" | "notifications";
export const SWIPES: readonly SwipeDir[] = ["up", "down", "left", "right"];
export const SCREEN_KEYS: readonly ScreenKey[] = ["back", "home", "recents", "enter", "notifications"];

/** One thing on the screen. */
export interface ScreenEl { i: number; k: string; t?: string; d?: string; id?: string; s: string[]; b: [number, number, number, number] }
export interface ScreenLook { stamp: string | number; app: string; pkg: string; keyboard: boolean; changed: boolean; els: ScreenEl[]; shot?: string; noShot?: string }
/** How a saved step finds its button again. */
export interface ScreenFind { text?: string; desc?: string; id?: string; cls?: string; /** From 0: see `fitting`. */ nth?: number }
export type ScreenTarget = { stamp: string | number; i: number } | { find: ScreenFind } | { x: number; y: number };
export interface ScreenAnswer { ok: boolean; code: string; error: string; look: ScreenLook | null }

/** Nothing more can be done until the person does something. */
export const SCREEN_OVER: ReadonlySet<string> = new Set(["off", "no_session", "locked", "screen_off", "stopped", "old_app"]);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;
const words = (v: unknown, max = 300): string | undefined => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) || undefined : undefined);

/** The LOOK in an answer, or null. Read field by field: it is made of whatever
 *  other apps put on the screen. */
export function readLook(a: PhoneAnswer): ScreenLook | null {
  const l = (a.look && typeof a.look === "object" ? a.look : a) as Loose;
  if (!Array.isArray(l.els)) return null;
  const els = l.els.slice(0, 160).flatMap((e: Loose): ScreenEl[] => {
    const i = Number(e?.i);
    if (!Number.isInteger(i)) return [];
    const b = (Array.isArray(e.b) ? e.b : []).map(Number);
    return [{
      i, k: words(e.k, 20) ?? "item", t: words(e.t), d: words(e.d), id: words(e.id, 80),
      s: (Array.isArray(e.s) ? e.s : typeof e.s === "string" ? e.s.split(/[\s,]+/) : []).map(String).filter(Boolean),
      b: b.length === 4 && b.every(Number.isFinite) ? (b as ScreenEl["b"]) : [0, 0, 0, 0],
    }];
  });
  return { stamp: l.stamp ?? "", app: words(l.app, 60) ?? "", pkg: words(l.pkg, 120) ?? "", keyboard: l.keyboard === true, changed: l.changed !== false, els, ...(typeof l.shot === "string" && l.shot ? { shot: l.shot } : {}), ...(l.noShot ? { noShot: String(l.noShot) } : {}) };
}

async function op(name: string, fields: Record<string, unknown> = {}): Promise<ScreenAnswer> {
  const a = await askPhone("screen", { ...fields, op: name });
  return { ok: a.ok, code: a.ok ? "" : a.code || "failed", error: a.ok ? "" : a.error || "That did not work.", look: readLook(a) };
}
const at = (t?: ScreenTarget) => (t ? { ...t } : {});

export const screen = {
  begin: (name: string, minutes: number) => op("begin", { name: name.slice(0, 60), minutes: Math.min(240, Math.max(1, Math.round(minutes))) }),
  end: () => op("end"),
  line: (text: string) => { void op("line", { text: text.slice(0, 120) }); },
  look: (shot = false) => op("look", shot ? { shot: true } : {}),
  tap: (t: ScreenTarget, long = false) => op("tap", { ...at(t), ...(long ? { long: true } : {}) }),
  type: (text: string, o: { target?: ScreenTarget; add?: boolean; enter?: boolean } = {}) => op("type", { ...at(o.target), text, ...(o.add ? { add: true } : {}), ...(o.enter ? { enter: true } : {}) }),
  swipe: (dir: SwipeDir, t?: ScreenTarget) => op("swipe", { ...at(t), dir }),
  key: (key: ScreenKey) => op("key", { key }),
  settings: () => op("settings"),
};

const loose = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** What a `find` fits, in the order the app counts them (ScreenHands.kt does
 *  the same; `nth` is a place in this list, from 0). A name may be an element's
 *  words or its hidden label. Exact first; ignoring case and punctuation only
 *  if nothing is. A caption beside a button of the same name is left out. */
export function fitting(find: ScreenFind, l: ScreenLook): ScreenEl[] {
  const by = (same: (a: string, b: string) => boolean) => l.els.filter((e) =>
    [find.text, find.desc].every((w) => !w || [e.t, e.d].some((v) => !!v && same(v, w))) && (!find.id || e.id === find.id));
  let hits = by((a, b) => a === b);
  if (!hits.length) hits = by((a, b) => !!loose(b) && loose(a) === loose(b));
  const real = hits.filter((e) => e.k !== "text" && e.k !== "list");
  return real.length ? real : hits;
}

/** How to find this one again, with no model. Its name is always part of it, so
 *  what the step does can be read off the card. */
export function findFor(e: ScreenEl, l: ScreenLook): ScreenFind | null {
  const t = e.t && e.t.length <= 60 ? e.t : "", d = e.d && e.d.length <= 60 ? e.d : "";
  const ways: ScreenFind[] = [...(t ? [{ text: t }] : []), ...(d ? [{ desc: d }] : [])];
  if (e.id) ways.push(...(ways.length ? ways.map((w) => ({ ...w, id: e.id })) : e.t || e.d ? [] : [{ id: e.id }]));
  let numbered: ScreenFind | null = null;
  for (const w of ways) {
    const all = fitting(w, l);
    const nth = all.findIndex((x) => x.i === e.i);
    if (nth < 0) continue;
    if (all.length === 1) return w;
    numbered ??= { ...w, nth };
  }
  return numbered;
}

// ── Is it switched on? ──────────────────────────────────────────────────────

let on = false;
const subs = new Set<() => void>();
export function setHandsOn(next: boolean): void { if (next === on) return; on = next; for (const cb of Array.from(subs)) cb(); }
onNative("info", (m) => setHandsOn((m.screen as { on?: boolean } | undefined)?.on === true));
onNative("screen-state", (m) => setHandsOn(m.on === true));

/** An app new enough to have hands at all. */
export const screenLinked = (): boolean => phoneCan("screen");
export const useScreenLinked = (): boolean => { usePhoneLinked(); return useSyncExternalStore(subscribe, screenLinked, () => false); };
/** And switched on in Android's settings. */
export const handsOn = (): boolean => screenLinked() && on;
const subscribe = (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; };
export const useHandsOn = (): boolean => { usePhoneLinked(); return useSyncExternalStore(subscribe, handsOn, () => false); };

/** Asks again: the switch may have been turned while this page slept. */
export async function checkHands(): Promise<boolean> {
  if (!screenLinked()) return false;
  const a = await askPhone("screen", { op: "status" });
  if (a.ok && typeof a.on === "boolean") setHandsOn(a.on);
  return handsOn();
}

export const STOPPED_BY: Record<string, string> = {
  button: "You pressed Stop.", keys: "You held the volume button to stop it.", time: "The time ran out.",
  service: "Android switched screen control off.", locked: "The phone was locked.",
};
