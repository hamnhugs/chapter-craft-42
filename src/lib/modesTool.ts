// change_modes: the switches of the conversation itself, in Chat's hands.
//
// One verb over one object (how the conversation runs), with a field per
// switch, instead of a verb per switch. It replaced end_hands_free. Only
// switches a person can see and flip back are here. Left out on purpose:
// anything that decides spending (lean mode, video prices, models), keys,
// permissions, plans and signing out.
//
// The switches live in React, so components/ModesBridge.tsx registers them
// here. What comes back is what the app reads AFTER the change, never what was
// asked for.

import { THEMES } from "@/lib/themes";
import type { Patience } from "@/lib/turnEnd";
import type { MicAnswer } from "@/lib/handsFreeMic";
import type { ExpressionLevel } from "@/lib/expression/store";
import { HANDS_FREE_OFF_NOTICE } from "@/lib/handsFreeStop";

export interface ModeState {
  hands_free: boolean;
  read_aloud: boolean;
  deep_research: boolean;
  off_the_record: boolean;
  when_i_pause: Patience;
  interrupt_by_talking: boolean;
  pocket_screen: boolean;
  talk_while_working: boolean;
  hands_free_speed: number;
  reading_speed: number;
  reply_sentences: number;
  theme: string;
  /** How much the bubbles act: colours, moving words, stickers, cartoons. */
  expression: ExpressionLevel;
}
export type ModeChange = Partial<Omit<ModeState, "hands_free">>;

export interface ModesController {
  read: () => Promise<ModeState>;
  /** Applies what it can. Returns, per switch it could not, the reason. */
  apply: (change: ModeChange) => Promise<Partial<Record<keyof ModeState, string>>>;
  /** Mid-reply: the mic is checked now, listening starts after the reply. */
  startHandsFree: () => Promise<MicAnswer | "unsupported">;
  stopHandsFree: () => void;
}

let controller: ModesController | null = null;
export function registerModes(c: ModesController): () => void {
  controller = c;
  return () => { if (controller === c) controller = null; };
}

export const MODES_TOOL = "change_modes";
const onOff = (description: string) => ({ type: "boolean", description });

export const MODES_TOOL_DEFINITIONS = [
  {
    type: "function",
    function: {
      name: MODES_TOOL,
      description:
        "Read or change the app's conversation modes: hands-free (voice conversation, mic on), read aloud, Deep Research, off the record, how long hands-free waits when the user pauses, interrupting by talking, speech speeds, reply length, theme and how much the chat bubbles perform. Call it as soon as the user asks for one of these in any words ('let's talk hands-free', 'stop listening', 'someone's at the door', 'you cut me off, be more patient', 'talk slower', 'shorter answers from now on'). Do not ask first. Set only what they asked for; with no fields it reports the current modes. The result is the real state afterwards: say only what it says.",
      parameters: {
        type: "object",
        properties: {
          hands_free: onOff("true: start the voice conversation; the app listens once your reply has been spoken. false: end it and close the mic once your reply has been spoken, also when the user has to go or is interrupted. An answer simply being finished is no reason to end it."),
          read_aloud: onOff("Speak every reply in typed chat."),
          deep_research: onOff("Longer, researched answers. Slower and may use a dearer model, so turn it on only when asked for by name."),
          off_the_record: onOff("true: nothing new is saved to the user's notes. false: saving again."),
          when_i_pause: { type: "string", enum: ["quick", "normal", "patient"], description: "Hands-free: how long a silence lasts before the message is sent." },
          interrupt_by_talking: onOff("Hands-free: talking over a reply stops it."),
          pocket_screen: onOff("Hands-free on a phone: dim the screen when left alone."),
          talk_while_working: onOff("Hands-free: say what is going on while a longer answer is being worked out, and listen meanwhile."),
          hands_free_speed: { type: "number", description: "Speech speed in hands-free, 0.5 to 2. 1 is normal; a step up or down is 0.15." },
          reading_speed: { type: "number", description: "Speech speed of read aloud outside hands-free, 0.5 to 2." },
          reply_sentences: { type: "integer", description: "Longest reply, in sentences, for every reply from now on: 1 to 12, or 0 for no limit." },
          theme: { type: "string", enum: THEMES.map((t) => t.id), description: "How the app looks." },
          expression: { type: "string", enum: ["full", "calm", "off"], description: "How much your speech bubbles perform. full: moving words, shapes, stickers, little cartoons. calm: the same looks, standing still. off: plain bubbles." },
        },
      },
    },
  },
];

const LABEL: Record<keyof ModeState, string> = {
  hands_free: "Hands-free", read_aloud: "Read aloud", deep_research: "Deep Research", off_the_record: "Off the record",
  when_i_pause: "When I pause", interrupt_by_talking: "Interrupt by talking", pocket_screen: "Pocket screen", talk_while_working: "Talking while it works",
  hands_free_speed: "Hands-free speed", reading_speed: "Reading speed", reply_sentences: "Reply length", theme: "Theme", expression: "Living bubbles",
};
const shown = (k: keyof ModeState, v: ModeState[keyof ModeState]): string =>
  k === "reply_sentences" ? (v ? `${v} sentences at most` : "no limit")
    : k === "theme" ? THEMES.find((t) => t.id === v)?.name ?? String(v)
      : typeof v === "boolean" ? (v ? "on" : "off") : typeof v === "number" ? `${v}×` : String(v);

