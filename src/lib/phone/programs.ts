// Phone programs: reading one the model wrote, saying it in plain words, and
// keeping it on this phone. What one may contain: programTypes.ts.

import { askPhone, phoneCan } from "@/lib/phone/phoneLink";
import { sayLength } from "@/lib/phone/walk";
import { plainWords } from "@/lib/phone/phoneWords";
import { phoneFields, sayClock, sayDays } from "@/lib/phoneTool";
import { kindOf, sayKind, type PressKind } from "@/lib/phone/screenGrant";
import { SCREEN_KEYS, SWIPES, type ScreenFind } from "@/lib/phone/screenLink";
import type { PhoneAct, PhoneProgram, ProgramLine, ProgramStep, ProgramWhen } from "@/lib/phone/programTypes";

export const PROGRAM_ACTS: readonly PhoneAct[] = ["open_app", "directions", "timer", "alarm", "play", "media", "volume", "flashlight", "show_alarms", "youtube", "screenshot"];
export const SCREEN_ACTS: readonly PhoneAct[] = ["tap", "long_press", "type", "swipe", "press", "wait_for"];
export const MAX_STEPS = 60;
export const MAX_DEPTH = 3;
export const MAX_TIMES = 50;
/** Things done in one run, repeats counted out. */
export const MAX_ACTS = 500;
export const MAX_WAIT_S = 6 * 3600;
const MAX_PROGRAMS = 40;

