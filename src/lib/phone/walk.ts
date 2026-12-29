// "Walk me through this page."
//
// A recipe, a stretch, a breathing exercise, a ritual: a page that is meant to
// be DONE. Chat reads the page once and hands over its steps; from then on this
// runs by itself, on the phone, with no model: it reads a step aloud, counts
// its time, and moves on, while the person's hands are busy and the screen is
// off. "Next", "again", "pause", "how long" are obeyed here too.
//
// Steps are only ever SPOKEN and COUNTED. That is why text taken from a book
// may drive this when it may not drive anything else on the phone.

import { holdAppAudio } from "@/lib/appAudio";

export interface WalkStep { say: string; seconds?: number }
export interface WalkPlan { title: string; steps: WalkStep[]; book?: { id: string; title: string }; page?: number; /** Steps (from 1) whose time is not on the page. */ check?: number[] }
export type WalkPhase = "ready" | "speaking" | "counting" | "waiting" | "paused" | "done";
export interface WalkState { id: string; plan: WalkPlan; index: number; phase: WalkPhase; /** When the count ends (ms). */ endsAt?: number; /** Left when paused (ms). */ left?: number }

/** What VoiceProvider lends: a voice, and whether the room is quiet. */
export interface WalkVoice { speak: (text: string, done: () => void) => void; stop: () => void; quiet: () => boolean }

/** Long steps get a word now and then: company, and hands-free closes itself
 *  after five silent minutes. */
const CHECK_IN_MS = 4 * 60_000;
const QUIET_POLL_MS = 250;
const QUIET_FOR_MS = 900;
const HOLD = "walk";
export const MAX_STEPS = 30;

let state: WalkState | null = null;
let voice: WalkVoice | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;
/** Bumped whenever what was going on is over, so a late "done speaking" is ignored. */
let gen = 0;
const subs = new Set<() => void>();

const set = (next: WalkState | null) => { state = next; for (const cb of Array.from(subs)) cb(); };
const clear = () => { gen += 1; if (timer) clearTimeout(timer); timer = null; holdAppAudio(HOLD, false); };

/** 90 → "1 minute 30 seconds". */
export function sayLength(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  const part = (n: number, w: string) => (n ? `${n} ${w}${n === 1 ? "" : "s"}` : "");
  return [part(h, "hour"), part(m, "minute"), h ? "" : part(r, "second")].filter(Boolean).join(" ") || "0 seconds";
}

/** Speak once nothing else is talking (Chat's own reply usually is). */
function say(text: string, then: () => void): void {
  const mine = gen;
  let quietSince = 0;
  const attempt = () => {
    if (mine !== gen) return;
    if (!voice) { then(); return; }
    if (!voice.quiet()) quietSince = 0;
    else if (!quietSince) quietSince = Date.now();
    if (!quietSince || Date.now() - quietSince < QUIET_FOR_MS) { timer = setTimeout(attempt, QUIET_POLL_MS); return; }
    // Closes the hands-free mic first, or it would hear the step as an answer.
    holdAppAudio(HOLD, true);
    voice.speak(text, () => {
      if (mine !== gen) return;
      holdAppAudio(HOLD, false);
      then();
    });
  };
  attempt();
}

function speakStep(prefix = ""): void {
  if (!state) return;
  const step = state.plan.steps[state.index];
  set({ ...state, phase: "speaking", endsAt: undefined, left: undefined });
  const last = state.index === state.plan.steps.length - 1;
  const tail = step.seconds ? " Starting now." : last ? "" : " Say next when you're ready.";
  say(`${prefix}${step.say.replace(/([^.!?…])$/, "$1.")}${tail}`, () => {
    if (step.seconds) count(step.seconds * 1000);
    else if (last) finish("That was the last step.");
    else if (state) set({ ...state, phase: "waiting" });
  });
}

function count(ms: number): void {
  if (!state) return;
  const endsAt = Date.now() + ms;
  set({ ...state, phase: "counting", endsAt, left: undefined });
  arm();
}

function arm(): void {
  if (!state?.endsAt) return;
  const left = state.endsAt - Date.now();
  const mine = gen;
  // No check-in inside the last minute and a half: the end is news enough.
  const next = left > CHECK_IN_MS + 90_000 ? CHECK_IN_MS : left;
  timer = setTimeout(() => {
    if (mine !== gen || !state?.endsAt) return;
    const now = state.endsAt - Date.now();
    if (now > 500) {
      say(`${sayLength(Math.round(now / 60_000) * 60)} left.`, () => arm());
      return;
    }
    // The phone puts the page to sleep in the background (unless hands-free is
    // on), so the end can be noticed late. Then say how late: something is on the stove.
    const late = -now > 20_000 ? `Time was up ${sayLength(-now >= 60_000 ? Math.round(-now / 60_000) * 60 : -now / 1000)} ago.` : "Time.";
    if (state.index === state.plan.steps.length - 1) finish(`${late} That was the last step.`);
    else { set({ ...state, index: state.index + 1 }); speakStep(`${late} Next: `); }
  }, Math.max(0, next));
}

