import React, { useEffect, useRef } from "react";
import { useTheme } from "@/context/ThemeContext";
import { STAGES } from "@/lib/modelStage";
import { ambientClock, STOP_S, type StageColors, type StageFrame, type StagePainter } from "@/lib/modelStage/stage";

const token = (cs: CSSStyleDeclaration, name: string) => `hsl(${cs.getPropertyValue(name).trim()})`;

function readColors(): { colors: StageColors; dark: boolean; labelFont: string } {
  const cs = getComputedStyle(document.documentElement);
  const light = parseFloat(cs.getPropertyValue("--background").trim().split(/\s+/)[2] || "0");
  return {
    dark: light < 50,
    labelFont: cs.getPropertyValue("--font-label").trim() || "sans-serif",
    colors: {
      bg: token(cs, "--background"), fg: token(cs, "--foreground"), muted: token(cs, "--muted-foreground"),
      primary: token(cs, "--primary"), accent: token(cs, "--accent"), ring: token(cs, "--ring"),
      tertiary: token(cs, "--tertiary"), border: token(cs, "--border"),
    },
  };
}

/** The canvas behind a model's name. Rules in lib/modelStage/stage.ts. */
const ModelStage: React.FC<{
  modelId: string;
  series: number[] | null;
  peak: string;
  ageDays: number;
  /** Bumped each time a model is chosen. */
  chosenTick: number;
}> = ({ modelId, series, peak, ageDays, chosenTick }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const { themeId, face } = useTheme();
  const painter = useRef<StagePainter | null>(null);
  const data = useRef({ series, peak, ageDays });
  data.current = { series, peak, ageDays };
  const shownAt = useRef(0);
  const chosenAt = useRef(-1);
  const kick = useRef<() => void>(() => {});

  // A new model, or its chart arriving late, plays the entrance.
  const hasSeries = !!series;
  useEffect(() => {
    shownAt.current = performance.now();
    chosenAt.current = -1;
    kick.current();
  }, [modelId, hasSeries]);
  useEffect(() => {
    if (chosenTick > 0) { chosenAt.current = performance.now(); kick.current(); }
  }, [chosenTick]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    let raf = 0, live = true, last = 0;
    let look = readColors();
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");

    const draw = (now: number) => {
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (!w || !h || !painter.current) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      const still = reduced.matches;
      const wide = w >= 440;
      const f: StageFrame = {
        ctx, w, h,
        plot: wide ? { x: w * 0.47, y: 20, w: w * 0.53 - 16, h: h - 44 } : { x: 14, y: h * 0.56, w: w - 28, h: h * 0.44 - 18 },
        t: still ? 60 : (now - shownAt.current) / 1000,
        clock: still ? 0.4 : ambientClock((now - Math.max(shownAt.current, chosenAt.current)) / 1000),
        chosen: chosenAt.current < 0 ? -1 : still ? 60 : (now - chosenAt.current) / 1000,
        series: data.current.series, peak: data.current.peak, ageDays: data.current.ageDays,
        ...look,
      };
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.save();
      painter.current(f);
      ctx.restore();
    };

    const loop = (now: number) => {
      raf = 0;
      if (!live || document.hidden) return;
      if (now - last >= 30) { last = now; draw(now); }
      const since = (now - Math.max(shownAt.current, chosenAt.current)) / 1000;
      if (since < STOP_S + 0.1 && !reduced.matches) raf = requestAnimationFrame(loop);
    };
    kick.current = () => { last = 0; if (!raf) raf = requestAnimationFrame(loop); };

    painter.current = null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    STAGES[themeId]?.().then((m) => {
      if (!live) return;
      painter.current = m.default;
      look = readColors();
      shownAt.current = performance.now();
      kick.current();
    }).catch(() => { /* no picture; the words beside it say everything */ });

    const ro = new ResizeObserver(() => kick.current());
    ro.observe(canvas);
    const wake = () => { if (!document.hidden) kick.current(); };
    document.addEventListener("visibilitychange", wake);
    reduced.addEventListener("change", wake);
    return () => {
      live = false;
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      document.removeEventListener("visibilitychange", wake);
      reduced.removeEventListener("change", wake);
    };
  }, [themeId, face]);

  return <canvas ref={canvasRef} aria-hidden className="mp-stage-canvas" />;
};

export default ModelStage;
