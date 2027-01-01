import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Flick } from "@/lib/expression/flick";
import { paintFlick } from "@/lib/expression/flickPaint";
import { themeInk } from "@/lib/expression/palette";
import { useTheme } from "@/context/ThemeContext";

/**
 * Bookworm's pop-up screen. It flips open under the words, runs its film twice
 * and stops on the last picture; a tap runs it again. Twice is not a taste:
 * motion that starts by itself and lasts past five seconds beside text has to
 * be stoppable (WCAG 2.2.2), and a film that has made its joke is done.
 *
 * Drawn 30 times a second from a timer, not requestAnimationFrame: a frame
 * callback that never stops makes the browser re-style every other animation
 * on the page each frame (measured: 0.06 ms → 34 ms for 300 words).
 */
const IRIS_MS = 380;

const FlickScreen: React.FC<{ flick: Flick; play: boolean }> = ({ flick, play }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);
  const [running, setRunning] = useState(false);
  const { themeId, face } = useTheme();
  const rest = flick.ms - 30;

  const paint = useCallback((ms: number, open = 1, still = false) => {
    const c = canvas.current, ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    const k = Math.min(2, window.devicePixelRatio || 1), w = Math.round(c.clientWidth * k), h = Math.round(c.clientHeight * k);
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    try { paintFlick(ctx, w, h, flick, ms, themeInk().film, { open, still }); } catch (e) { console.warn("[expression] film stopped:", e); stop(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flick]);

  const stop = useCallback(() => { if (timer.current) clearInterval(timer.current); timer.current = null; setRunning(false); }, []);
  const run = useCallback((rounds: number) => {
    stop();
    let at = 0, last = performance.now(), skip = 0;
    setRunning(true);
    timer.current = setInterval(() => {
      const now = performance.now();
      // Away or scrolled off: the film waits where it is.
      const gone = document.hidden || !seen(canvas.current);
      if (!gone) at += Math.min(80, now - last);
      last = now;
      if (gone) return;
      if (at >= flick.ms * rounds) { stop(); paint(rest); return; }
      // A slow phone gets fewer pictures a second, not a slow app. The lines
      // only wobble eight times a second anyway.
      if (skip > 0) { skip--; return; }
      paint(at % flick.ms, at < IRIS_MS ? at / IRIS_MS : 1);
      const cost = performance.now() - now;
      if (cost > 9) skip = cost > 22 ? 2 : 1;
    }, 33);
  }, [flick, paint, rest, stop]);

  useEffect(() => {
    if (play) { const t = setTimeout(() => run(2), 260); return () => { clearTimeout(t); stop(); }; }
    paint(rest);
    return stop;
  }, [play, run, stop, paint, rest]);
  useEffect(() => { if (!timer.current) { const t = setTimeout(() => paint(rest), 80); return () => clearTimeout(t); } }, [themeId, face, paint, rest]);

  return (
    <button type="button" className="lb-screen" data-open={play ? "now" : "was"} onClick={(e) => { e.stopPropagation(); if (running) { stop(); paint(rest); } else run(1); }}
      aria-label={`${running ? "Stop" : "Play"} Bookworm's cartoon: ${flick.title}`}>
      <canvas ref={canvas} aria-hidden />
      <span className="lb-screen-title" aria-hidden><span className="material-symbols-outlined">{running ? "stop" : "replay"}</span>{flick.title}</span>
    </button>
  );
};
const seen = (c: HTMLCanvasElement | null) => { if (!c) return false; const r = c.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; };
export default FlickScreen;