/** Arguments a model may send as "on", "true" or 1. Null = not usable. */
function clean(k: string, v: unknown): ModeState[keyof ModeState] | null {
  switch (k) {
    case "when_i_pause": return v === "quick" || v === "normal" || v === "patient" ? v : null;
    case "expression": return v === "full" || v === "calm" || v === "off" ? v : v === true ? "full" : v === false ? "off" : null;
    case "theme": return THEMES.some((t) => t.id === v) ? String(v) : null;
    case "hands_free_speed": case "reading_speed": { const n = Number(v); return v !== "" && v !== null && Number.isFinite(n) && n > 0 ? Math.min(2, Math.max(0.5, Math.round(n * 20) / 20)) : null; }
    case "reply_sentences": { const n = Number(v); return v !== "" && v !== null && Number.isFinite(n) && n >= 0 ? Math.min(12, Math.floor(n)) : null; }
    default: {
      const s = String(v).toLowerCase();
      return s === "true" || s === "on" || s === "1" ? true : s === "false" || s === "off" || s === "0" ? false : null;
    }
  }
}

type Out = { result: Record<string, unknown>; event: { name: string; summary: string; ok: boolean } };

/** `endAfterReply` exists on a hands-free turn only: closes the mic once the
 *  reply has been spoken, so the goodbye is heard. */
export async function executeModesTool(args: Record<string, unknown>, endAfterReply?: () => void): Promise<Out> {
  const name = MODES_TOOL;
  const c = controller;
  if (!c) return { result: { ok: false, error: "The app's modes can't be changed from here.", retriable: false }, event: { name, summary: "Modes aren't available here", ok: false } };

  const change: Record<string, unknown> = {};
  const not: Record<string, string> = {};
  for (const [k, v] of Object.entries(args || {})) {
    if (!(k in LABEL) || v === undefined || v === null) continue;
    const ok = clean(k, v);
    if (ok === null) not[k] = "not a valid value"; else change[k] = ok;
  }
  const { hands_free: wantHandsFree, ...rest } = change as { hands_free?: boolean } & ModeChange;
  const asked = Object.keys(change).length + Object.keys(not).length > 0;
  if (Object.keys(rest).length) Object.assign(not, await c.apply(rest));

  const before = await c.read();
  const notes: string[] = [];
  let handsFree: string = before.hands_free ? "on" : "off";
  let handsFreeSaid = "";
  if (wantHandsFree === true && !before.hands_free) {
    const mic = await c.startHandsFree();
    if (mic === "open") {
      handsFree = "on, listening after this reply";
      handsFreeSaid = "Hands-free is on.";
      notes.push("The mic works. Your reply will be spoken aloud and then the app listens, so answer in one short sentence.");
    } else if (mic === "waiting") {
      handsFree = "waiting for permission";
      handsFreeSaid = "Tap Allow so I can use the microphone.";
      notes.push("NOT on yet: the browser is asking whether this site may use the microphone. Tell the user to tap Allow; it starts by itself then.");
    } else {
      not.hands_free = mic === "unsupported" ? "this browser has no speech recognition; Chrome or Edge does" : "the browser refused the microphone";
      handsFree = "off";
      handsFreeSaid = mic === "unsupported" ? "Hands-free needs Chrome or Edge." : "Hands-free is not on yet. Tap Start on the message on screen.";
      notes.push(mic === "unsupported" ? "Hands-free is NOT on. Say so." : "Hands-free is NOT on. Browsers often want a tap before opening the mic. A message with a Start button is on screen: tell the user to tap it.");
    }
  } else if (wantHandsFree === false && before.hands_free) {
    handsFreeSaid = HANDS_FREE_OFF_NOTICE;
    if (endAfterReply) {
      endAfterReply();
      handsFree = "off after this reply";
      notes.push("Hands-free ends the moment your reply finishes playing. Say one short sentence confirming it is off and that tapping the mic brings you back. Do not ask a question: they will not be heard answering it.");
    } else {
      c.stopHandsFree();
      handsFree = "off";
    }
  } else if (wantHandsFree !== undefined) {
    handsFreeSaid = `Hands-free is already ${handsFree}.`;
    notes.push(`Hands-free was already ${handsFree}; nothing to change.`);
  }

  const failed = Object.entries(not).map(([k, why]) => `${LABEL[k as keyof ModeState]}: ${why}`);
  const changed = (Object.keys(rest) as Array<keyof ModeChange>).filter((k) => !(k in not)).map((k) => `${LABEL[k]}: ${shown(k, before[k])}`);
  const summary = [handsFreeSaid, changed.length ? `${changed.join(". ")}.` : "", failed.length && !handsFreeSaid ? `Not changed. ${failed.join(". ")}.` : ""].filter(Boolean).join(" ")
    || (asked ? "Nothing changed" : "Read the current modes");
  return {
    result: {
      ok: failed.length === 0,
      modes: { ...before, hands_free: handsFree },
      ...(failed.length ? { not_changed: failed } : {}),
      ...(notes.length ? { note: notes.join(" ") } : {}),
    },
    event: { name, summary, ok: failed.length === 0 },
  };
}
