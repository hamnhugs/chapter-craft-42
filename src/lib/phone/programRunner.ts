// Runs one phone program at a time, step by step, with no model.
//
// Only what is written in the program is done, through the same fixed list the
// `phone` tool uses. A step that does not work is noted and the rest goes on: a
// missing app should not leave the volume at zero. Waiting is by the clock, so
// a phone that slept catches up instead of starting the wait again.

import { holdAppAudio } from "@/lib/appAudio";
import { isNativeShell, onNative, sendNative } from "@/lib/nativeShell";
import { askPhone } from "@/lib/phone/phoneLink";
import { countActs, programStore, sayStep } from "@/lib/phone/programs";
import type { PhoneProgram, ProgramRun, ProgramStep, ProgramWhen } from "@/lib/phone/programTypes";
import type { WalkVoice } from "@/lib/phone/walk";
import { wormGesture } from "@/lib/wormGesture";

const HOLD = "phone-program";
/** The light is never switched faster than this, whatever the program says: a
 *  fast strobe can harm people with photosensitive epilepsy. */
const LIGHT_MS = 500;
const QUIET_MS = 600;
/** Something that never goes quiet must not hang a program. */
const QUIET_MAX_MS = 20_000;
const SPEAK_MAX_MS = 90_000;

let state: ProgramRun | null = null;
let voice: WalkVoice | null = null;
let gen = 0;
let lightAt = 0;
/** This run switched the light on and has not switched it off. */
let lit = false;
let wake: (() => void) | null = null;
const subs = new Set<() => void>();
const set = (next: ProgramRun | null) => { state = next; for (const cb of Array.from(subs)) cb(); };
const patch = (p: Partial<ProgramRun>) => { if (state) set({ ...state, ...p }); };
/** Once each: a step in a repeat fails the same way every time round. */
const note = (p: string) => { if (state && !state.problems.includes(p)) patch({ problems: [...state.problems, p].slice(-20) }); };
const active = () => !!state && !["done", "stopped", "failed"].includes(state.phase);

class Stopped extends Error {}

async function until(ms: number, mine: number): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    // Looked at again on every tick from the app (below), or after a nap.
    await new Promise<void>((r) => { const t = setTimeout(r, Math.min(end - Date.now(), 15_000)); wake = () => { clearTimeout(t); r(); }; });
    if (mine !== gen) throw new Stopped();
  }
}

/** Out of sight the page may be frozen (docs/phone-programs/CONTRACT.md), and a
 *  frozen page cannot fetch the chosen voice. The phone's own voice needs
 *  nothing but messages from the app, which still arrive. */
const outOfSight = () => isNativeShell && document.hidden;
const phoneVoice: WalkVoice = {
  speak: (text, done) => {
    const u = new SpeechSynthesisUtterance(text);
    u.onend = done;
    u.onerror = done;
    window.speechSynthesis.speak(u);
  },
  stop: () => window.speechSynthesis.cancel(),
  quiet: () => !window.speechSynthesis.speaking,
};

async function speak(text: string, mine: number): Promise<void> {
  const v = outOfSight() ? phoneVoice : voice;
  if (!v) { note(`Could not say “${text}” aloud`); return; }
  const giveUp = Date.now() + QUIET_MAX_MS;
  let since = 0;
  while (Date.now() < giveUp) {
    if (!v.quiet()) since = 0; else since ||= Date.now();
    if (since && Date.now() - since >= QUIET_MS) break;
    await until(150, mine);
  }
  holdAppAudio(HOLD, true); // or the hands-free mic hears it
  try {
    let over = false;
    const spoken = new Promise<void>((r) => v.speak(text, () => { over = true; r(); wake?.(); }));
    const end = Date.now() + SPEAK_MAX_MS;
    while (!over && Date.now() < end) await Promise.race([spoken, until(1000, mine)]);
    if (mine !== gen) throw new Stopped();
  } finally { if (mine === gen) holdAppAudio(HOLD, false); }
}

