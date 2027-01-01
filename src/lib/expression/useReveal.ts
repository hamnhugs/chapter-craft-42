import { useEffect, useRef, useState } from "react";

/**
 * Words come up at the speed of a voice in a hurry, not in the lumps the
 * network delivers. Providers send text in bursts; shown as it lands, a reply
 * stutters. Here it runs a little behind, whole words at a time, faster the
 * further behind it is, and never more than about half a second late.
 *
 * `holds` are beats: places where Bookworm stops for a breath. Only kept while
 * the text around them is still coming, never to make a finished reply wait.
 */
export interface Hold { at: number; ms: number }
const TICK = 40;

export function nextCut(text: string, from: number, want: number): number {
  if (want >= text.length) return text.length;
  let i = Math.max(from, want);
  // To the end of the word, so a word never arrives in two halves.
  while (i < text.length && !/\s/.test(text[i])) { i++; if (i - want > 40) break; }
  return i;
}

export function useReveal(text: string, writing: boolean, on: boolean, holds: Hold[], already = 0): { shown: string; arriving: boolean } {
  const [cut, setCut] = useState(() => (on && writing ? Math.min(already, text.length) : text.length));
  const started = useRef(on && writing);
  const live = useRef({ text, writing, holds });
  live.current = { text, writing, holds };
  const at = useRef(cut), speed = useRef(60), rest = useRef(0), used = useRef(new Set<number>());
  const [fading, setFading] = useState(started.current);
  if (on && writing) started.current = true;
  const running = on && started.current;

  useEffect(() => {
    // Turned off half way (Calm, Off): everything there is, at once.
    if (!running) { at.current = live.current.text.length; setCut(at.current); setFading(false); return; }
    setFading(true);
    let last = performance.now(), quiet = 0, endRate = 0;
    const t = setInterval(() => {
      const { text: full, writing: more, holds: hs } = live.current;
      const now = performance.now(), dt = Math.min(0.12, (now - last) / 1000);
      last = now;
      // The reply was shortened or rewritten under us: stand where it ends.
      if (at.current > full.length) { at.current = full.length; setCut(at.current); }
      const behind = full.length - at.current;
      if (behind <= 0) {
        if (!more && (quiet += dt) > 0.5) { clearInterval(t); setFading(false); started.current = false; }
        return;
      }
      quiet = 0;
      if (document.hidden) { at.current = full.length; setCut(at.current); return; }
      if (now < rest.current) return;
      // All of it is here: whatever is left is out in little over half a second.
      if (!more && !endRate) endRate = Math.max(110, behind / 0.55);
      if (endRate && !more) speed.current = Math.max(speed.current, endRate);
      else speed.current += (Math.max(46, behind / 0.5) - speed.current) * 0.3;
      let to = nextCut(full, at.current, Math.round(at.current + speed.current * dt));
      const hold = hs.find((h) => h.at >= at.current && h.at < to && !used.current.has(h.at));
      if (hold && hold.at > at.current) to = hold.at;
      else if (hold) { used.current.add(hold.at); rest.current = now + Math.min(700, hold.ms); return; }
      if (to > at.current) { at.current = to; setCut(to); }
    }, TICK);
    return () => clearInterval(t);
  }, [running]);

  return on && (running || fading) ? { shown: text.slice(0, cut), arriving: true } : { shown: text, arriving: false };
}
