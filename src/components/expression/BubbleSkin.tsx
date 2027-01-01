import React, { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { Membrane, PAD } from "@/lib/expression/membrane";
import { STILL, type Body, type Outline } from "@/lib/expression/score";
import { readVoice, syntheticVoice } from "@/lib/sprite/voiceTap";
import { useTheme } from "@/context/ThemeContext";

/**
 * Draws a bubble whose shape is alive, over the top of the theme's own.
 *
 * The theme keeps its look: its background is read off the real bubble and
 * painted through the membrane's outline. Nothing here touches the box the
 * words are laid out in, so a burst or a droop never moves a line of text; and
 * the buttons that hang off the bubble's edges stay whole, because only this
 * layer is clipped. When the shape is an ordinary bubble again the layer lets
 * go and the theme's own box is back.
 */
export interface SkinHandle { kick(x: number, y: number, force: number): void }
interface Look { bg: string; line: string; lineW: number; radii: [number, number, number, number]; roomL: number; roomR: number }

const px = (s: string) => parseFloat(s) || 0;

function readLook(box: HTMLElement): Look {
  const was = box.dataset.living;
  delete box.dataset.living;
  const cs = getComputedStyle(box), root = getComputedStyle(document.documentElement);
  // See-through backgrounds lean on a blur this layer cannot have: put the
  // theme's solid surface underneath.
  const under = `hsl(${root.getPropertyValue("--surface-container-high").trim() || "220 12% 16%"})`;
  const images = cs.backgroundImage !== "none"
    ? splitLayers(cs.backgroundImage).map((im, i) => `${im} ${nth(cs.backgroundPosition, i)} / ${nth(cs.backgroundSize, i)} ${nth(cs.backgroundRepeat, i)}`).join(", ") + ", " : "";
  const look: Look = {
    bg: `${images}linear-gradient(${cs.backgroundColor}, ${cs.backgroundColor}), ${under}`,
    line: px(cs.borderTopWidth) > 0 ? cs.borderTopColor : cs.borderLeftColor, lineW: Math.max(1, px(cs.borderTopWidth)),
    radii: [px(cs.borderTopLeftRadius), px(cs.borderTopRightRadius), px(cs.borderBottomRightRadius), px(cs.borderBottomLeftRadius)],
    roomL: 30, roomR: 30,
  };
  const log = box.closest("[data-chat-log]") ?? box.parentElement?.parentElement;
  if (log) { const a = log.getBoundingClientRect(), b = box.getBoundingClientRect(); look.roomL = Math.max(3, b.left - a.left - 2); look.roomR = Math.max(3, a.right - b.right - 2); }
  if (was !== undefined) box.dataset.living = was;
  return look;
}
const splitLayers = (s: string): string[] => { const out: string[] = []; let d = 0, cur = ""; for (const c of s) { if (c === "(") d++; if (c === ")") d--; if (c === "," && !d) { out.push(cur.trim()); cur = ""; } else cur += c; } out.push(cur.trim()); return out; };
const nth = (s: string, i: number): string => { const l = splitLayers(s); return l[i % l.length]; };

interface Props { body: Body; tint: string | null; outline: Outline; energy: number; move: boolean; live: boolean; speaking: boolean }

const BubbleSkin = React.forwardRef<SkinHandle, Props>(function BubbleSkin({ body, tint, outline, energy, move, live, speaking }, handle) {
  const root = useRef<HTMLDivElement>(null), fill = useRef<HTMLDivElement>(null), line = useRef<SVGPathElement>(null), line2 = useRef<SVGPathElement>(null), glow = useRef<SVGPathElement>(null);
  const [skin] = useState(() => new Membrane());
  const loop = useRef({ id: 0, last: 0 }), look = useRef<Look | null>(null);
  const { themeId, face } = useTheme();
  const dressed = !!tint || outline !== "solid";
  const state = useRef({ dressed, move, speaking });
  state.current = { dressed, move, speaking };

  const draw = useRef(() => {});
  draw.current = () => {
    const el = root.current, box = el?.parentElement;
    if (!el || !box) return;
    const on = state.current.dressed || !skin.plain();
    if (on !== (box.dataset.living === "1")) { if (on) box.dataset.living = "1"; else delete box.dataset.living; }
    el.style.display = on ? "" : "none";
    if (!on) return;
    const d = skin.path();
    if (fill.current) fill.current.style.clipPath = `path("${d}")`;
    for (const p of [line.current, line2.current, glow.current]) p?.setAttribute("d", d);
  };
  const wake = useRef(() => {});
  wake.current = () => {
    if (loop.current.id || !state.current.move) { if (!state.current.move) draw.current(); return; }
    loop.current.last = performance.now();
    const skinLoop = (now: number) => {
      const dt = (now - loop.current.last) / 1000;
      loop.current.last = now;
      const s = state.current;
      if (document.hidden) { loop.current.id = 0; if (root.current) delete root.current.dataset.moving; return; }
      if (s.speaking) { const v = readVoice() ?? syntheticVoice(now / 1000); skin.voice(v.level); } else skin.voice(0);
      skin.step(dt);
      draw.current();
      loop.current.id = s.speaking || !skin.settled() ? requestAnimationFrame(skinLoop) : 0;
      if (!loop.current.id && root.current) delete root.current.dataset.moving;
    };
    // On a sheet of its own while it moves, so the words in front of it are not
    // painted again every frame.
    if (root.current) root.current.dataset.moving = "";
    loop.current.id = requestAnimationFrame(skinLoop);
  };

  useImperativeHandle(handle, () => ({
    kick(x, y, force) { if (!state.current.move) return; skin.kick(x, y, force); wake.current(); },
  }), [skin]);

  // Size and looks: read from the real bubble, again whenever it or the theme changes.
  useLayoutEffect(() => {
    const el = root.current, box = el?.parentElement;
    if (!el || !box) return;
    const measure = () => {
      const l = look.current ?? (look.current = readLook(box));
      if (fill.current) fill.current.style.background = l.bg;
      el.style.setProperty("--skin-line", l.line);
      skin.room = [l.roomL, l.roomR];
      skin.size(box.offsetWidth, box.offsetHeight, l.radii);
      draw.current();
    };
    look.current = null;
    // A theme's own styles land a moment after its name does.
    const late = setTimeout(() => { look.current = null; measure(); }, 60);
    measure();
    const ro = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    ro?.observe(box);
    return () => { clearTimeout(late); ro?.disconnect(); };
  }, [skin, themeId, face]);

  useEffect(() => {
    if (move && live) { skin.aim(body, 3 + energy * 1.5); wake.current(); }
    else { skin.settleAt(body); draw.current(); }
  }, [skin, body, move, live, energy]);
  useEffect(() => { if (speaking && move) wake.current(); }, [speaking, move]);
  useEffect(() => { draw.current(); }, [dressed]);
  useEffect(() => {
    const l = loop.current, box = root.current?.parentElement;
    return () => { if (l.id) cancelAnimationFrame(l.id); l.id = 0; if (box) delete box.dataset.living; };
  }, []);

  return (
    <div ref={root} className="lb-skin" aria-hidden style={{ inset: -PAD, display: "none", ["--skin-tint" as string]: tint ?? "transparent" }}>
      {tint && <svg className="lb-glow"><path ref={glow} /></svg>}
      <div ref={fill} className="lb-fill" style={{ padding: PAD }}>{tint && <i className="lb-tint" />}</div>
      {outline !== "none" && (
        <svg className="lb-line" data-outline={outline}>
          <path ref={line} />
          {outline === "double" && <path ref={line2} className="lb-line-in" />}
        </svg>
      )}
    </div>
  );
});

export const PLAIN_BODY = STILL;
export default BubbleSkin;
