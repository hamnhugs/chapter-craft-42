import React, { useEffect, useMemo, useRef, useState } from "react";
import ThemedWorm from "@/components/ThemedWorm";
import type { BookWormHandle } from "@/components/BookWorm";
import type { Mood } from "@/lib/sprite/wormAnimator";
import { seeded } from "@/lib/sprite/wormFx";
import { THEMES, type ThemeId } from "@/lib/themes";
import { useTheme } from "@/context/ThemeContext";

/**
 * WORM LAB — dev only. `#/arena-lab?worm`
 *
 * The worm in the room it is standing in, big enough to judge and at the size
 * it ships, with every mood and beat on a button.
 *
 * For stills (headless browsers do not drive requestAnimationFrame) a scene
 * can be scripted on the query string and is run synchronously:
 *
 *   ?theme=aurora&seq=idle@1,speak@3      idle for 1 s, then 3 s of speech
 *   ?seq=think@4,cheer@0.4                moods are `mood@seconds`
 *   ?seq=sleep@2,pet,idle@0.5             a bare word is a beat: pet pop nod clause topic glint
 *   &size=260                             the big worm's width
 *   &wormfx=<state>                       pins an effect's own state, see each effect
 */

const MOODS: Mood[] = ["sleep", "idle", "watch", "listen", "think", "read", "speak", "cheer", "oops"];
const BEATS = ["pet", "pop", "nod", "clause", "topic", "glint"] as const;
type Beat = (typeof BEATS)[number];

/** The reel's stand-in for speech: syllables in phrases, each its own loudness. */
function speech(t: number): { level: number; wide: number } {
  const phrase = t % 1.9 < 1.45 ? 1 : 0;
  const syl = Math.pow(Math.max(0, Math.sin(t * Math.PI * 4.5)), 1.6);
  const loud = 0.55 + 0.45 * Math.sin(t * 7.3 + 1) * Math.sin(t * 2.1);
  return { level: phrase * syl * loud, wide: Math.sin(t * 3.7) };
}

const fire = (w: BookWormHandle | null, b: Beat) => {
  if (!w) return;
  if (b === "pet") w.pet();
  else if (b === "pop") w.pop(1);
  else if (b === "nod") w.nod(1);
  else if (b === "clause") w.clause();
  else if (b === "topic") w.topicChange();
  else w.glint();
};

// A scripted scene owns the clock: with `?seq=` nothing may advance the worm
// except the script, or a still would show the scene plus however many frames
// the browser happened to run before the shutter.
if (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("seq")) {
  window.requestAnimationFrame = () => 0;
}

const WormLab: React.FC = () => {
  const q = useMemo(() => new URLSearchParams(window.location.search), []);
  const { themeId, setThemeId } = useTheme();
  const [mood, setMood] = useState<Mood>("idle");
  const big = useRef<BookWormHandle>(null);
  const small = useRef<BookWormHandle>(null);
  const size = Number(q.get("size") ?? 230);

  // A voice on a clock the lab owns, so a scripted scene replays exactly.
  const clocks = useRef([0, 0]);
  const voices = useMemo(
    () => [0, 1].map((i) => () => speech((clocks.current[i] += 1 / 60))),
    [],
  );
  const rngs = useMemo(() => [seeded(11), seeded(12)], []);

  useEffect(() => {
    const t = q.get("theme") as ThemeId | null;
    if (t && THEMES.some((x) => x.id === t) && t !== themeId) setThemeId(t);
  }, [q, themeId, setThemeId]);

  // --- the scripted scene ---------------------------------------------------
  const steps = useMemo(() => (q.get("seq") ?? "").split(",").filter(Boolean), [q]);
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(steps.length === 0);
  const [ready, setReady] = useState(false);
  // The effect is a lazy chunk: the scene waits until both worms have theirs.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.querySelectorAll('[data-worm][data-worm-fx="on"]').length >= 2) {
        clearInterval(id);
        setReady(true);
      }
    }, 50);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!ready || done) return;
    const step = steps[at];
    if (step === undefined) {
      setDone(true);
      return;
    }
    const [name, secs] = step.split("@");
    if ((BEATS as readonly string[]).includes(name)) {
      fire(big.current, name as Beat);
      fire(small.current, name as Beat);
      setAt(at + 1);
      return;
    }
    if (name !== mood) {
      setMood(name as Mood);
      return; // comes back round once the mood has reached the worm
    }
    const ms = Number(secs ?? 1) * 1000;
    big.current?.advance(ms);
    small.current?.advance(ms);
    setAt(at + 1);
  }, [ready, done, at, steps, mood]);

  const btn = "px-2.5 py-1 rounded-md border border-border text-xs text-foreground bg-card hover:bg-muted";
  return (
    <div className="min-h-screen bg-background text-foreground p-4 flex flex-col gap-4" data-worm-lab={done ? "done" : "running"}>
      <div className="flex flex-wrap gap-1.5">
        {THEMES.map((t) => (
          <button key={t.id} className={btn} style={t.id === themeId ? { outline: "2px solid hsl(var(--ring))" } : undefined} onClick={() => setThemeId(t.id)}>
            {t.name}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {MOODS.map((m) => (
          <button key={m} className={btn} style={m === mood ? { outline: "2px solid hsl(var(--primary))" } : undefined} onClick={() => setMood(m)}>
            {m}
          </button>
        ))}
        <span className="w-3" />
        {BEATS.map((b) => (
          <button key={b} className={btn} onClick={() => { fire(big.current, b); fire(small.current, b); }}>
            {b}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-end gap-6">
        {/* Big, to judge the drawing. */}
        <div className="relative rounded-xl border border-border bg-background overflow-hidden" style={{ width: size * 2.0, height: size * 1.85 }} data-worm-stage="big">
          <div className="absolute bottom-0 right-1">
            <ThemedWorm ref={big} mood={mood} voiceSource={voices[0]} onPet={() => {}} size={size} fxRng={rngs[0]} />
          </div>
        </div>
        {/* As it ships: 64 px, docked in the corner of a transcript. */}
        <div className="relative rounded-xl border border-border bg-background overflow-hidden" style={{ width: 300, height: 240 }} data-worm-stage="small">
          <div className="p-4 space-y-3 text-sm">
            <div className="message-bubble-assistant rounded-2xl px-3 py-2 bg-card max-w-[85%]">The chapter turns on one idea: attention is the scarce thing.</div>
            <div className="rounded-2xl px-3 py-2 bg-muted ml-auto max-w-[70%]">Say more about that.</div>
            <div className="rounded-2xl px-3 py-2 bg-card max-w-[85%]">Every page you read is a page you chose over another.</div>
          </div>
          <div className="absolute bottom-0 right-1">
            <ThemedWorm ref={small} mood={mood} voiceSource={voices[1]} onPet={() => {}} size={64} fxRng={rngs[1]} />
          </div>
        </div>
      </div>
    </div>
  );
};

export default WormLab;
