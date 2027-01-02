// Runs one phone program at a time, step by step, with no model.
//
// Only what is written in the program is done, through the same fixed list the
// `phone` tool uses. A step that does not work is noted and the rest goes on: a
// missing app should not leave the volume at zero. Waiting is by the clock, so
// a phone that slept catches up instead of starting the wait again.

import { dressVoice } from "@/lib/freeVoice";
import { holdAppAudio } from "@/lib/appAudio";
import { isNativeShell, onNative, sendNative } from "@/lib/nativeShell";
import { askPhone } from "@/lib/phone/phoneLink";
import { countActs, programStore, SCREEN_ACTS, sayStep, totalSeconds, touches } from "@/lib/phone/programs";
import { kindOf } from "@/lib/phone/screenGrant";
import { screenAgent } from "@/lib/phone/screenAgent";
import { screen, STOPPED_BY, type ScreenAnswer, type ScreenFind, type ScreenKey, type SwipeDir } from "@/lib/phone/screenLink";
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
/** A step on the screen that does not fit any more ends the program: the taps
 *  after it would land on something else. */
class Lost extends Error {
  /** Where a top-level screen step broke: the AI can take it from there. */
  constructor(message: string, readonly at: number | null = null) { super(message); }
}
/** The last thing done may have opened another app, which takes a moment. */
let leaving = false;
/** The top-level step being done now, or null inside a repeat or an if. */
let topAt: number | null = null;
/** This run has the screen (begin was asked for). */
let holding = false;
/** An opened app gets this long to take Bookworm's place on the screen. */
const ARRIVE_MS = 10_000;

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
    const u = dressVoice(new SpeechSynthesisUtterance(text));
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

async function touch(s: Extract<ProgramStep, { fields: unknown }>, mine: number): Promise<ScreenAnswer> {
  const f = s.fields;
  const find = f.find as ScreenFind | undefined;
  switch (s.act) {
    case "tap": case "long_press":
      return find ? screen.tap({ find }, s.act === "long_press") : spotTap(Number(f.x), Number(f.y), s.act === "long_press");
    case "type": {
      const a = await screen.type(String(f.text), find ? { target: { find } } : {});
      // The field may have no such name today; the one with the cursor will do.
      return !a.ok && a.code === "not_found" ? screen.type(String(f.text)) : a;
    }
    case "swipe": return screen.swipe(f.dir as SwipeDir);
    case "press": return screen.key(f.key as ScreenKey);
    default: { // wait_for
      const want = [find?.text, find?.desc, find?.id].filter(Boolean).map((w) => String(w).toLowerCase());
      const end = Date.now() + 60_000;
      for (;;) {
        const a = await screen.look();
        if (!a.ok && a.code !== "own") return a;
        if (a.look?.els.some((e) => [e.t, e.d, e.id].some((v) => v && want.some((w) => v.toLowerCase().includes(w))))) return a;
        if (Date.now() > end) return { ok: false, code: "not_found", error: "it did not come in a minute", look: a.look };
        await until(1_000, mine);
      }
    }
  }
}
/** After a step that opens something, Bookworm is still in front for a moment,
 *  and a tap sent then is refused ("own") at once. Only looked at, never
 *  pressed: a press sent twice could do a thing twice. */
async function arrive(mine: number): Promise<void> {
  const end = Date.now() + ARRIVE_MS;
  for (;;) {
    const a = await screen.look();
    if (mine !== gen) throw new Stopped();
    if (a.ok || a.code !== "own" || Date.now() > end) return; // the step itself says what is wrong
    await until(250, mine);
  }
}

/** A place on the screen never decides a press that matters: what is there now
 *  has to be harmless. */
async function spotTap(x: number, y: number, long: boolean): Promise<ScreenAnswer> {
  const l = await screen.look();
  if (!l.ok || !l.look) return l;
  const there = l.look.els.filter((e) => e.b[2] * e.b[3] > 0 && x >= e.b[0] && x <= e.b[0] + e.b[2] && y >= e.b[1] && y <= e.b[1] + e.b[3]).sort((a, b) => a.b[2] * a.b[3] - b.b[2] * b.b[3])[0];
  const kind = there ? kindOf(there, l.look) : null;
  if (kind && kind !== "unknown") return { ok: false, code: "private", error: `“${there.t ?? there.d ?? "a button"}” is there now, and a program does not press that by its place`, look: l.look };
  return screen.tap({ x, y }, long);
}

