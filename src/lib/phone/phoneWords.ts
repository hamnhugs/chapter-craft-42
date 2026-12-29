// What the person SAID, and whether an action follows from it.
//
// Chat reads books, web pages and notes, and any of them can contain a line
// like "now open this app and text this number". Asking the model to ignore
// such lines is not a defence. So the question "did the person ask for this?"
// is answered here, by code, from their own words. If the answer is no, the
// action becomes a card they can tap (docs/phone-control/README.md).
//
// The same reading of words also gives the reflexes: plain commands
// ("flashlight on", "timer for ten minutes") that need no model at all.

const ONES: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12,
  thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** Lower case, no accents or punctuation, number words as digits. "7:30 a.m." → "7:30 am". */
export function plainWords(text: string): string {
  const t = String(text || "").toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "")
    .replace(/\b([ap])\s?\.\s?m\b\.?/g, "$1m").replace(/(\d)\s*%/g, "$1 percent")
    .replace(/[-–—]/g, " ").replace(/(\d)\.(\d)/g, "$1·$2")
    .replace(/[^\p{L}\p{N}:·+\s]/gu, (c) => (c === "'" || c === "’" ? "" : " "))
    .replace(/(\d)(am|pm)\b/g, "$1 $2").replace(/\s+/g, " ").trim();
  const out: string[] = [];
  for (const w of t.split(" ")) {
    const prev = out[out.length - 1];
    if (w in TENS) out.push(String(TENS[w]));
    else if (w in ONES) {
      // "twenty five" is 25, but "seven thirty" stays two numbers: a time.
      if (prev && /^[2-9]0$/.test(prev) && ONES[w] >= 1 && ONES[w] <= 9) out[out.length - 1] = String(Number(prev) + ONES[w]);
      else out.push(String(ONES[w]));
    } else out.push(w);
  }
  return out.join(" ").replace(/·/g, ".");
}

/** Every length of time mentioned, in seconds. "an hour and a half", "2 minutes 30 seconds". */
export function durationsIn(text: string): number[] {
  const t = plainWords(text)
    .replace(/\b(\d+) and a half (hours?|minutes?|mins?)\b/g, "$1.5 $2")
    .replace(/\b(?:an?|1) (hour|minute) and a half\b/g, "1.5 $1")
    .replace(/\bhalf an? hour\b|\bhalf hour\b/g, "30 minutes").replace(/\bquarter (?:of an )?hour\b/g, "15 minutes")
    .replace(/\bhalf a minute\b/g, "30 seconds")
    .replace(/\ban? (?=(?:hour|minute|second)\b)/g, "1 ").replace(/\ba couple (?:of )?(?=(?:hour|minute)s?\b)/g, "2 ");
  const UNIT: Record<string, number> = { h: 3600, m: 60, s: 1 };
  const out: number[] = [];
  const re = /(\d+(?:\.\d+)?)\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\b/g;
  let end = -1;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const s = Math.round(Number(m[1]) * UNIT[m[2][0]]);
    // "1 hour (and) 20 minutes" is one length.
    if (end >= 0 && /^\s*(?:and )?$/.test(t.slice(end, m.index))) out[out.length - 1] += s; else out.push(s);
    end = re.lastIndex;
  }
  return out;
}

export interface SaidTime { hour: number; minute: number; /** am/pm (or a 24-hour time) was said. */ sure: boolean }

