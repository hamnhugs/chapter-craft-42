// A phone program as a model writes it: plain lines, one step each, with the
// steps of a repeat or an if indented under it (or closed with "end"). Even a
// small model writes this well, where nested JSON comes out empty.
//
// This only turns lines into the shape readSteps checks; it decides nothing. A
// line that is not exactly one of these is an error, never a guess.

import { durationsIn, timesIn } from "@/lib/phone/phoneWords";

type Raw = Record<string, unknown>;
interface Line { n: number; indent: number; text: string }

export const SCRIPT_EXAMPLE = "repeat 3 times\n  flashlight on\n  wait 0.5 seconds\n  flashlight off\n  wait 0.5 seconds";
export const SCRIPT_LINES =
  "youtube <what to search for>, screenshot, open <app>, directions to <place>, volume 20%, volume up, volume down, flashlight on, flashlight off, " +
  "play, pause, next, previous, forward, rewind, music <artist or song>, timer 30 minutes, alarm 07:30, alarm 07:30 weekdays, show alarms, say <words spoken aloud>, wait 30 seconds, " +
  "repeat 3 times, if <battery below 20, battery above 80, charging, not charging, playing, not playing, before 09:00, after 21:30, day monday friday>, otherwise";

const seconds = (s: string): number | null => {
  const all = [...s.matchAll(/(\d+(?:\.\d+)?|\.\d+)\s*(h|hours?|hrs?|m|minutes?|mins?|s|seconds?|secs?)\b/gi)];
  if (all.length) return all.reduce((t, m) => t + Number(m[1]) * ({ h: 3600, m: 60, s: 1 } as Record<string, number>)[m[2][0].toLowerCase()], 0);
  if (/^\d+(\.\d+)?$/.test(s.trim())) return Number(s); // "wait 5"
  const worded = durationsIn(s);
  return worded.length ? worded.reduce((a, b) => a + b, 0) : null;
};
const clock = (s: string): string | null => {
  const m = s.match(/\b(\d{1,2}):(\d{2})\s*(am|pm)?\b/i);
  if (m && !m[3]) return `${m[1]}:${m[2]}`;
  const t = timesIn(s)[0];
  return t?.sure ? `${t.hour}:${String(t.minute).padStart(2, "0")}` : null;
};
const days = (s: string): string[] => {
  const t = s.toLowerCase();
  if (/\b(every ?day|daily)\b/.test(t)) return ["every day"];
  if (/\bweekdays?\b/.test(t)) return ["weekdays"];
  const all = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"];
  return (t.match(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*/g) ?? []).map((d) => all.find((x) => x.startsWith(d.slice(0, 3)))!);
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
  const d = m ? days(m[1]) : [];
  return d.length ? { days: d } : null;
}

function one(t: string): Raw | null {
  const word = t.toLowerCase().replace(/[.:]+$/, "");
  const after = (re: RegExp) => { const m = t.match(re); return m?.[1].trim().replace(/^["“'](.*)["”']$/, "$1") || null; };
  if (/^(?:take (?:a )?)?screen ?shot$/.test(word)) return { act: "screenshot" };
  if (/^show (?:my )?alarms$/.test(word)) return { act: "show_alarms" };
  let m = word.match(/^(?:turn )?(?:the )?flash ?light (on|off)$/) ?? word.match(/^turn (on|off) (?:the )?flash ?light$/);
  if (m) return { act: "flashlight", on: m[1] === "on" };
  m = word.match(/^(?:media )?(play|pause|next|previous|forward|rewind)$/);
  if (m) return { act: "media", do: m[1] };
  m = word.match(/^(?:set )?(?:the )?volume (?:to )?(\d+) ?(?:%|percent)?$/);
  if (m) return { act: "volume", percent: Number(m[1]) };
  m = word.match(/^volume (up|down)$/);
  if (m) return { act: "volume", change: m[1] === "up" ? 15 : -15 };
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
  if (v) { const s = seconds(v), label = v.match(/\b(?:called|named|label) +["“]?([^"”]+)/i)?.[1]; return s === null ? null : { act: "timer", seconds: s, ...(label ? { label } : {}) }; }
  v = after(/^(?:set +)?(?:an +)?alarm:? +(?:for +|at +)?(.+)$/i);
  if (v) { const time = clock(v), d = days(v); return time ? { act: "alarm", time, ...(d.length ? { days: d } : {}) } : null; }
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
      out.push(one(l.text) ?? fail(l, "not a step I know"));
    }
    return out;
  };
  try {
    const steps = block(() => false);
    return steps.length ? { steps } : { error: "There are no steps" };
  } catch (e) { return { error: (e as Error).message }; }
}