function finish(text: string): void {
  if (!state) return;
  set({ ...state, phase: "done", endsAt: undefined, left: undefined });
  say(text, () => {});
}

const running = () => !!state && state.phase !== "ready" && state.phase !== "done";

export type WalkCommand = "next" | "back" | "again" | "pause" | "resume" | "stop" | "left";

export const walk = {
  get: (): WalkState | null => state,
  subscribe: (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; },
  setVoice: (v: WalkVoice | null) => { voice = v; },
  running,
  /** `go`: start talking at once; otherwise it waits on its card. */
  load(id: string, plan: WalkPlan, go: boolean): void {
    clear();
    voice?.stop();
    set({ id, plan, index: 0, phase: "ready" });
    if (go) this.start();
  },
  start(): void {
    if (!state) return;
    clear();
    set({ ...state, index: 0 });
    const n = state.plan.steps.length;
    speakStep(n > 1 ? `${n} steps. First: ` : "");
  },
  /** Returns what to say, "" when the step itself is the answer. */
  command(c: WalkCommand): string {
    if (!state || !running()) return "";
    const s = state;
    const go = (index: number, prefix = "") => { clear(); voice?.stop(); set({ ...s, index }); speakStep(prefix); return ""; };
    switch (c) {
      case "next":
        if (s.index >= s.plan.steps.length - 1) { clear(); voice?.stop(); set({ ...s, phase: "done", endsAt: undefined }); return "That was the last step."; }
        return go(s.index + 1);
      case "back": return go(Math.max(0, s.index - 1));
      case "again": return go(s.index);
      case "pause": {
        const left = s.phase === "counting" && s.endsAt ? Math.max(0, s.endsAt - Date.now()) : s.left;
        clear(); voice?.stop();
        set({ ...s, phase: "paused", endsAt: undefined, left });
        return "Paused.";
      }
      case "resume":
        if (s.phase !== "paused") return "";
        clear();
        if (s.left) { count(s.left); return `${sayLength(s.left / 1000)} left.`; }
        return go(s.index);
      case "left": {
        const ms = s.phase === "counting" && s.endsAt ? s.endsAt - Date.now() : s.left;
        const where = `Step ${s.index + 1} of ${s.plan.steps.length}.`;
        return ms ? `${sayLength(ms / 1000)} left. ${where}` : where;
      }
      case "stop":
        clear(); voice?.stop();
        set({ ...s, phase: "done", endsAt: undefined, left: undefined });
        return "Stopped.";
    }
  },
  /** Tests. */
  reset(): void { clear(); set(null); },
};

const COMMANDS: Array<[WalkCommand, RegExp]> = [
  ["next", /^(?:next(?: step| one)?|done|i m done|im done|finished|ready|skip(?: it| this| ahead)?|go on|move on|what s next|whats next)$/],
  ["back", /^(?:back|go back|previous(?: step)?|last step|back (?:a|1|one) step|go back (?:a|1|one) step)$/],
  ["again", /^(?:again|repeat|repeat (?:that|it|the step)|say (?:that|it) again|what was that|what|1 more time|one more time)$/],
  ["pause", /^(?:pause|hold on|wait|hang on|pause (?:it|that|the timer))$/],
  ["resume", /^(?:resume|continue|carry on|keep going|go|start again|unpause)$/],
  ["left", /^(?:how (?:long|much time|much longer|much)(?: is)?(?: left| to go)?|time left|where (?:am i|are we)|what step(?: am i on| is this)?|which step(?: am i on)?)$/],
  ["stop", /^(?:stop|cancel|quit|end|stop (?:it|that|the steps|the walk ?through|walking me through)|i m finished with this|enough)$/],
];

/** A whole utterance that steers the steps, only while they are running. */
export function walkCommand(text: string): WalkCommand | null {
  if (!running()) return null;
  const t = String(text || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ")
    .replace(/\b(?:please|ok|okay|hey|bookworm|now|the timer)\b/g, " ").replace(/\s+/g, " ").trim();
  return COMMANDS.find(([, re]) => re.test(t))?.[0] ?? null;
}
