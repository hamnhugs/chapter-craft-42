import React, { useCallback, useEffect, useMemo, useState } from "react";
import LivingReply, { ReplyAside, YourSticker } from "@/components/expression/LivingReply";
import { readLines } from "@/lib/expression/crew";
import { parseFlick } from "@/lib/expression/flick";
import { oneEmoji, parseDirection } from "@/lib/expression/score";
import { performances } from "@/lib/expression/store";
import { warmVoices } from "@/lib/expression/voices";
import { THEMES, type ThemeId } from "@/lib/themes";
import { useTheme } from "@/context/ThemeContext";

/**
 * BUBBLE LAB — dev only. `#/arena-lab?bubbles`
 *
 * Real scores written by the real crew (docs/living-bubbles/films.json), played
 * as Chat plays them: words streaming in bursts, the Letterer, the Director and
 * the Animator answering when they usually do. `?theme=`, `&scene=`, `&w=`,
 * `&still` on the address; `window.bubbleLab.play(n)` from a script.
 */
export interface LabScene { asked: string; reply: string; direction: Record<string, unknown> & { react?: string }; lettering: unknown[]; flick?: unknown }
const files = import.meta.glob<{ default: LabScene[] }>("../../docs/living-bubbles/{films,lab}.json");

const BubbleLab: React.FC = () => {
  const { themeId, setThemeId } = useTheme();
  const q = useMemo(() => new URLSearchParams(window.location.search), []);
  const [scenes, setScenes] = useState<LabScene[]>([]);
  const [run, setRun] = useState({ n: Number(q.get("scene") ?? 0), key: 0 });
  const [text, setText] = useState(""), [writing, setWriting] = useState(false);
  const still = q.has("still");
  const id = `lab-${run.n}-${run.key}`, scene = scenes[run.n];

  useEffect(() => {
    warmVoices();
    const t = q.get("theme") as ThemeId | null;
    if (t && THEMES.some((x) => x.id === t)) setThemeId(t);
    void Promise.all(Object.keys(files).sort().map((k) => files[k]())).then((m) => setScenes(m.flatMap((x) => x.default)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const play = useCallback((n: number) => setRun((r) => ({ n, key: r.key + 1 })), []);
  useEffect(() => { Object.assign(window, { bubbleLab: { play, count: scenes.length } }); }, [play, scenes.length]);

  useEffect(() => {
    if (!scene) return;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, f: () => void) => { timers.push(setTimeout(f, still ? 0 : ms)); };
    const words = readLines(scene.lettering.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n"), true);
    const react = oneEmoji(scene.direction.react);
    if (still) {
      performances.set(id, { direction: parseDirection(scene.direction), words, flick: parseFlick(scene.flick) });
      if (react) performances.set(`${id}-you`, { react });
      setText(scene.reply); setWriting(false);
      return;
    }
    setText(""); setWriting(true);
    performances.set(id, { live: true });
    let t = 350, i = 0;
    while (i < scene.reply.length) { i = Math.min(scene.reply.length, i + 12 + Math.round(Math.random() * 46)); const upTo = i; at(t, () => setText(scene.reply.slice(0, upTo))); t += 50 + Math.random() * 190; }
    at(t, () => setWriting(false));
    at(1250, () => performances.set(id, { words: words.slice(0, 2) }));
    at(1700, () => performances.set(id, { words }));
    at(2100, () => { performances.set(id, { direction: parseDirection(scene.direction), drawing: !!scene.flick }); if (react) performances.set(`${id}-you`, { react, live: true }); });
    if (scene.flick) at(4600, () => performances.set(id, { flick: parseFlick(scene.flick), drawing: false }));
    return () => timers.forEach(clearTimeout);
  }, [scene, id, still]);

  const btn = "px-2.5 py-1 rounded-md border border-border text-xs bg-card";
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <div className="flex flex-wrap gap-1.5 p-2 border-b border-border" data-lab-bar>
        {THEMES.map((t) => <button key={t.id} className={btn} aria-pressed={t.id === themeId} onClick={() => setThemeId(t.id)}>{t.name}</button>)}
        {scenes.map((s, n) => <button key={n} className={btn} onClick={() => play(n)}>{n + 1}. {s.asked.slice(0, 22)}</button>)}
      </div>
      <div data-chat-log className="flex-1 overflow-auto px-4 sm:px-8 py-8 space-y-6 w-full mx-auto" style={{ maxWidth: Number(q.get("w") ?? 760) }}>
        {scene && (
          <React.Fragment key={id}>
            <div className="ml-auto max-w-[85%] w-fit">
              <div className="relative message-bubble-user bg-primary-container text-on-primary-container p-5 shadow-sm leading-relaxed">
                <p className="whitespace-pre-wrap font-medium">{scene.asked}</p><YourSticker id={`${id}-you`} />
              </div>
            </div>
            <div className="max-w-[85%] w-fit">
              {text && <div className="relative max-w-full min-w-0 [overflow-wrap:anywhere] message-bubble-ai bg-surface-container-high text-foreground border-l-2 border-primary-container/20 p-5 shadow-sm leading-relaxed">
                <LivingReply id={id} text={text} writing={writing} restored={still} split={(s) => [{ key: "t", text: s }]} />
              </div>}
              <ReplyAside id={id} />
            </div>
          </React.Fragment>
        )}
      </div>
    </div>
  );
};
export default BubbleLab;