// ── Reading ─────────────────────────────────────────────────────────────────

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = Record<string, any>;
const num = (v: unknown): number | undefined => { const n = typeof v === "string" && v.trim() ? Number(v) : v; return typeof n === "number" && Number.isFinite(n) ? n : undefined; };
const hhmm = (v: unknown): string | null => { const m = String(v ?? "").match(/^(\d{1,2}):(\d{2})$/); return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, "0")}:${m[2]}` : null; };

function readWhen(w: Loose | undefined): ProgramWhen | string {
  const bad = "'when' takes ONE of: battery_below, battery_above (0 to 100), charging, playing (true or false), before, after ('HH:MM'), days (weekday names)";
  if (!w || typeof w !== "object") return bad;
  for (const k of ["battery_below", "battery_above"] as const) {
    const n = num(w[k]);
    if (n !== undefined) return n >= 0 && n <= 100 ? ({ [k]: Math.round(n) } as ProgramWhen) : bad;
  }
  for (const k of ["charging", "playing"] as const) if (typeof w[k] === "boolean") return { [k]: w[k] } as ProgramWhen;
  for (const k of ["before", "after"] as const) if (w[k] !== undefined) { const t = hhmm(w[k]); return t ? ({ [k]: t } as ProgramWhen) : bad; }
  if (w.days !== undefined) { const f = phoneFields("alarm", { time: "00:00", days: w.days }); const d = typeof f === "string" ? undefined : (f.days as number[] | undefined); return d?.length ? { days: d } : bad; }
  return bad;
}

const text = (v: unknown, max: number): string => (typeof v === "string" ? v.trim().slice(0, max) : "");
function readFind(f: Loose | undefined): ScreenFind | null {
  if (!f || typeof f !== "object") return null;
  const out: ScreenFind = {};
  for (const k of ["text", "desc", "id", "cls"] as const) { const v = text(f[k], 80); if (v) out[k] = v; }
  const nth = num(f.nth);
  if (nth !== undefined && nth >= 0 && nth < 50) out.nth = Math.round(nth);
  return out.text || out.desc || out.id ? out : null;
}
/** What pressing it does, from the only thing a saved step knows: its name. */
export const kindOfFind = (f?: ScreenFind): PressKind | null => (f ? kindOf({ k: "button", t: f.text, d: f.desc, id: f.id, s: [] }) : null);

/** A step on the screen: its fields, or what is wrong. */
export function screenFields(act: string, s: Loose): Record<string, unknown> | string {
  const find = readFind(s.find);
  if (act === "tap" || act === "long_press") {
    const x = num(s.x), y = num(s.y);
    if (find) {
      const kind = kindOfFind(find);
      if (kind === "money") return "something else: a program cannot press what may spend money. Leave it out and tell the user";
      if (kind === "secret") return "something else: a program cannot use passwords or codes. Leave it out and tell the user";
      return { find };
    }
    return x !== undefined && y !== undefined && x >= 0 && x <= 1000 && y >= 0 && y <= 1000 ? { x: Math.round(x), y: Math.round(y) } : "the words on the button in quotes, or a place like 50% 80%";
  }
  if (act === "wait_for") return find ? { find } : "the words to wait for, in quotes";
  if (act === "type") { const t = text(s.text, 5000); return t ? { text: t, ...(find ? { find } : {}) } : "the text to write, in quotes"; }
  if (act === "swipe") return (SWIPES as readonly string[]).includes(s.dir) ? { dir: s.dir } : `one of ${SWIPES.join(", ")}`;
  return (SCREEN_KEYS as readonly string[]).includes(s.key) ? { key: s.key } : `one of ${SCREEN_KEYS.join(", ")}`;
}
/** Does it need the hands (screenLink.ts)? */
export const touches = (steps: ProgramStep[]): boolean => actsOf(steps).some((a) => SCREEN_ACTS.includes(a));

/** The model's steps → a program's, or what is wrong, said so it can fix it. */
export function readSteps(raw: unknown): { steps: ProgramStep[] } | { error: string } {
  let count = 0;
  let error = "";
  const list = (v: unknown, depth: number, at: string): ProgramStep[] => {
    if (!Array.isArray(v) || !v.length) { error ||= `${at || "steps"}: a list with at least one step`; return []; }
    const out: ProgramStep[] = [];
    v.forEach((s: Loose, i) => {
      if (error) return;
      const here = `${at ? `${at} → ` : ""}step ${i + 1}`;
      if (++count > MAX_STEPS) { error = `at most ${MAX_STEPS} steps; use 'repeat' for things done many times`; return; }
      const act = String(s?.act ?? s?.action ?? "").trim().toLowerCase();
      if (act === "say") {
        const text = String(s.text ?? s.say ?? "").replace(/\s+/g, " ").trim().slice(0, 400);
        if (text) out.push({ act, text }); else error = `${here}: say needs text`;
      } else if (act === "wait") {
        const seconds = Math.round(((num(s.hours) ?? 0) * 3600 + (num(s.minutes) ?? 0) * 60 + (num(s.seconds) ?? 0)) * 10) / 10;
        if (seconds > 0 && seconds <= MAX_WAIT_S) out.push({ act, seconds }); else error = `${here}: wait needs minutes and/or seconds, up to 6 hours`;
      } else if (act === "repeat" || act === "if") {
        if (depth >= MAX_DEPTH) { error = `${here}: repeats and ifs can be nested ${MAX_DEPTH} deep at most`; return; }
        if (act === "repeat") {
          const times = Math.round(num(s.times) ?? 0);
          if (times < 1 || times > MAX_TIMES) { error = `${here}: repeat needs times, 1 to ${MAX_TIMES}`; return; }
          out.push({ act, times, steps: list(s.steps, depth + 1, `${here} (repeat)`) });
        } else {
          const when = readWhen(s.when);
          if (typeof when === "string") { error = `${here}: ${when}`; return; }
          out.push({ act, when, then: list(s.then ?? s.steps, depth + 1, `${here} (then)`), else: s.else === undefined || (Array.isArray(s.else) && !s.else.length) ? [] : list(s.else, depth + 1, `${here} (else)`) });
        }
      } else if ((PROGRAM_ACTS as readonly string[]).includes(act)) {
        const fields = phoneFields(act, s);
        if (typeof fields === "string") error = `${here}: ${act} needs ${fields}`;
        else out.push({ act: act as PhoneAct, fields });
      } else if ((SCREEN_ACTS as readonly string[]).includes(act)) {
        const fields = screenFields(act, s);
        if (typeof fields === "string") error = `${here}: ${act.replace("_", " ")} needs ${fields}`;
        else out.push({ act: act as PhoneAct, fields });
      } else if (act === "call" || act === "text" || act === "event") {
        error = `${here}: a program cannot ${act === "event" ? "add to the calendar" : act + " anyone"}; the user does that themselves, each time. Leave it out and tell them`;
      } else error = `${here}: act must be one of ${[...PROGRAM_ACTS, "say", "wait", "repeat", "if"].join(", ")}`;
    });
    return out;
  };
  const steps = list(raw, 0, "");
  if (!error && countActs(steps) > MAX_ACTS) error = `that is over ${MAX_ACTS} things to do in one run; use fewer repeats`;
  if (!error && totalSeconds(steps) > MAX_WAIT_S) error = "that runs for over 6 hours";
  return error ? { error } : { steps };
}

const sum = (list: ProgramStep[], f: (s: ProgramStep) => number) => list.reduce((n, s) => n + f(s), 0);
/** Things done in the longest way through. */
export function countActs(steps: ProgramStep[]): number {
  return sum(steps, (s) => s.act === "repeat" ? s.times * countActs(s.steps) : s.act === "if" ? Math.max(countActs(s.then), countActs(s.else)) : 1);
}
/** Time spent waiting, the longest way through. */
export const totalSeconds = (steps: ProgramStep[]): number =>
  sum(steps, (s) => s.act === "wait" ? s.seconds : s.act === "repeat" ? s.times * totalSeconds(s.steps) : s.act === "if" ? Math.max(totalSeconds(s.then), totalSeconds(s.else)) : 0);

/** Every phone action in it, once each. */
export function actsOf(steps: ProgramStep[]): PhoneAct[] {
  const out = new Set<PhoneAct>();
  const go = (list: ProgramStep[]) => { for (const s of list) { if (s.act === "repeat") go(s.steps); else if (s.act === "if") { go(s.then); go(s.else); } else if (s.act !== "say" && s.act !== "wait") out.add(s.act); } };
  go(steps);
  return [...out];
}

// ── Saying ──────────────────────────────────────────────────────────────────

const TOUCH = "touching the screen";
const USES: Record<PhoneAct, string> = {
  open_app: "opening apps", directions: "maps", timer: "timers", alarm: "alarms", play: "your music app", media: "play and pause", volume: "volume",
  flashlight: "flashlight", show_alarms: "your alarms list", youtube: "YouTube", screenshot: "screenshots",
  tap: TOUCH, long_press: TOUCH, type: TOUCH, swipe: TOUCH, press: TOUCH, wait_for: TOUCH,
};
const MEDIA: Record<string, string> = { play: "Press play", pause: "Pause what is playing", next: "Skip to the next one", previous: "Go back one" };

/** One step in plain words, from its data: what is on the card is what runs. */
export function sayStep(s: ProgramStep): string {
  switch (s.act) {
    case "say": return `Say “${s.text}”`;
    case "wait": return `Wait ${Number.isInteger(s.seconds) ? sayLength(s.seconds) : `${s.seconds} seconds`}`;
    case "repeat": return s.times === 1 ? "Once:" : `${s.times} times:`;
    case "if": return `If ${sayWhen(s.when)}:`;
    default: {
      const f = s.fields as Loose;
      switch (s.act) {
        case "open_app": return `Open ${f.app}`;
        case "directions": return `Show directions to ${f.to}`;
        case "timer": return `Start a timer for ${sayLength(f.seconds)}${f.label ? ` (${f.label})` : ""}`;
        case "alarm": return `Set an alarm for ${sayClock(f.hour, f.minute)}${sayDays(f.days ?? [])}`;
        case "play": return `Ask your music app for ${f.query}`;
        case "media": return MEDIA[f.do] ?? "Media key";
        case "volume": return f.percent !== undefined ? `Volume to ${f.percent}%` : f.change > 0 ? "Volume up" : "Volume down";
        case "flashlight": return f.on ? "Flashlight on" : "Flashlight off";
        case "show_alarms": return "Show your alarms";
        case "youtube": return f.video ? `Play youtu.be/${f.video} on YouTube` : `Search YouTube for ${f.query}`;
        case "screenshot": return "Take a screenshot";
        case "tap": return `Tap ${sayFind(f)}`;
        case "long_press": return `Hold ${sayFind(f)}`;
        case "type": return `Write “${f.text}”`;
        case "swipe": return `Swipe ${f.dir}`;
        case "press": return f.key === "enter" ? "Press the enter key" : f.key === "notifications" ? "Open the notifications" : `Press ${f.key}`;
        case "wait_for": return `Wait until ${sayFind(f)} is there`;
      }
    }
  }
}
const sayFind = (f: Loose): string => {
  const g = f.find as ScreenFind | undefined;
  if (!g) return `the spot ${Math.round(f.x / 10)}% across, ${Math.round(f.y / 10)}% down`;
  return `${g.text || g.desc ? `“${g.text || g.desc}”` : `the button “${String(g.id).replace(/[_-]+/g, " ")}”`}${g.nth !== undefined ? ` (number ${g.nth + 1})` : ""}`;
};
/** Said on the card beside a step that others will see, or that deletes. */
function markOf(s: ProgramStep): string | undefined {
  if (s.act !== "tap" && s.act !== "long_press") return undefined;
  const kind = kindOfFind(s.fields.find as ScreenFind | undefined);
  return kind && kind !== "unknown" ? sayKind(kind) : undefined;
}
function sayWhen(w: ProgramWhen): string {
  if ("battery_below" in w) return `the battery is under ${w.battery_below}%`;
  if ("battery_above" in w) return `the battery is over ${w.battery_above}%`;
  if ("charging" in w) return w.charging ? "the phone is charging" : "the phone is not charging";
  if ("playing" in w) return w.playing ? "something is playing" : "nothing is playing";
  const at = (t: string) => sayClock(Number(t.slice(0, 2)), Number(t.slice(3)));
  if ("before" in w) return `it is before ${at(w.before)}`;
  if ("after" in w) return `it is after ${at(w.after)}`;
  const said = sayDays(w.days);
  return `it is ${said.replace(/^ (?:on |every )?/, "") || "a chosen day"}`;
}

export function describeProgram(p: Pick<PhoneProgram, "steps">): { lines: ProgramLine[]; uses: string[] } {
  const lines: ProgramLine[] = [];
  const go = (list: ProgramStep[], depth: number) => {
    for (const s of list) {
      const mark = markOf(s);
      lines.push({ text: sayStep(s), depth, ...(mark ? { mark } : {}) });
      if (s.act === "repeat") go(s.steps, depth + 1);
      if (s.act === "if") { go(s.then, depth + 1); if (s.else.length) { lines.push({ text: "Otherwise:", depth }); go(s.else, depth + 1); } }
    }
  };
  go(p.steps, 0);
  return { lines, uses: [...new Set(actsOf(p.steps).map((a) => USES[a]))] };
}

/** What this phone's app cannot do yet, in plain words. */
export const missingActs = (steps: ProgramStep[]): string[] =>
  [...new Set(actsOf(steps).filter((a) => !phoneCan(SCREEN_ACTS.includes(a) ? "screen" : a)).map((a) => USES[a]))];

// ── Keeping ─────────────────────────────────────────────────────────────────

const KEY = "cc-phone-programs";
const subs = new Set<() => void>();

/** Saved by another version, perhaps a newer one: not run, but not lost either. */
let unread: unknown[] = [];

/** Storage can be edited by hand or be from another version, and a program runs
 *  without being looked at again: anything that does not read cleanly is left alone. */
function load(): PhoneProgram[] {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "[]");
    unread = [];
    return (Array.isArray(raw) ? raw : []).flatMap((p: Loose) => {
      const read = readSteps(flat(p?.steps));
      return typeof p?.id === "string" && typeof p?.name === "string" && "steps" in read
        ? [{ id: p.id, name: p.name, steps: read.steps, savedAt: Number(p.savedAt) || 0, ...(p.lastRunAt ? { lastRunAt: Number(p.lastRunAt) } : {}) }] : (unread.push(p), []);
    }).slice(0, MAX_PROGRAMS);
  } catch { return []; }
}
/** Saved steps back in the shape readSteps takes. */
export function flat(v: unknown): unknown {
  if (!Array.isArray(v)) return v;
  return v.map((s: Loose) => {
    if (s?.act === "repeat") return { ...s, steps: flat(s.steps) };
    if (s?.act === "if") return { ...s, when: s.when?.days ? { days: (s.when.days as number[]).map((d) => ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][d - 1]) } : s.when, then: flat(s.then), else: flat(s.else) };
    if (s?.act === "alarm" && s.fields) return { act: "alarm", time: `${s.fields.hour}:${String(s.fields.minute).padStart(2, "0")}`, label: s.fields.label, days: ((s.fields.days as number[]) ?? []).map((d) => ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"][d - 1]) };
    if (s?.act === "youtube" && s.fields?.video) return { act: "youtube", video: `https://youtu.be/${s.fields.video}` };
    return s?.fields ? { ...s.fields, act: s.act } : s;
  });
}

