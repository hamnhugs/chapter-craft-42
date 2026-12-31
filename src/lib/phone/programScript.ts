// A phone program as a model writes it: plain lines, one step each, with the
// steps of a repeat or an if indented under it (or closed with "end"). Even a
// small model writes this well, where nested JSON comes out empty.
//
// This only turns lines into the shape readSteps checks; it decides nothing. A
// line that is not exactly one of these is an error, never a guess.

import { durationsIn } from "@/lib/phone/phoneWords";

type Raw = Record<string, unknown>;
interface Line { n: number; indent: number; text: string }

export const SCRIPT_EXAMPLE = "repeat 3 times\n  flashlight on\n  wait 0.5 seconds\n  flashlight off\n  wait 0.5 seconds";
export const SCRIPT_LINES =
  "youtube <what to search for>, youtube <link to one video, which plays>, screenshot, open <app> (open YouTube, if no search was asked for), directions to <place>, volume 20%, volume up, volume down, flashlight on, flashlight off, " +
  "play, pause, next, previous, music <artist or song>, timer 30 minutes, alarm 07:30, alarm 07:30 weekdays, show alarms, say <words spoken aloud>, wait 30 seconds, " +
  "tap \"Pause\" (the words on a button in the open app), tap at 50% 80% (across, down), long press \"Photo\", type \"Hello\", swipe up, press back, press home, press enter, wait for \"Done\", " +
  "repeat 3 times, if <battery below 20, battery above 80, charging, not charging, playing, not playing, before 09:00, after 21:30, day monday friday>, otherwise";

// Each of these reads the WHOLE of what it is given or nothing: "weekends" that
// quietly became "no days" would be an alarm nobody asked for.
const LEN = "(?:\\d+(?:\\.\\d+)?|\\.\\d+) ?(?:hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)";
const seconds = (raw: string): number | null => {
  const s = raw.trim().toLowerCase().replace(/[.]$/, "");
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s); // "wait 5"
  if (new RegExp(`^${LEN}(?:(?:,| and|, and)? ${LEN})*$`).test(s)) {
    return [...s.matchAll(/(\d+(?:\.\d+)?|\.\d+) ?([hms])/g)].reduce((t, m) => t + Number(m[1]) * ({ h: 3600, m: 60, s: 1 } as Record<string, number>)[m[2]], 0);
  }
  if (!/^(?:an?|half|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|fifty|sixty|five|and| |-|hours?|minutes?|seconds?)+$/.test(s)) return null;
  const worded = durationsIn(s);
  return worded.length === 1 ? worded[0] : null;
};
const clock = (raw: string): string | null => {
  const s = raw.trim().toLowerCase();
  if (s === "noon" || s === "midday") return "12:00";
  const m = s.match(/^(\d{1,2})(?::(\d{2}))? ?(a\.?m\.?|p\.?m\.?)?$/);
  if (!m || (!m[2] && !m[3])) return null;
  let h = Number(m[1]);
  if (m[3]) { if (h < 1 || h > 12) return null; h = (h % 12) + (m[3][0] === "p" ? 12 : 0); }
  return h < 24 && Number(m[2] ?? 0) < 60 ? `${h}:${m[2] ?? "00"}` : null;
};
const WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
const dayIn = (t: string): number => { const x = t.replace(/s$/, ""); return /^(?:sun|mon|tues?|wed|thur?|thurs|fri|sat)$/.test(x) || WEEK.includes(x) ? WEEK.findIndex((d) => d.startsWith(x.slice(0, 3))) : -1; };
/** Null: something in it is not a day. */
const days = (raw: string): string[] | null => {
  const t = raw.toLowerCase().trim().replace(/^(?:on|every) /, "");
  if (/^(?:every ?day|day|daily)$/.test(t)) return [...WEEK];
  if (/^weekdays?$/.test(t)) return WEEK.slice(1, 6);
  if (/^weekends?$/.test(t)) return [WEEK[0], WEEK[6]];
  const span = t.match(/^(\w+) ?(?:to|through|-) ?(\w+)$/);
  if (span) {
    const a = dayIn(span[1]), b = dayIn(span[2]);
    return a < 0 || b < 0 ? null : Array.from({ length: ((b - a + 7) % 7) + 1 }, (_, i) => WEEK[(a + i) % 7]);
  }
  const all = t.split(/(?:,|\band\b|\s)+/).filter(Boolean).map(dayIn);
  return all.length && all.every((d) => d >= 0) ? [...new Set(all)].map((d) => WEEK[d]) : null;
};

