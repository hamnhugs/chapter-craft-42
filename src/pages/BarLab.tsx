import React, { useEffect, useMemo, useRef, useState } from "react";
import ThemedWorm from "@/components/ThemedWorm";
import LivingBar from "@/components/LivingBar";
import type { BookWormHandle } from "@/components/BookWorm";
import type { Mood } from "@/lib/sprite/wormAnimator";
import type { Fullness } from "@/lib/contextMeter";
import { WormBridge } from "@/lib/bar/barFx";
import { THEMES, type ThemeId } from "@/lib/themes";
import { useTheme } from "@/context/ThemeContext";
import "@/styles/context-meter.css";

/**
 * BAR LAB — dev only. `#/arena-lab?bars`
 *
 * Each theme's living bar with the worm on it, at the size it ships, with every
 * mood, beat and change of level on a button. `window.barLab` does the same from
 * a script (docs/living-bars/film.mjs).
 */
const MOODS: Mood[] = ["sleep", "idle", "listen", "think", "speak", "cheer", "oops"];
const BEATS = ["pet", "pop", "nod", "clause", "topic", "glint"] as const;
const LEFTS = [1, 0.75, 0.35, 0.1, 0.02];

function speech(t: number) {
  const phrase = t % 1.9 < 1.45 ? 1 : 0;
  const syl = Math.pow(Math.max(0, Math.sin(t * Math.PI * 4.5)), 1.6);
  return { level: phrase * syl * (0.55 + 0.45 * Math.sin(t * 7.3 + 1) * Math.sin(t * 2.1)), wide: Math.sin(t * 3.7) };
}

const BarLab: React.FC = () => {
  const { themeId, setThemeId } = useTheme();
  const q = useMemo(() => new URLSearchParams(window.location.search), []);
  const [mood, setMood] = useState<Mood>("idle");
  const [left, setLeft] = useState(Number(q.get("left") ?? 0.75));
  const [calm, setCalm] = useState(q.has("calm"));
  const [bridge] = useState(() => new WormBridge());
  const worm = useRef<BookWormHandle>(null);
  const voice = useMemo(() => () => speech(performance.now() / 1000), []);
  const level: Fullness = left < 0.15 ? "nearly-full" : left < 0.4 ? "filling" : "roomy";
  const beat = (b: (typeof BEATS)[number]) => {
    const w = worm.current;
    if (b === "topic") w?.topicChange(); else if (b === "clause") w?.clause(); else if (b === "pet") w?.pet(); else if (b === "glint") w?.glint(); else w?.[b](1);
  };
  useEffect(() => {
    const t = q.get("theme") as ThemeId | null;
    if (t && THEMES.some((x) => x.id === t)) setThemeId(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { Object.assign(window, { barLab: { mood: setMood, left: setLeft, beat, calm: setCalm } }); }, []);

  const btn = "px-2.5 py-1 rounded-md border border-border text-xs bg-card";
  return (
    <div className="min-h-screen bg-background text-foreground p-3 flex flex-col gap-3">
      <div className="w-full" style={{ maxWidth: Number(q.get("w") ?? 366) }} data-bar-stage>
        <div className="relative h-32 overflow-hidden" data-worm-stand>
          <div className="absolute inset-x-0 bottom-0 flex justify-end pointer-events-none">
            <ThemedWorm ref={worm} mood={mood} voiceSource={voice} onPet={() => {}} calm={calm} onFrame={bridge.frame} onBeat={bridge.beat} size={64} className="w-[52px] h-auto" />
          </div>
        </div>
        <button type="button" className="cc-ctx w-full" data-level={level} data-context-meter>
          <span className="cc-ctx-text"><b>{Math.round(left * 100)}% left</b><span>45 sent</span><span>2 h 10 m</span></span>
          <span className="cc-ctx-track" aria-hidden>
            <span className="cc-ctx-plain"><span className="cc-ctx-fill" style={{ transform: `scaleX(${left})` }} /></span>
            <LivingBar theme={themeId} left={left} level={level} bridge={bridge} worm={worm} calm={calm} />
          </span>
        </button>
        <div className="h-3" />
      </div>
      <div className="flex flex-wrap gap-1.5">{THEMES.map((t) => <button key={t.id} className={btn} onClick={() => setThemeId(t.id)}>{t.name}</button>)}</div>
      <div className="flex flex-wrap gap-1.5">{MOODS.map((m) => <button key={m} className={btn} aria-pressed={m === mood} onClick={() => setMood(m)}>{m}</button>)}</div>
      <div className="flex flex-wrap gap-1.5">{BEATS.map((b) => <button key={b} className={btn} onClick={() => beat(b)}>{b}</button>)}</div>
      <div className="flex flex-wrap gap-1.5">{LEFTS.map((l) => <button key={l} className={btn} onClick={() => setLeft(l)}>{l * 100}%</button>)}<button className={btn} onClick={() => setCalm(!calm)}>{calm ? "lively" : "calm"}</button></div>
    </div>
  );
};
export default BarLab;
