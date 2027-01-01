// The hands-free settings kept on this device: one copy, live everywhere.
//
// Settings, the hands-free row, Chat's tools sheet and Chat itself (the
// change_modes tool) all change these, and a running session has to feel it at
// once. Each used to keep its own copy, read when its screen opened.

import { useSyncExternalStore } from "react";
import type { Patience } from "@/lib/turnEnd";

export interface VoicePrefs {
  /** How long a pause lasts before the message is sent. */
  patience: Patience;
  /** Talking over a reply stops it. */
  bargeIn: boolean;
  /** Dim the screen when a phone is left alone in hands-free. */
  pocket: boolean;
  /** The app's sounds (lib/sounds.ts). Named after the first one, so that
   *  whoever had switched that off keeps the quiet. */
  sendSound: boolean;
  /** Hands-free: a second, fast model talks while the answer is worked out. */
  company: boolean;
  /** Which one. "" = the background model. */
  companyModel: string;
}

const KEYS: Record<keyof VoicePrefs, string> = {
  patience: "hands_free_patience",
  bargeIn: "hands_free_barge_in",
  pocket: "hands_free_pocket_screen",
  sendSound: "send_sound",
  company: "hands_free_company",
  companyModel: "hands_free_company_model",
};

const stored = (k: keyof VoicePrefs): string | null => {
  try { return localStorage.getItem(KEYS[k]); } catch { return null; }
};

function read(): VoicePrefs {
  const p = stored("patience");
  return {
    patience: p === "quick" || p === "patient" ? p : "normal",
    bargeIn: stored("bargeIn") === "true",
    pocket: stored("pocket") !== "false",
    sendSound: stored("sendSound") !== "false",
    company: stored("company") !== "false",
    companyModel: stored("companyModel") ?? "",
  };
}

let prefs = read();
const listeners = new Set<(now: VoicePrefs, before: VoicePrefs) => void>();

function publish(next: VoicePrefs): void {
  const before = prefs;
  if ((Object.keys(KEYS) as Array<keyof VoicePrefs>).every((k) => before[k] === next[k])) return;
  prefs = next;
  for (const l of Array.from(listeners)) l(next, before);
}

export const voicePrefs = {
  get: (): VoicePrefs => prefs,
  set<K extends keyof VoicePrefs>(key: K, value: VoicePrefs[K]): void {
    // Memory first: with storage full or blocked the choice still counts now.
    publish({ ...prefs, [key]: value });
    try { localStorage.setItem(KEYS[key], String(value)); } catch { /* this session only */ }
  },
  subscribe(l: (now: VoicePrefs, before: VoicePrefs) => void): () => void {
    listeners.add(l);
    return () => { listeners.delete(l); };
  },
};

// Settings open in another tab of the browser.
if (typeof window !== "undefined") window.addEventListener("storage", () => publish(read()));

export const useVoicePrefs = (): VoicePrefs => useSyncExternalStore(voicePrefs.subscribe, voicePrefs.get);

export const PATIENCE_LABEL: Record<Patience, string> = { quick: "Quick", normal: "Normal", patient: "Patient" };
export const nextPatience = (p: Patience): Patience => (p === "quick" ? "normal" : p === "normal" ? "patient" : "quick");