function when(s: string): Raw | null {
  const t = s.toLowerCase().replace(/\b(?:the|phone|is|it|it's|its|level|time|something|music|today)\b/g, " ").replace(/\s+/g, " ").trim();
  let m = t.match(/^battery (?:below|under|less than|lower than|<) ?(\d+) ?(?:%|percent)?$/);
  if (m) return { battery_below: Number(m[1]) };
  m = t.match(/^battery (?:above|over|more than|higher than|>) ?(\d+) ?(?:%|percent)?$/);
  if (m) return { battery_above: Number(m[1]) };
  if (/^(?:not|un) ?(?:charging|plugged in)$/.test(t)) return { charging: false };
  if (/^(?:charging|plugged in)$/.test(t)) return { charging: true };
  if (/^(?:not playing|nothing playing)$/.test(t)) return { playing: false };
  if (/^playing$/.test(t)) return { playing: true };
  m = t.match(/^(before|after) (.+)$/);
  const at = m && clock(m[2]);
  if (m && at) return { [m[1]]: at };
  m = t.match(/^(?:day|days|on)?:? ?(.+)$/);
  const d = m && days(m[1]);
  return d ? { days: d } : null;
}

function one(t: string): Raw | null {
  const word = t.toLowerCase().replace(/[.:]+$/, "");
  const after = (re: RegExp) => { const m = t.match(re); return m?.[1].trim().replace(/^["“'](.*)["”']$/, "$1") || null; };
  if (/^(?:take (?:a )?)?screen ?shot$/.test(word)) return { act: "screenshot" };
  if (/^show (?:my )?alarms$/.test(word)) return { act: "show_alarms" };
  let m = word.match(/^(?:turn )?(?:the )?flash ?light (on|off)$/) ?? word.match(/^turn (on|off) (?:the )?flash ?light$/);
  if (m) return { act: "flashlight", on: m[1] === "on" };
  m = word.match(/^(?:media )?(play|pause|next|previous)$/);
  if (m) return { act: "media", do: m[1] };
  m = word.match(/^(?:set )?(?:the )?volume (?:to )?(\d+) ?(?:%|percent)?$/);
  if (m) return { act: "volume", percent: Number(m[1]) };
  m = word.match(/^volume (up|down)$/);
  if (m) return { act: "volume", change: m[1] === "up" ? 15 : -15 };
  // On the screen of the open app. Words in quotes are kept exactly.
  m = t.match(/^(?:tap|click|touch)(?: on)?:? +(?:the )?(?:spot )?at +(\d{1,3}) ?%?[ ,]+(\d{1,3}) ?%?$/i);
  if (m && Number(m[1]) <= 100 && Number(m[2]) <= 100) return { act: "tap", x: Number(m[1]) * 10, y: Number(m[2]) * 10 };
  m = t.match(/^(tap|click|touch|long[ -]?press|hold|wait (?:for|until))(?: on)?:? +(?:the )?(?:(id|label) )?["“]([^"”]+)["”](?: button)?(?: number (\d{1,2}))?$/i);
  if (m) {
    const act = /^wait/i.test(m[1]) ? "wait_for" : /^(?:long|hold)/i.test(m[1]) ? "long_press" : "tap";
    return { act, find: { [m[2]?.toLowerCase() === "id" ? "id" : m[2] ? "desc" : "text"]: m[3].trim(), ...(m[4] ? { nth: Math.max(0, Number(m[4]) - 1) } : {}) } };
  }
  m = t.match(/^(?:type|write|enter):? +["“]([\s\S]+)["”]$/i);
  if (m) return { act: "type", text: m[1].replace(/\\n/g, "\n") };
  m = word.match(/^swipe (up|down|left|right)$/);
  if (m) return { act: "swipe", dir: m[1] };
  m = word.match(/^(?:press|go) (?:the )?(back|home|enter|recents|notifications)(?: (?:key|button))?$/);
  if (m) return { act: "press", key: m[1] };
  m = t.match(/^(?:tap|click)(?: on)? +(?:the )?([^"“”,;]{1,40}?)(?: button)?$/i); // tap Pause
  if (m && !/ (?:then|and) /i.test(m[1])) return { act: "tap", find: { text: m[1].trim() } };
  let v = after(/^say:? +(.+)$/i);
  if (v) return { act: "say", text: v };
  v = after(/^wait:? +(?:for +)?(.+)$/i);
  if (v) { const s = seconds(v); return s === null ? null : { act: "wait", seconds: s }; }
  v = after(/^(?:search +)?youtube:? +(?:search +)?(?:for +)?(.+)$/i);
  if (v) return { act: "youtube", query: v };
  v = after(/^music:? +(.+)$/i);
  if (v) return { act: "play", query: v };
  v = after(/^directions:? +(?:to +)?(.+)$/i);
  if (v) return { act: "directions", to: v };
  v = after(/^open:? +(?:the +)?(.+)$/i);
  if (v) return { act: "open_app", app: v };
  v = after(/^(?:set +|start +)?(?:an? +)?(.+?) timer$/i);
  if (v) { const s = seconds(v); return s === null ? null : { act: "timer", seconds: s }; }
  v = after(/^(?:set +|start +)?(?:a +)?timer:? +(?:for +)?(.+)$/i);
  if (v) { const [, len, label] = v.match(/^(.+?)(?:,? +(?:called|named|label):? +["“]?([^"”]+)["”]?)?$/i)!; const s = seconds(len); return s === null ? null : { act: "timer", seconds: s, ...(label ? { label } : {}) }; }
  v = after(/^(?:set +)?(?:an +)?alarm:? +(?:for +|at +)?(.+)$/i);
  if (v) {
    const m = v.match(/^(\d{1,2}(?::\d{2})?(?: ?[ap]\.?m\.?(?![a-z]))?|noon|midday)(?:,? +(.+))?$/i), time = m && clock(m[1]), d = m?.[2] ? days(m[2]) : [];
    return time && d ? { act: "alarm", time, ...(d.length ? { days: d } : {}) } : null;
  }
  return null;
}

/** Lines → steps for readSteps, or what is wrong with which line. */
export function readScript(script: string): { steps: Raw[] } | { error: string } {
  const text = /\n/.test(script) ? script : script.replace(/\\n/g, "\n");
  // "a | b": some models put a bar where the line break goes.
  const lines: Line[] = text.split("\n").flatMap((l) => l.split(/ \| ?/).map((part, i) => (i ? " ".repeat(Math.max(0, l.search(/\S/))) + part.trim() : part))).map((l, i) => {
    const full = l.replace(/\t/g, "  ");
    // Tolerated in front of a line: "- ", "* ", "1. ", "2) ".
    return { n: i + 1, indent: full.search(/\S/), text: full.trim().replace(/^(?:[-*•]|\d+[.)])\s+/, "") };
  }).filter((l) => l.text && !/^```/.test(l.text));
  let at = 0;
  const fail = (l: Line, why: string): never => { throw new Error(`Line ${l.n} "${l.text.slice(0, 80)}": ${why}`); };
  const isElse = (l?: Line) => !!l && /^(?:otherwise|else)\b:?$/i.test(l.text);
  const isEnd = (l?: Line) => !!l && /^end(?: ?(?:repeat|if))?\.?$/i.test(l.text);

  /** The steps under `head`: the lines indented below it, or those up to "end". */
  const under = (head: Line): Raw[] => {
    const first = lines[at];
    if (first && first.indent > head.indent) {
      const out = block((l) => l.indent <= head.indent);
      return out.length ? out : fail(head, "nothing is under it");
    }
    let open = 1, closed = false;
    for (let i = at; i < lines.length && !closed; i++) {
      if (/^(?:repeat|if)\b/i.test(lines[i].text)) open++;
      else if (isEnd(lines[i]) && --open === 0) closed = true;
    }
    if (!closed) fail(head, "put the steps it covers on the next lines, each indented by two spaces");
    const out = block((l) => isEnd(l) || isElse(l));
    return out.length ? out : fail(head, "nothing is under it");
  };
  const block = (stop: (l: Line) => boolean): Raw[] => {
    const out: Raw[] = [];
    while (at < lines.length && !stop(lines[at])) {
      const l = lines[at++];
      let m = l.text.match(/^repeat:? +(\d+)(?: +times?)?:?$/i);
      if (m) {
        const steps = under(l);
        if (isEnd(lines[at]) && lines[at].indent >= l.indent) at++;
        out.push({ act: "repeat", times: Number(m[1]), steps });
        continue;
      }
      m = l.text.match(/^if:? +(.+?)(?: then)?:?$/i);
      if (m) {
        const w = when(m[1]) ?? fail(l, "not a condition I know");
        const then = under(l);
        const other = isElse(lines[at]) && lines[at].indent >= l.indent ? under(lines[at++]) : [];
        if (isEnd(lines[at]) && lines[at].indent >= l.indent) at++;
        out.push({ act: "if", when: w, then, else: other });
        continue;
      }
      if (isEnd(l) || isElse(l)) fail(l, "nothing above it is open");
      if (/^(?:call|text|message|sms|email)\b/i.test(l.text)) fail(l, "a program cannot call or message anyone; leave it out and tell the user");
      // "youtube lofi, wait 30 minutes" would all be one search.
      const more = l.text.match(/^(?!say\b|(?:type|write|tap|click|long press|hold|wait for)\b.*["“]).+?(?:,| then| and then|;) *(.+)$/i)?.[1];
      if (more && more.split(/, *| then |; */).some((p) => one(p.trim()))) fail(l, "one step per line");
      out.push(one(l.text) ?? fail(l, "not a step I know"));
    }
    return out;
  };
  try {
    const steps = block(() => false);
    return steps.length ? { steps } : { error: "There are no steps" };
  } catch (e) { return { error: (e as Error).message }; }
}
