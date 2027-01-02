// Hands-free in public: whose words are these, and are they for us?
//
// The Android app scores every turn against the voice it was taught
// (VoicePrint.kt) and sends three numbers with the words: how close the voice
// was, how long they spoke, how loud. Everything that is DECIDED from them is
// decided here, where it can be tested and tuned without a new app:
//
//   - only their own voice is answered;
//   - a crowd far off is nothing at all;
//   - somebody close by who talks back and forth with them means the
//     conversation is not with BookWorm, so it pauses until they are back.
//
// The cut-offs come from real recordings run through the same model on a
// computer (docs/hands-free-public/README.md). Under about a second a voice
// can't be told apart with any confidence, so there are three answers, not
// two: me, someone else, and not sure.

import { useSyncExternalStore } from "react";
import { isStopHandsFreeCommand } from "@/lib/handsFreeStop";
import { voicePrefs } from "@/lib/voicePrefs";

export type Who = "me" | "other" | "unsure";

/** What the app sends with a turn. No score: it was never taught a voice. */
export interface VoiceMark {
  score?: number;
  seconds?: number;
  /** dB below full scale. */
  db?: number;
  /** How loud they were when it learned their voice. */
  myDb?: number;
}

/** Longer speech says more about a voice, so it has to match better. */
export function whoIs(score: number | undefined, seconds: number): Who {
  if (typeof score !== "number") return "unsure";
  if (seconds < 1) return score >= 0.35 ? "me" : "unsure";
  if (seconds < 1.5) return score >= 0.32 ? "me" : score < 0.12 ? "other" : "unsure";
  return score >= 0.36 ? "me" : score < 0.22 ? "other" : "unsure";
}

/** This much quieter than they are is across the room, not across the table. */
const NEAR_DB = 12;
/** An unsure voice is taken for theirs, unless another was heard this lately. */
const OTHER_LATELY_MS = 15_000;
/** An answer comes within this, or it was not an answer. */
const ANSWER_MS = 9_000;
/** "That didn't sound like you" stays up this long. */
export const IGNORED_SHOWN_MS = 12_000;

/** "I'm back", "okay BookWorm", "keep going": the whole of what was said. */
const BACK = /^(?:(?:ok|okay|hey|hi|alright|all right|so|right)\s+)*(?:(?:book\s?worm)|(?:(?:book\s?worm)\s+)?(?:i m back|i am back|im back|keep going|carry on|go on|continue|resume|where were we|you can talk(?: now| again)?)(?:\s+(?:now|please|book\s?worm))*)$/;
export function isBackCommand(said: string): boolean {
  const t = said.toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  return !!t && t.length < 60 && BACK.test(t);
}

type Turn = { who: "me" | "near"; at: number };

/**
 * Is that a conversation? Two people, close by, taking turns: each answers the
 * other within seconds, and it has gone there, back and there again. Less than
 * that also fits strangers talking on either side of a question to BookWorm.
 */
export function backAndForth(turns: Turn[]): boolean {
  let swaps = 0;
  for (let i = turns.length - 1; i > 0; i--) {
    const a = turns[i - 1], b = turns[i];
    if (b.at - a.at > ANSWER_MS) break;
    if (a.who !== b.who) swaps++;
    if (swaps >= 3) return true;
  }
  return false;
}

export interface Decision {
  /** Let these words into the message being said. */
  admit: boolean;
  /** …or what to do instead. */
  act?: "pause" | "resume";
  who: Who;
  /** Someone else, close enough that it may have been them after all. */
  near: boolean;
}