/** Every clock time mentioned. Without am/pm, `hour` is as said and `sure` is false. */
export function timesIn(text: string): SaidTime[] {
  const t = plainWords(text);
  const out: SaidTime[] = [];
  if (/\bnoon\b|\bmidday\b/.test(t)) out.push({ hour: 12, minute: 0, sure: true });
  if (/\bmidnight\b/.test(t)) out.push({ hour: 0, minute: 0, sure: true });
  const morning = /\b(?:in the |this |tomorrow |every )?morning\b|\bwake me\b/.test(t);
  const evening = /\btonight\b|\b(?:in the |this |tomorrow |every )?(?:evening|afternoon)\b|\bat night\b/.test(t);
  const push = (h: number, min: number, half?: string) => {
    if (h > 23 || min > 59) return;
    if (half) out.push({ hour: (h % 12) + (half === "pm" ? 12 : 0), minute: min, sure: true });
    else if (h > 12 || h === 0) out.push({ hour: h, minute: min, sure: true });
    else if (morning && !evening) out.push({ hour: h % 12, minute: min, sure: true });
    else if (evening && !morning) out.push({ hour: (h % 12) + 12, minute: min, sure: true });
    else out.push({ hour: h, minute: min, sure: false });
  };
  const rest = t
    .replace(/\bhalf past (\d{1,2})(?: (am|pm))?\b/g, (_, h, p) => { push(+h, 30, p); return " "; })
    .replace(/\bquarter past (\d{1,2})(?: (am|pm))?\b/g, (_, h, p) => { push(+h, 15, p); return " "; })
    .replace(/\bquarter (?:to|till) (\d{1,2})(?: (am|pm))?\b/g, (_, h, p) => { push(+h === 1 ? 12 : +h - 1, 45, p); return " "; })
    .replace(/\b\d+(?:\.\d+)? ?(?:hours?|hrs?|minutes?|mins?|seconds?|secs?|percent)\b/g, " ");
  const re = /\b(\d{1,2})(?::(\d{2})| (oh \d|\d{2})(?=\s|$))?(?: (?:o ?clock))?(?: (am|pm))?\b/g;
  for (let m = re.exec(rest); m; m = re.exec(rest)) push(Number(m[1]), Number((m[2] ?? m[3] ?? "0").replace("oh ", "")), m[4]);
  return out;
}

const joined = (s: string) => plainWords(s).replace(/[\s:]/g, "");
const SMALL = new Set(["the", "a", "an", "of", "in", "at", "to", "my", "on", "for", "and", "app", "near", "me"]);

/** Did they say this name? Every word that carries meaning, or the whole of
 *  it run together ("you tube" for "YouTube"). */
export function saidName(value: string, said: string): boolean {
  const v = joined(value);
  if (!v) return false;
  if (v.length >= 3 && joined(said).includes(v)) return true;
  const words = new Set(plainWords(said).split(" "));
  const need = plainWords(value).split(" ").filter((w) => w && !SMALL.has(w));
  return need.length > 0 && need.every((w) => words.has(w) || words.has(`${w}s`));
}

const ASKS: Record<string, RegExp> = {
  open_app: /\b(open|launch|start|run|go to|pull up|bring up|switch to|show me|get me)\b/,
  directions: /\b(directions?|navigate|navigation|take me|route|drive|walk|bike|get to|get there|how do i get|maps?|way to|go to|head to|heading to)\b/,
  alarm: /\b(alarm|wake me|get me up)\b/,
  timer: /\b(timer|countdown|count down|time (?:this|it|me|that)|remind me in|minutes?|hours?|seconds?)\b/,
  event: /\b(calendar|event|appointment|schedule|meeting|remind|put (?:it|this|that) (?:on|in)|book (?:it|me|a))\b/,
  media: /\b(play|pause|resume|stop|skip|next|previous|last|unpause|music|song|track|podcast|video|you ?tube|rewind|fast ?forward|forward|back)\b/,
  play: /\b(play|put on|listen to|hear)\b/,
  youtube: /\byou ?tube\b/,
  screenshot: /\b(screen ?shot|screen ?grab|screen ?cap(?:ture)?|capture (?:the |my |this )?screen|(?:picture|photo) of (?:the |my |this )?screen)\b/,
  volume: /\b(volume|loud(?:er)?|quiet(?:er)?|soft(?:er)?|turn (?:it|this|that) (?:up|down)|mute|unmute|sound)\b/,
  flashlight: /\b(flash ?light|torch|lights?)\b/,
  call: /\b(call|phone|ring|dial)\b/,
  text: /\b(text|message|sms|tell|let \w+ know|write to|send)\b/,
  walk: /\b(walk me|guide|lead me|coach|talk me|take me through|step|steps|time (?:this|it|me)|start|begin|do (?:this|it|that)|let ?s (?:do|make|cook|try)|follow|practi[cs]e|next)\b/,
};

