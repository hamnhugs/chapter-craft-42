import React, { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Components } from "react-markdown";
import { ChatMarkdown, RichMarkdown } from "@/components/rich/RichMarkdown";
import { fromTheLine, planAct, planMove, WIND_UP, type Plan } from "@/lib/expression/acts";
import { Conductor } from "@/lib/expression/conductor";
import { readable, themeInk } from "@/lib/expression/palette";
import type { WordAct } from "@/lib/expression/score";
import { rehypeStageWords } from "@/lib/expression/stageWords";
import { loadVoice, VOICE_FACE, voiceReady } from "@/lib/expression/voices";
import { useTheme } from "@/context/ThemeContext";

/**
 * The reply's words, on stage. Same Markdown as ever, with the phrases the
 * Letterer picked wrapped so they can be dressed and moved.
 *
 * At rest an acted word is ordinary text in a styled span: it can be selected,
 * copied and read out like any other. Letters are taken apart only for the
 * second or so that they move, and put back together afterwards.
 */
interface Stage { words: WordAct[]; conductor: Conductor; move: boolean; energy: number; ground: { l: number; c: number; h: number } | null }
const StageCtx = createContext<Stage | null>(null);

const wordsOf = (s: string) => s.split(/(\s+)/).filter(Boolean);
/** Letters as people count them. Joined and marked scripts (Arabic, Hindi...),
 *  flags and family emoji fall apart when split: those move as whole words. */
const WHOLE = /[\p{M}\u200d\u{1F1E6}-\u{1F1FF}\p{Emoji_Modifier}]|[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Mongolian}]/u;
/** More than this and letters would be confetti: move the words instead. */
const MAX_LETTERS = 34;