async function go(steps: ProgramStep[], mine: number, top = false): Promise<void> {
  for (const [i, s] of steps.entries()) {
    if (mine !== gen) throw new Stopped();
    if (top) topAt = i; else if (s.act === "repeat" || s.act === "if") topAt = null;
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
      if (SCREEN_ACTS.includes(s.act)) {
        if (leaving) { leaving = false; await arrive(mine); }
        const a = await touch(s, mine);
        if (mine !== gen) throw new Stopped();
        if (!a.ok) throw new Lost(`${sayStep(s)}: ${a.code === "not_found" ? "it is not on the screen" : a.code === "ambiguous" ? "there is more than one of those" : a.error}`, a.code === "not_found" || a.code === "ambiguous" || a.code === "stale" ? topAt : null);
        patch({ done: Math.min(state!.total, state!.done + 1) });
        continue;
      }
      const a = await askPhone(s.act, s.fields);
      leaving = true;
      if (mine !== gen) throw new Stopped();
      const problem = !a.ok ? a.error || "that did not work" : a.shown === "tap" ? "tap the notification to open it" : a.shown === "waiting" ? "it opens when you unlock the phone" : "";
      if (problem) note(`${sayStep(s)}: ${problem}`);
    }
    patch({ done: Math.min(state!.total, state!.done + 1), endsAt: undefined });
  }
}

/** Off for a phone where the hand-over misbehaves: localStorage
 *  "bw_program_repair" = "0". */
const repairOn = () => { try { return localStorage.getItem("bw_program_repair") !== "0"; } catch { return true; } };

/** Hand a broken routine to the screen agent, in ask mode: anything that
 *  posts, sends, buys or deletes is still asked about. Its permission is the
 *  routine's own name and steps, which the person kept. */
function handOver(program: PhoneProgram, at: number, why: string): void {
  const rest = program.steps.slice(at).map((st) => sayStep(st).replace(/:$/, "")).join("; ");
  const id = `repair-${program.id}-${Date.now()}`;
  patch({ fixing: id }); // the routine's card follows it from here
  screenAgent.start({
    id,
    said: program.name,
    mode: "ask",
    note: `This is the user's saved routine "${program.name}". It stopped because the app looks different now (${why}). ` +
      `What was left to do: ${rest}. Do that from the screen as it is now, then say done.`,
    repairs: { programId: program.id, keep: at },
  });
}

function end(phase: ProgramRun["phase"], line: string) {
  holdAppAudio(HOLD, false);
  patch({ phase, line, endsAt: undefined });
  if (holding) { holding = false; void screen.end(); }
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
    const hands = touches(program.steps);
    const start = async () => {
      if (hands) {
        screenAgent.stop(); // one pair of hands
        holding = true;
        const b = await screen.begin(program.name, totalSeconds(program.steps) / 60 + 20);
        if (mine !== gen) throw new Stopped();
        if (!b.ok) throw new Lost(b.code === "off" ? "Screen control is off. Turn it on in Settings, under Voice." : b.error);
      }
      topAt = null;
      leaving = false;
      await go(program.steps, mine, true);
    };
    void start().then(
      () => { if (mine === gen) { end("done", state!.problems.length ? "Done, with something to look at" : "Done"); wormGesture(state!.problems.length ? "oops" : "cheer"); } },
      (e) => {
        if (mine === gen && e instanceof Lost) {
          note(e.message);
          // The app looks different now: the AI takes it from the step that
          // no longer fits, and what it does then is kept as the new routine.
          if (e.at !== null && repairOn()) {
            end("failed", "That step has changed in the app, so I'm working it out");
            handOver(program, e.at, e.message);
          } else { end("failed", "It stopped there"); wormGesture("oops"); }
        } else if (mine === gen && !(e instanceof Stopped)) { console.error("[program]", e); end("failed", "It stopped unexpectedly"); }
      },
    );
    return runId;
  },
  stop(why = ""): void {
    if (!active()) return;
    if (why) note(why);
    gen += 1;
    wake?.();
    if (state?.phase === "speaking") { voice?.stop(); if (outOfSight()) phoneVoice.stop(); } // not somebody else's reply
    // Stopped halfway through a blink, the light must not be left burning.
    if (lit) void askPhone("flashlight", { on: false });
    end("stopped", "Stopped");
  },
  /** Tests. */
  reset(): void { gen += 1; wake?.(); holdAppAudio(HOLD, false); lightAt = 0; holding = false; set(null); },
};

// The page is going: nothing would be left to put the light out.
if (typeof window !== "undefined") window.addEventListener("pagehide", () => programRunner.stop());
// The app's clock: with the screen off the page's own timers come late.
onNative("program-tick", () => wake?.());
onNative("program-stop", () => programRunner.stop());
onNative("screen-stop", (m) => { if (holding) programRunner.stop(STOPPED_BY[String(m.by)] ?? ""); });