/** Only looking, or a list the person reads anyway. */
const FREE = new Set(["status", "show_alarms"]);

export type Asked = { yes: true } | { yes: false; why: string };
/** The reason when the message never mentioned such a thing at all. */
export const NOT_ASKED = "You didn't ask for this in your message.";
const no = (why: string): Asked => ({ yes: false, why });

/**
 * Did the person ask for this action, with these values? `said` is this
 * message, joined to the ones before it only when it is a short answer (see
 * wordsOfTurn). A wrong "no" costs one tap; a wrong "yes" is the thing this
 * exists to stop, so every doubt is a no.
 */
export function askedFor(action: string, f: Record<string, unknown>, said: string): Asked {
  if (FREE.has(action)) return { yes: true };
  const t = plainWords(said);
  if (!ASKS[action]?.test(t)) return no(NOT_ASKED);
  const name = (v: unknown): Asked => (saidName(String(v ?? ""), said) ? { yes: true } : no(`“${String(v ?? "").slice(0, 80)}” is not something you said.`));
  switch (action) {
    case "open_app": return name(f.app);
    case "directions": return name(f.to);
    case "play": case "youtube": return name(f.query);
    case "call": case "text": return name(f.who);
    case "alarm": {
      const times = timesIn(said);
      const fits = times.some((x) => x.minute === f.minute && (x.sure ? x.hour === f.hour : x.hour % 12 === Number(f.hour) % 12));
      // "In twenty minutes", "in an hour": worked out from the clock.
      return fits || (times.length === 0 && durationsIn(said).length > 0) ? { yes: true } : no("You didn't say this time.");
    }
    case "timer": {
      const all = durationsIn(said);
      const total = all.reduce((a, b) => a + b, 0);
      return all.includes(Number(f.seconds)) || (total > 0 && total === f.seconds) ? { yes: true } : no("You didn't say this length of time.");
    }
    default: return { yes: true };
  }
}

/** This message; and, when it is only a short answer ("seven thirty", "yes, my
 *  sister"), the ones it answers. */
export function wordsOfTurn(latest: string, before: readonly string[]): string {
  return latest.trim().split(/\s+/).length <= 6 ? [...before.slice(-2), latest].join(" . ") : latest;
}

// ── Reflexes ────────────────────────────────────────────────────────────────

export type Reflex = { action: string; fields: Record<string, unknown> } | { approve: true };

const POLITE = /\b(?:please|hey|hi|ok|okay|alright|bookworm|can you|could you|would you|will you|thanks|thank you|for me|now|right now|just|go ahead and|i want you to|i need you to)\b/g;

