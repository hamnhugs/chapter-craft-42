import React, { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ChatMarkdown } from "@/components/rich/RichMarkdown";
import BubbleSkin, { PLAIN_BODY, type SkinHandle } from "./BubbleSkin";
import Sticker from "./Sticker";
import { PlainIfBroken, StagedMarkdown } from "./StagedWords";
import { clipById } from "@/lib/expression/clips";
import { Conductor } from "@/lib/expression/conductor";
import { readable, themeInk } from "@/lib/expression/palette";
import { oneFeel } from "@/lib/expression/reflex";
import { findPhrase } from "@/lib/expression/stageWords";
import { spokenCue, stageMemory, useExpressionLevel, usePerformance } from "@/lib/expression/store";
import { loadVoice } from "@/lib/expression/voices";
import { useReveal, type Hold } from "@/lib/expression/useReveal";
import { useTheme } from "@/context/ThemeContext";
import "@/styles/expression.css";

const FlickScreen = React.lazy(() => import("./FlickScreen"));
const ClipScreen = React.lazy(() => import("./ClipScreen"));

/**
 * One reply, performed: its words, its bubble, its sticker and its film.
 * docs/living-bubbles/README.md says who decides what.
 *
 * `split` cuts the text round the book pictures the reply placed, as Chat
 * always has; each stretch of words in between is staged.
 */
export type Segment = { key: string; text: string } | { key: string; node: React.ReactNode };
interface Props { id: string | undefined; text: string; writing: boolean; restored: boolean; split: (shown: string) => Segment[]; /** The bubble got this much taller. */ onGrow?: (px: number) => void }

const LivingReply: React.FC<Props> = (p) => {
  const level = useExpressionLevel();
  const plain = <Prose>{p.split(p.text).map((s) => ("node" in s ? <React.Fragment key={s.key}>{s.node}</React.Fragment> : <ChatMarkdown key={s.key}>{s.text}</ChatMarkdown>))}</Prose>;
  if (level === "off") return plain;
  return <PlainIfBroken plain={plain}><Performed {...p} moves={level === "full"} /></PlainIfBroken>;
};
const Prose: React.FC<{ children: React.ReactNode }> = ({ children }) => <div className="prose prose-sm prose-invert max-w-none">{children}</div>;