async function holds(w: ProgramWhen): Promise<boolean> {
  const now = new Date();
  const clock = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  if ("before" in w) return clock < w.before;
  if ("after" in w) return clock >= w.after;
  if ("days" in w) return w.days.includes(now.getDay() + 1);
  const s = await askPhone("status");
  if (!s.ok) throw new Error(s.error || "The phone did not say.");
  if ("charging" in w) return s.charging === w.charging;
  if ("playing" in w) return (s.playing === true) === w.playing;
  const level = Number(s.battery);
  return "battery_below" in w ? level < w.battery_below : level > w.battery_above;
}

async function go(steps: ProgramStep[], mine: number): Promise<void> {
  for (const s of steps) {
    if (mine !== gen) throw new Stopped();
    if (s.act === "repeat") { for (let i = 0; i < s.times; i++) await go(s.steps, mine); continue; }
    if (s.act === "if") {
      let yes = false;
      try { yes = await holds(s.when); } catch (e) { note(`${sayStep(s).replace(/:$/, "")}: ${(e as Error).message}`); }
      if (mine !== gen) throw new Stopped();
      const way = yes ? s.then : s.else;
      const skipped = Math.max(countActs(s.then), countActs(s.else)) - countActs(way);
      if (skipped) patch({ total: state!.total - skipped });
      await go(way, mine);
      continue;
    }
    if (s.act === "say") { patch({ phase: "speaking", line: s.text, endsAt: undefined }); await speak(s.text, mine); }
    else if (s.act === "wait") { patch({ phase: "waiting", line: sayStep(s), endsAt: Date.now() + s.seconds * 1000 }); await until(s.seconds * 1000, mine); }
    else {
      patch({ phase: "running", line: sayStep(s), endsAt: undefined });
      if (s.act === "flashlight") { await until(lightAt + LIGHT_MS - Date.now(), mine); lightAt = Date.now(); }
      // Before asking: Stop may come while the phone is still answering.
      if (s.act === "flashlight") lit = s.fields.on === true;
      const a = await askPhone(s.act, s.fields);
      if (mine !== gen) throw new Stopped();
      const problem = !a.ok ? a.error || "that did not work" : a.shown === "tap" ? "tap the notification to open it" : a.shown === "waiting" ? "it opens when you unlock the phone" : "";
      if (problem) note(`${sayStep(s)}: ${problem}`);
    }
    patch({ done: Math.min(state!.total, state!.done + 1), endsAt: undefined });
  }
}

function end(phase: ProgramRun["phase"], line: string) {
  holdAppAudio(HOLD, false);
  patch({ phase, line, endsAt: undefined });
  sendNative({ type: "program-state", running: false, name: state?.program.name ?? "" });
}

export const programRunner = {
  get: (): ProgramRun | null => state,
  subscribe: (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; },
  setVoice: (v: WalkVoice | null) => { voice = v; },
  active,
  /** Starts it, ending any other. Returns the run's id. */
  run(program: PhoneProgram): string {
    this.stop();
    const mine = ++gen;
    lit = false;
    const runId = crypto.randomUUID();
    set({ runId, program, phase: "running", line: "Starting", done: 0, total: countActs(program.steps), problems: [] });
    programStore.ran(program.id);
    // Keeps this page going behind another app and with the screen off.
    sendNative({ type: "program-state", running: true, name: program.name });
    void go(program.steps, mine).then(
      () => { if (mine === gen) { end("done", state!.problems.length ? "Done, with something to look at" : "Done"); wormGesture(state!.problems.length ? "oops" : "cheer"); } },
      (e) => { if (mine === gen && !(e instanceof Stopped)) { console.error("[program]", e); end("failed", "It stopped unexpectedly"); } },
    );
    return runId;
  },
  stop(): void {
    if (!active()) return;
    gen += 1;
    wake?.();
    if (state?.phase === "speaking") { voice?.stop(); if (outOfSight()) phoneVoice.stop(); } // not somebody else's reply
    // Stopped halfway through a blink, the light must not be left burning.
    if (lit) void askPhone("flashlight", { on: false });
    end("stopped", "Stopped");
  },
  /** Tests. */
  reset(): void { gen += 1; wake?.(); holdAppAudio(HOLD, false); lightAt = 0; set(null); },
};

// The page is going: nothing would be left to put the light out.
if (typeof window !== "undefined") window.addEventListener("pagehide", () => programRunner.stop());
// The app's clock: with the screen off the page's own timers come late.
onNative("program-tick", () => wake?.());
onNative("program-stop", () => programRunner.stop());