/** The rules, with their short memory. One for each hands-free session. */
export function createGate() {
  let turns: Turn[] = [];
  let otherAt = -Infinity;
  /** How loud they are today: the phone may be in a pocket. */
  let mine: number | null = null;
  return {
    hear(text: string, mark: VoiceMark, now: number, o: { paused: boolean; autoPause: boolean }): Decision {
      const seconds = mark.seconds ?? 0;
      let who = whoIs(mark.score, seconds);
      const ref = mine ?? mark.myDb ?? null;
      const near = ref === null || typeof mark.db !== "number" || mark.db >= ref - NEAR_DB;
      // Nobody has to prove who they are to make it stop.
      if (isStopHandsFreeCommand(text)) return { admit: true, who, near };
      if (who === "unsure") who = near && now - otherAt > OTHER_LATELY_MS ? "me" : "unsure";

      if (who === "me") {
        if (typeof mark.db === "number" && whoIs(mark.score, seconds) === "me") mine = mine === null ? mark.db : mine * 0.7 + mark.db * 0.3;
        if (o.paused) return isBackCommand(text) ? { admit: false, act: "resume", who, near } : { admit: false, who, near };
        turns = [...turns, { who: "me" as const, at: now }].slice(-8);
        if (o.autoPause && backAndForth(turns)) { turns = []; return { admit: false, act: "pause", who, near }; }
        return { admit: true, who, near };
      }
      if (!near) return { admit: false, who, near }; // the room
      if (who === "other") {
        otherAt = now;
        if (!o.paused) {
          turns = [...turns, { who: "near" as const, at: now }].slice(-8);
          if (o.autoPause && backAndForth(turns)) { turns = []; return { admit: false, act: "pause", who, near }; }
        }
      }
      // Paused, and not sure: "I'm back" is short, and worth believing.
      if (o.paused && who === "unsure" && isBackCommand(text)) return { admit: false, act: "resume", who, near };
      return { admit: false, who, near };
    },
    /** A reply was heard to its end: what came before it was for BookWorm. */
    answered() { turns = []; },
  };
}

// ── What the rest of the app sees ───────────────────────────────────────────

export interface WhoState {
  /** The installed app can tell voices apart, and hear an earbud tap. */
  can: boolean;
  earbud: boolean;
  /** It has been taught a voice. */
  taught: boolean;
  /** Words left out because they did not sound like them, for a moment. */
  ignored: { text: string; at: number } | null;
}

let state: WhoState = { can: false, earbud: false, taught: false, ignored: null };
const watchers = new Set<() => void>();
const set = (p: Partial<WhoState>) => { state = { ...state, ...p }; for (const w of Array.from(watchers)) w(); };
const acts = new Set<(a: "pause" | "resume") => void>();

let gate = createGate();
let paused = false;
/** A hands-free session is on. Dictation takes every word it hears. */
let live = false;
let learning = false;
let hush = 0;

export const whoSpoke = {
  get: () => state,
  subscribe(w: () => void) { watchers.add(w); return () => { watchers.delete(w); }; },
  /** Hands-free listens here for "pause" and "resume". */
  onAct(cb: (a: "pause" | "resume") => void) { acts.add(cb); return () => { acts.delete(cb); }; },
  /** From the app: what it can do, and whether it knows a voice. */
  told(p: Partial<Pick<WhoState, "can" | "earbud" | "taught">>) { set(p); },
  /** A new session, or a change of who it knows: nothing carries over. */
  fresh(on = live) { live = on; gate = createGate(); paused = false; window.clearTimeout(hush); if (state.ignored) set({ ignored: null }); },
  setPaused(on: boolean) { paused = on; if (state.ignored) set({ ignored: null }); },
  setLearning(on: boolean) { learning = on; },
  answered() { gate.answered(); },

  /** Every stretch of words from the app passes here. False: leave it out. */
  admit(text: string, mark: unknown): boolean {
    if (learning || !live) return true;
    const m = (mark && typeof mark === "object" ? mark : {}) as VoiceMark;
    const knows = typeof m.score === "number" && voicePrefs.get().onlyMe;
    if (!knows) {
      // No voice to go by. A pause that was asked for still holds.
      if (!paused) return true;
      if (isStopHandsFreeCommand(text)) return true;
      if (isBackCommand(text)) for (const a of Array.from(acts)) a("resume");
      return false;
    }
    const d = gate.hear(text, m, Date.now(), { paused, autoPause: voicePrefs.get().autoPause });
    if (d.act) for (const a of Array.from(acts)) a(d.act);
    else if (!d.admit && d.near && !paused) {
      set({ ignored: { text, at: Date.now() } });
      window.clearTimeout(hush);
      hush = window.setTimeout(() => set({ ignored: null }), IGNORED_SHOWN_MS);
    }
    return d.admit;
  },
  /** "It was me": hands back the words, and they are no longer ignored. */
  takeIgnored(): string | null {
    const t = state.ignored?.text ?? null;
    window.clearTimeout(hush);
    set({ ignored: null });
    return t;
  },
};

export const useWhoSpoke = (): WhoState => useSyncExternalStore(whoSpoke.subscribe, whoSpoke.get);

export type PauseWhy = "tap" | "talking";
export const pausedLine = (why: PauseWhy): string =>
  why === "talking" ? "Paused while you two talk. Say “I'm back” to carry on." : "Paused. Tap your earbud to carry on.";