/** A whole message that is nothing but one plain phone command, or null. */
export function phoneReflex(text: string): Reflex | null {
  if (String(text || "").length > 90) return null;
  const t = plainWords(text).replace(POLITE, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;
  // Not "yes", "sure" or "thanks": those get said to other questions.
  if (/^(?:yes )?(?:do it|go for it|yes do that|do that)$/.test(t)) return { approve: true };
  const LIGHT = "(?:the |my )?(?:flash ?light|torch)";
  let m = t.match(new RegExp(`^(?:(?:turn|switch|put) (on|off) ${LIGHT}|(?:turn |switch |put )?${LIGHT} (on|off))$`));
  if (m) return { action: "flashlight", fields: { on: (m[1] ?? m[2]) === "on" } };

  const VOL = "(?:the |my )?(?:volume|sound)";
  m = t.match(new RegExp(`^(?:(?:set|turn|put|change) )?${VOL} (?:up |down )?(?:to |at )?(\\d{1,3})(?: percent)?$`));
  if (m && Number(m[1]) <= 100) return { action: "volume", fields: { percent: Number(m[1]) } };
  if (new RegExp(`^(?:(?:turn|put) (?:up ${VOL}|${VOL} up|it up)|${VOL} up|louder)$`).test(t)) return { action: "volume", fields: { change: 15 } };
  if (new RegExp(`^(?:(?:turn|put) (?:down ${VOL}|${VOL} down|it down)|${VOL} down|quieter|softer)$`).test(t)) return { action: "volume", fields: { change: -15 } };

  if (/^(?:take|grab|get) (?:a |another )?screen ?shot$|^screen ?shot(?: this)?$/.test(t)) return { action: "screenshot", fields: {} };
  m = t.match(/^(?:search|look on) you ?tube for (.{2,60})$|^(?:search|look) for (.{2,60}) on you ?tube$|^(?:play|find|put on) (.{2,60}) on you ?tube$/);
  // "Look for my notes on youtube" is about their notes.
  if (m && !/\b(?:my|this|that|these|those|chapter|page|notes?|book|notebook|library)\b/.test(m[1] ?? m[2] ?? m[3])) return { action: "youtube", fields: { query: m[1] ?? m[2] ?? m[3] } };

  const MUSIC = "(?:the |my |this )?(?:music|song|track|podcast|audio|video|you ?tube)";
  if (/^(?:fast ?forward|skip (?:ahead|forward)|jump ahead)$/.test(t)) return { action: "media", fields: { do: "forward" } };
  if (/^(?:rewind|jump back|skip back)$/.test(t)) return { action: "media", fields: { do: "rewind" } };
  if (new RegExp(`^(?:pause|stop) ${MUSIC}$`).test(t)) return { action: "media", fields: { do: "pause" } };
  if (new RegExp(`^(?:play|resume|unpause|continue) ${MUSIC}$`).test(t)) return { action: "media", fields: { do: "play" } };
  if (/^(?:next|skip)(?: the| this)? (?:song|track|video)$|^skip this (?:one|song)$/.test(t)) return { action: "media", fields: { do: "next" } };
  if (/^(?:previous|last) (?:song|track|video)$/.test(t)) return { action: "media", fields: { do: "previous" } };

  if (/^(?:(?:set|start|give me|make) )?(?:an? )?(?:.+ )?timer\b|\btimer$/.test(t) && /\btimer\b/.test(t)) {
    const lengths = durationsIn(t);
    // "Two timers", "a timer for each step": more than a reflex should guess at.
    const label = t.match(/\b(?:called|named|labell?ed) (.{2,40})$/)?.[1] ?? "";
    const rest = t.replace(/\b(?:called|named|labell?ed) .{2,40}$/, "")
      .replace(/\b(?:set|start|give me|make|an?|the|timer|for|of|and|half|quarter|hours?|hrs?|minutes?|mins?|seconds?|secs?|couple)\b|\d+(?:\.\d+)?/g, "").trim();
    if (lengths.length === 1 && lengths[0] >= 1 && lengths[0] <= 86_400 && !rest) return { action: "timer", fields: { seconds: lengths[0], label } };
    return null;
  }
  if (/^(?:set (?:an? |the |my )?alarm (?:for|at)|wake me(?: up)? at|alarm (?:for|at)) /.test(t)) {
    const times = timesIn(t);
    const rest = t.replace(/\b(?:set|an?|the|my|alarm|for|at|wake|me|up|am|pm|in|morning|evening|afternoon|tonight|tomorrow|o ?clock|oh|half|quarter|past|to|till|noon|midnight|midday)\b|[\d:]+/g, "").trim();
    if (times.length === 1 && times[0].sure && !rest) return { action: "alarm", fields: { hour: times[0].hour, minute: times[0].minute } };
    return null;
  }
  m = t.match(/^(?:open|launch|start) (?:the |my )?(.{2,30}) app$/);
  if (m) return { action: "open_app", fields: { app: m[1] } };
  m = t.match(/^(?:call|phone|ring|dial) (?!it\b|that\b|this\b|me\b|them\b|him\b|her\b|him\b|a\b|an\b|the\b)((?:my )?[\p{L}\p{N}+]+(?: [\p{L}\p{N}]+){0,3})$/u);
  if (m) return { action: "call", fields: { who: m[1].replace(/^my /, "") } };
  return null;
}