const ActedWord: React.FC<{ act: WordAct; children: string }> = ({ act, children }) => {
  const stage = useContext(StageCtx)!;
  const stageNow = useRef(stage);
  stageNow.current = stage;
  const ref = useRef<HTMLSpanElement>(null);
  const [acting, setActing] = useState(0);
  const [face, setFace] = useState(() => voiceReady(act.voice));
  const { themeId, face: light } = useTheme();
  const plan = useRef<Plan | null>(null), born = useRef(performance.now());
  const text = String(children), key = `${act.say}#${act.nth}#${text}`;
  // A mark draws itself once, however often React rebuilds the word.
  const [draws] = useState(() => stage.move && !stage.conductor.played.has(`mark ${key}`));
  useEffect(() => { const t = setTimeout(() => stageNow.current.conductor.played.add(`mark ${key}`), 950); return () => clearTimeout(t); }, [key]);
  const by = act.by === "all" ? "all" : act.by === "word" || WHOLE.test(text) || Array.from(text).length > MAX_LETTERS ? "word" : "letter";
  const pieces = useMemo(() => wordsOf(text).map((w) => (/^\s+$/.test(w) ? w : by === "letter" ? Array.from(w) : [w])), [text, by]);
  const count = by === "all" ? 1 : pieces.reduce((n, p) => n + (typeof p === "string" ? 0 : p.length), 0);

  useEffect(() => {
    let on = true;
    if (!face) void loadVoice(act.voice).then((ok) => { if (on && ok && (!stage.conductor.live || performance.now() - born.current < 1400)) setFace(true); });
    return () => { on = false; };
    // A typeface that turns up later than this would move lines already being read.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act.voice, face]);

  const moves = stage.move && (!!act.act || !!act.move);
  useEffect(() => {
    const el = ref.current;
    if (!el || !moves) return;
    return stage.conductor.add({
      el, text, key, done: false,
      play: () => {
        plan.current = act.move ? planMove(act.move, count, act.ms) : planAct(act.act!, count, stageNow.current.energy, act.ms);
        setActing((n) => n + 1);
        return plan.current.ms;
      },
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves, text, count]);

  useLayoutEffect(() => {
    const el = ref.current, p = plan.current;
    if (!acting || !el || !p) return;
    const parts = by === "all" ? [el] : Array.from(el.querySelectorAll<HTMLElement>("[data-l]"));
    const fresh = !stageNow.current.conductor.read(text);
    // Waiting its turn, a letter nobody has read yet stays away; one that is
    // already on the page stays put, then winds up and goes.
    const running = parts.map((n, i) => { const k = fresh ? p.part(i) : fromTheLine(p.part(i)); return n.animate(k.frames, { duration: k.ms, delay: k.delay, easing: k.easing, fill: fresh ? "backwards" : "none" }); });
    const hit = p.hit ? setTimeout(() => stageNow.current.conductor.hit(el, p.hit!.force), p.hit.at + (fresh ? 0 : WIND_UP)) : null;
    const end = setTimeout(() => setActing(0), p.ms + WIND_UP + 60);
    return () => { running.forEach((a) => a.cancel()); clearTimeout(end); if (hit) clearTimeout(hit); };
  }, [acting, by]);

  const style = useMemo((): React.CSSProperties => {
    const ink = themeInk(), ground = stage.ground ?? ink.bubbleBg;
    const c1 = readable(act.color, ground, ink), c2 = act.color2 ? readable(act.color2, ground, ink) : null;
    const v = face && act.voice !== "plain" ? VOICE_FACE[act.voice] : null;
    const size = Math.min(1.9, act.size) * (v ? v.k : 1);
    return {
      // Letters lifted out of a gradient would be holes: one colour while moving.
      ...(c1 && c2 && !(acting && by !== "all") ? { backgroundImage: `linear-gradient(95deg, ${c1}, ${c2})`, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" } : c1 ? { color: c1 } : null),
      ...(v ? { fontFamily: `"${v.family}", ${v.fallback}`, fontWeight: v.weight } : act.weight ? { fontWeight: act.weight } : null),
      ...(size !== 1 ? { fontSize: `${Math.round(size * 100) / 100}em`, lineHeight: 1 } : null),
      ...(act.italic ? { fontStyle: "italic" } : null),
      ...(act.space ? { letterSpacing: `${act.space}em` } : null),
      ["--xw-mark" as string]: c1 ?? "currentColor",
    };
    // The theme decides the colours: dress again when it changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [act, face, stage.ground, themeId, light, !!acting, by]);

  return (
    <span ref={ref} className="xw" data-mark={act.mark ?? undefined} data-whole={by === "all" ? "" : undefined} data-drawn={draws ? "" : undefined} style={style}>
      {acting && by !== "all" ? (
        <>
          <span className="xw-read">{text}</span>
          <span aria-hidden>
            {pieces.map((p, i) => typeof p === "string" ? p : <span key={i} className="xw-word">{p.map((l, j) => <span key={j} data-l className="xw-l">{l}</span>)}</span>)}
          </span>
        </>
      ) : text}
      {(act.mark === "sparkle" || act.mark === "rays" || act.mark === "circle") && <MarkArt kind={act.mark} />}
    </span>
  );
};

const MarkArt: React.FC<{ kind: "sparkle" | "rays" | "circle" }> = ({ kind }) => (
  <svg className="xw-art" data-kind={kind} viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden focusable="false">
    {kind === "circle" && <path pathLength={1} d="M12 24C8 8 40 2 62 4s36 8 33 19-34 15-58 13S2 27 10 14" />}
    {kind === "rays" && <path pathLength={1} d="M50 1v-9M28 2l-5-8M72 2l5-8M8 7L1 0M92 7l7-7" />}
    {kind === "sparkle" && <path pathLength={1} d="M97-9c1 7 2 8 6 9-4 1-5 2-6 9-1-7-2-8-6-9 4-1 5-2 6-9zM2 26c1 5 1 6 4 7-3 1-3 2-4 7-1-5-1-6-4-7 3-1 3-2 4-7z" />}
  </svg>
);

const spanOf: Components["span"] = ({ node: _n, children, ...rest }) => {
  const r = rest as Record<string, unknown>;
  return <StagedSpan actIndex={r["data-act"] as string | undefined} arrive={r["data-arrive"] !== undefined} rest={rest}>{children}</StagedSpan>;
};
const StagedSpan: React.FC<{ actIndex?: string; arrive: boolean; rest: object; children?: React.ReactNode }> = ({ actIndex, arrive, rest, children }) => {
  const stage = useContext(StageCtx);
  const act = actIndex !== undefined ? stage?.words[Number(actIndex)] : undefined;
  const text = typeof children === "string" ? children : Array.isArray(children) && children.every((c) => typeof c === "string") ? children.join("") : null;
  if (act && text !== null) return <ActedWord act={act}>{text}</ActedWord>;
  if (arrive) return <span className="xw-in">{children}</span>;
  return <span {...rest}>{children}</span>;
};
const STAGED: Components = { span: spanOf };

export const StagedMarkdown: React.FC<{ children: string; words: WordAct[]; conductor: Conductor; arriving: boolean; move: boolean; energy: number; ground: Stage["ground"] }> = ({ children, words, conductor, arriving, move, energy, ground }) => {
  const stage = useMemo<Stage>(() => ({ words, conductor, move, energy, ground }), [words, conductor, move, energy, ground]);
  const plugins = useMemo(() => (words.length || arriving ? [[rehypeStageWords, { words, arriving }]] : undefined), [words, arriving]);
  if (!plugins) return <ChatMarkdown>{children}</ChatMarkdown>;
  return (
    <StageCtx.Provider value={stage}>
      <RichMarkdown className="cc-rich-chat" extraRehype={plugins as never} extraComponents={STAGED}>{children}</RichMarkdown>
    </StageCtx.Provider>
  );
};

/** Whatever goes wrong in the show, the reply is still there. */
export class PlainIfBroken extends React.Component<{ plain: React.ReactNode; children: React.ReactNode }, { broken: boolean }> {
  state = { broken: false };
  static getDerivedStateFromError() { return { broken: true }; }
  componentDidCatch(e: unknown) { console.warn("[expression] back to plain:", e); }
  render() { return this.state.broken ? this.props.plain : this.props.children; }
}
