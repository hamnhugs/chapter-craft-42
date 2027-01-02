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
  /** In the app, once it knows their voice: nobody else is answered. */
  onlyMe: boolean;
  /** …and it pauses when they are talking with someone beside them. */
  autoPause: boolean;
  /** In the app: a tap on an earbud pauses, the next carries on. */
  earbudTap: boolean;
}

const KEYS: Record<keyof VoicePrefs, string> = {
  patience: "hands_free_patience",
  bargeIn: "hands_free_barge_in",
  pocket: "hands_free_pocket_screen",
  sendSound: "send_sound",
  company: "hands_free_company",
  companyModel: "hands_free_company_model",
  onlyMe: "hands_free_only_me",
  autoPause: "hands_free_auto_pause",
  earbudTap: "hands_free_earbud_tap",
};

/** Always these, whatever was saved: see read(). */
const FIXED = { patience: "quick" as Patience, bargeIn: true };

const stored = (k: keyof VoicePrefs): string | null => {
  try { return localStorage.getItem(KEYS[k]); } catch { return null; }
};

function read(): VoicePrefs {
  return {
    // NOT SETTINGS ANY MORE: natural turn-taking and interrupting are how
    // hands-free works, the way a voice assistant works, not options. Quick
    // pauses are safe because the mic stays open after a send (useHandsFree
    // CARRY_ON_MS) and the wait grows for someone who keeps carrying on.
    // Choices saved before are left in storage and not read.
    patience: FIXED.patience,
    bargeIn: FIXED.bargeIn,
    pocket: stored("pocket") !== "false",
    sendSound: stored("sendSound") !== "false",
    company: stored("company") !== "false",
    companyModel: stored("companyModel") ?? "",
    onlyMe: stored("onlyMe") !== "false",
    autoPause: stored("autoPause") !== "false",
    earbudTap: stored("earbudTap") !== "false",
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
    if (key === "patience" || key === "bargeIn") return; // not choices: see read()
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