let all: PhoneProgram[] = load();
const put = (next: PhoneProgram[]) => {
  localStorage.setItem(KEY, JSON.stringify([...next, ...unread])); // throws when full: the caller says so
  all = next;
  for (const cb of Array.from(subs)) cb();
};
export const sameName = (a: string, b: string): boolean => !!plainName(a) && plainName(a) === plainName(b);
const plainName = (s: string) => plainWords(s).replace(/^(?:the|my) /, "").replace(/ (?:program|routine)$/, "").replace(/ /g, "");

export const programStore = {
  get: (): PhoneProgram[] => all,
  subscribe: (cb: () => void) => { subs.add(cb); return () => { subs.delete(cb); }; },
  /** One of the same name is replaced and keeps its id, so its icon still works. */
  save(p: PhoneProgram): void {
    const rest = all.filter((x) => x.id !== p.id && !sameName(x.name, p.name));
    if (rest.length >= MAX_PROGRAMS) throw new Error(`That's ${MAX_PROGRAMS} programs. Delete one first.`);
    put([{ ...p, savedAt: Date.now() }, ...rest]);
  },
  remove(id: string): void { put(all.filter((x) => x.id !== id)); },
  ran(id: string): void { if (all.some((x) => x.id === id)) { try { put(all.map((x) => (x.id === id ? { ...x, lastRunAt: Date.now() } : x))); } catch { /* only a date */ } } },
  find: (name: string): PhoneProgram | undefined => all.find((x) => sameName(x.name, name)),
  byId: (id: string): PhoneProgram | undefined => all.find((x) => x.id === id),
  /** Tests. */
  reload(): void { all = load(); for (const cb of Array.from(subs)) cb(); },
};

export const canPin = (): boolean => phoneCan("pin");
export async function pinProgram(p: PhoneProgram): Promise<string> {
  const a = await askPhone("pin", { program: p.id, name: p.name });
  return a.ok ? "Your phone is asking where to put the icon." : a.error || "The icon could not be added.";
}