const Performed: React.FC<Props & { moves: boolean }> = ({ id, text, writing, restored, split, onGrow, moves }) => {
  const show = usePerformance(id);
  // Live means it happened in front of you: scrolling back to an old reply, or
  // coming back to the tab, must not set everything off again.
  const [live] = useState(!restored && (writing || show.live));
  const [conductor] = useState(() => new Conductor(live && moves, stageMemory(id).played));
  conductor.live = live && moves;
  const box = useRef<HTMLDivElement>(null), skin = useRef<SkinHandle>(null);
  const { themeId, face } = useTheme();

  const holds = useMemo<Hold[]>(() => show.words.filter((w) => w.beat > 0).slice(0, 2).map((w) => ({ at: findPhrase(text.toLowerCase(), w.say), ms: w.beat })).filter((h) => h.at > 0), [show.words, text]);
  const { shown, arriving } = useReveal(text, writing, live && moves, holds, stageMemory(id).shown);
  conductor.showing(shown);
  useEffect(() => { if (writing || arriving) stageMemory(id).shown = shown.length; }, [id, shown, writing, arriving]);

  // Before the Director has answered, and when there is none: the punctuation.
  const reflex = useMemo(() => (live && !show.direction ? oneFeel(shown) : null), [live, show.direction, shown]);
  const d = show.direction;
  const body = d?.body ?? reflex?.body ?? PLAIN_BODY;
  const energy = d?.energy ?? 0.4;
  // Once the words are all out: a cutaway that covers the line steps on it.
  const clip = !writing && !arriving ? clipById(d?.clip) : null;
  const look = useMemo(() => {
    const ink = themeInk();
    const tint = d?.tint ? readable(d.tint, ink.bubbleBg, ink, 3) : null;
    return { tint };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d?.tint, themeId, face]);

  useEffect(() => {
    conductor.onHit = (el, force) => {
      const b = box.current?.parentElement?.getBoundingClientRect(), r = el.getBoundingClientRect();
      if (b) skin.current?.kick(r.left + r.width / 2 - b.left, r.top + r.height / 2 - b.top, force);
    };
    return () => conductor.stop();
  }, [conductor]);

  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!id || !moves) return;
    const on = () => {
      const c = spokenCue.get(), mine = !!c && c.bubble === id;
      setSpeaking(mine);
      if (mine) conductor.speak(c.text, 14.5 * c.rate); else conductor.hush();
    };
    on();
    return spokenCue.subscribe(on);
  }, [id, moves, conductor]);

  const grow = useRef(onGrow);
  grow.current = onGrow;
  useEffect(() => {
    const b = box.current?.parentElement;
    if (!live || !b || typeof ResizeObserver === "undefined") return;
    let h = b.offsetHeight;
    const ro = new ResizeObserver(() => { const now = b.offsetHeight; if (now > h) grow.current?.(now - h); h = now; });
    ro.observe(b);
    return () => ro.disconnect();
  }, [live]);

  // A new word gives the skin a nudge where it came in: the bubble is being
  // talked out, not filled up.
  const lastLen = useRef(shown.length);
  useEffect(() => {
    const grew = shown.length - lastLen.current;
    lastLen.current = shown.length;
    const b = box.current?.parentElement;
    if (arriving && grew > 0 && b && b.dataset.living) skin.current?.kick(b.offsetWidth * 0.6, b.offsetHeight - 20, 1.2);
  }, [shown, arriving]);

  return (
    <>
      <BubbleSkin ref={skin} body={body} tint={look.tint} outline={d?.outline ?? "solid"} energy={energy} move={moves} live={live} speaking={speaking} />
      <div ref={box} className="lb-words" data-arriving={arriving ? "" : undefined}>
        <Prose>
          {split(shown).map((s) => "node" in s ? <React.Fragment key={s.key}>{s.node}</React.Fragment> : (
            <StagedMarkdown key={s.key} words={show.words} conductor={conductor} arriving={arriving} move={moves} energy={energy} ground={null}>{s.text}</StagedMarkdown>
          ))}
        </Prose>
      </div>
      {show.drawing && !show.flick && moves && <p className="lb-drawing" role="status"><i /><i /><i /><span>Bookworm is drawing something</span></p>}
      {show.flick && <Suspense fallback={null}><FlickScreen flick={show.flick} play={live && moves} /></Suspense>}
      {clip && <Suspense fallback={null}><ClipScreen clip={clip} play={live && moves} /></Suspense>}
      {d?.sticker && <Sticker emoji={d.sticker} now={live && moves} />}
    </>
  );
};

/** What Bookworm thinks but does not say, pencilled under the bubble. */
export const ReplyAside: React.FC<{ id: string | undefined; onShow?: () => void }> = ({ id, onShow }) => {
  const level = useExpressionLevel(), show = usePerformance(id);
  const aside = show.direction?.aside;
  useEffect(() => { if (aside && level !== "off") void loadVoice("hand"); }, [aside, level]);
  // It turns up after the reply has stopped growing: bring it into view.
  useEffect(() => { if (aside && show.live && level !== "off") onShow?.(); }, [aside, show.live, level]); // eslint-disable-line react-hooks/exhaustive-deps
  if (level === "off" || !aside) return null;
  return <p className="lb-aside" data-now={show.live && level === "full" ? "" : undefined}><span className="sr-only">Bookworm thinks: </span>{aside}</p>;
};

/** Bookworm's sticker on something YOU said. */
export const YourSticker: React.FC<{ id: string | undefined }> = ({ id }) => {
  const level = useExpressionLevel(), show = usePerformance(id);
  if (level === "off" || !show.react) return null;
  return <><span className="sr-only">Bookworm reacted {show.react}</span><span className="contents" aria-hidden><Sticker emoji={show.react} now={show.live && level === "full"} you /></span></>;
};

export default LivingReply;
