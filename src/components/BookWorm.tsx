import React, { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef } from "react";
import { CX, poseWorm, REST_PARAMS, VIEW_H, VIEW_W, type Ink, type Shape, type WormParams, type WormPose } from "@/lib/sprite/wormGeometry";
import { WormAnimator, type Mood, type WormSignals } from "@/lib/sprite/wormAnimator";
import { FX_H, FX_PAD, FX_W, type WormFx, type WormFxEvent, type WormFxFactory } from "@/lib/sprite/wormFx";

/**
 * The BookWorm — a small creature that lives at the bottom of Chat and
 * reacts to the conversation.
 *
 * The app is called BookWorm and has never had one. This is it.
 *
 * WHY THIS COMPONENT LOOKS THE WAY IT DOES. It renders its SVG exactly once
 * and then never re-renders. Every frame writes attributes straight onto the
 * element refs instead of going through React, which is possible only because
 * `poseWorm` guarantees a fixed-length, stably-ordered shape list: element N is
 * the same element, of the same kind, for the life of the component. Running
 * the reconciler over 35 nodes sixty times a second would be a measurable share
 * of the frame budget on the mid-range Android this ships to, and would put
 * React's work on the critical path of a decoration.
 *
 * THE LOOP STOPS. `requestAnimationFrame` is not scheduled continuously. The
 * animator reports `isSettled()` once its motion budget is spent and every
 * spring has arrived — about 4.8 seconds after the last conversational event —
 * and the loop shuts down until something wakes it. That is required by WCAG
 * 2.2 SC 2.2.2 (see the long note in wormAnimator.ts), but it is also just
 * correct: an idle tab should not be burning a frame callback to animate a worm
 * nobody is looking at, and the cheapest frame is the one never scheduled.
 *
 * It is `aria-hidden` and `pointer-events: none`. It is decoration with no
 * information of its own — every state it reflects is already conveyed in text
 * elsewhere in the composer — so it must cost a screen-reader user nothing, and
 * it must never eat a tap meant for the transcript behind it.
 */

/** The creature's own colours, deliberately NOT theme tokens.
 *
 *  A mascot needs a stable identity across the four themes this app ships
 *  (one of which, fruit-stripe, is a light paper theme). The first worm solved
 *  that with a dark contour round a mint body. This one solves it with the
 *  choice of colour alone: a warm clay at mid luminance sits about as far from
 *  paper as it does from near-black, so the silhouette survives both with
 *  nothing drawn round it — and losing the outline is most of what moved it
 *  from clip-art to something that looks designed.
 *
 *  FLAT, AND ONLY TWO TONES OF ONE HUE. No gradient, no rim light, no specular,
 *  no eye-whites. The second tone exists to separate the beads the way
 *  overlapping cut paper would; everything else on the face is a single ink.
 *
 *  Zhang (2000) found that irrelevant animation degrades information-seeking
 *  performance and that *brightly coloured* animation degrades it more than
 *  dull — so this is a terracotta, not an orange. Exposed as custom properties
 *  so a theme can override them.
 */
const INK: Record<Ink, string> = {
  // The body goes dull as the worm's condition drops: `--worm-grime` is written
  // onto the <svg> from the frame loop, and mixes both tones toward a tired
  // grey-brown. A theme's own worm colours still come through underneath.
  body: "color-mix(in oklab, var(--worm-body, #DD7C58), #8b8274 var(--worm-grime, 0%))",
  bodyAlt: "color-mix(in oklab, var(--worm-dark, #C9683F), #6f675b var(--worm-grime, 0%))",
  pupil: "var(--worm-pupil, #2B1B15)",
  mouth: "var(--worm-mouth, #2B1B15)",
  tongue: "var(--worm-tongue, #F4A58C)",
  glass: "var(--worm-eye, #FFF6EE)",
  // These four share a value by default but get their own escape hatch,
  // because on a black ground the defaults collapse: a near-black frame
  // vanishes wherever it overhangs the head, a lens flash the colour of paper
  // is the brightest thing on a screen meant to be off, and a contact shadow is
  // a smudge under a creature that is not standing on anything. The pocket
  // screen overrides exactly these.
  spec: "var(--worm-spec, var(--worm-eye, #FFF6EE))",
  brow: "var(--worm-brow, var(--worm-pupil, #2B1B15))",
  frame: "var(--worm-frame, var(--worm-pupil, #2B1B15))",
  // Neutral, not a tone of the body: a tinted shadow under a flat shape reads as
  // a glow. At 0.2 it is a soft ground on paper and simply absent on black.
  shadow: "var(--worm-shadow, #000000)",
  // What it wears when it is down on its luck, and what it throws off when it
  // is not. Fixed colours with an escape hatch each, like everything above.
  hat: "var(--worm-hat, #5d5f73)",
  hatAlt: "var(--worm-hat-brim, #474859)",
  patch: "var(--worm-patch, #c9a25a)",
  spark: "var(--worm-spark, #ffd166)",
};

export interface BookWormHandle {
  /** A clause of speech or streamed text just ended. */
  clause(): void;
  /** A new message or turn landed — a bigger discourse boundary. */
  topicChange(): void;
  /** A squash-and-stretch accent. */
  pop(strength?: number): void;
  nod(strength?: number): void;
  /** Flash the glasses: a thought landing. */
  glint(): void;
  /** Live voice, 0..1 loudness and -1..1 vowel spread. */
  voice(level: number, wide?: number): void;
  /** Someone touched it. */
  pet(): void;
  /** Run `ms` of frames at once, without waiting for the display. For the lab
   *  and for stills: headless browsers do not drive requestAnimationFrame. */
  advance(ms: number): void;
}

export interface BookWormProps {
  mood: Mood;
  /** 0..100 from Equilibrium's schedule, or null/undefined for the plain worm.
   *  Low and it gets drowsy, in a nightcap with heavy lids; high and it sparkles. */
  health?: number | null;
  /**
   * Pulled once per frame while the mood is "speak". Returning null means the
   * voice cannot be analysed — the browser speechSynthesis path — and the
   * caller should have substituted a synthetic envelope.
   *
   * This is a prop rather than a hook call inside the component because the
   * audio has to be sampled INSIDE the animation frame. Reading it in React
   * and passing it down as state would add a render and a frame of latency to
   * the one signal in this whole feature that cannot afford either.
   */
  voiceSource?: () => { level: number; wide: number } | null;
  /** Called when the worm is tapped, so the host can reset its own idle clock
   *  (a petted worm should stop being asleep). The reaction itself is handled
   *  in here — it is animation, not application state. */
  onPet?: () => void;
  /** The person chose a calm worm: it holds a still pose per mood and changes
   *  by fading, exactly as it does when the device asks for reduced motion. */
  calm?: boolean;
  /** Rendered width in CSS pixels. Height follows the viewBox. */
  size?: number;
  className?: string;
  /**
   * The theme's effect (lib/sprite/wormFx.ts): what the room's law does to the
   * worm. Left `undefined` the worm is the bare SVG it has always been — that
   * is the pocket screen, and Equilibrium, which draws its worm with this same
   * file. `null` means "an effect is on its way": the wrapper and its canvases
   * are mounted so nothing jumps when it arrives.
   */
  fx?: WormFxFactory | null;
  /** Injected dice for the effect, so the lab can replay a scene. */
  fxRng?: () => number;
  /** What it stands on can feel it: the live pose each frame, and each beat
   *  (lib/bar/barFx.ts). Read through a ref; may change freely. */
  onFrame?: (p: WormParams, pose: WormPose, sig: WormSignals, mood: Mood) => void;
  onBeat?: (e: WormFxEvent, strength: number) => void;
}

const REDUCE_QUERY = "(prefers-reduced-motion: reduce)";

function readReduced(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  try {
    return window.matchMedia(REDUCE_QUERY).matches;
  } catch {
    return false;
  }
}

const BookWorm = React.forwardRef<BookWormHandle, BookWormProps>(function BookWorm(
  { mood, health, voiceSource, onPet, calm = false, size = 64, className, fx, fxRng, onFrame, onBeat },
  ref,
) {
  const nodes = useRef<(SVGElement | null)[]>([]);
  const anim = useRef<WormAnimator | null>(null);
  const raf = useRef<number | null>(null);
  const last = useRef(0);
  const visible = useRef(true);
  const host = useRef<SVGSVGElement | null>(null);
  const moodRef = useRef(mood);
  const voiceRef = useRef(voiceSource);
  voiceRef.current = voiceSource;
  const feltRef = useRef({ onFrame, onBeat });
  feltRef.current = { onFrame, onBeat };

  const calmRef = useRef(calm);
  calmRef.current = calm;
  if (!anim.current) anim.current = new WormAnimator({ mood, health, reduced: calm || readReduced() });
  const grime = useRef(-1);

  // --- the theme's effect ---------------------------------------------------
  const wrap = useRef<HTMLSpanElement | null>(null);
  const underEl = useRef<HTMLCanvasElement | null>(null);
  const overEl = useRef<HTMLCanvasElement | null>(null);
  const fxRef = useRef<WormFx | null>(null);
  const fxClock = useRef(0);
  /** Device pixels per view unit, as the canvases are currently sized. */
  const fxScale = useRef(1);
  const ctxs = useRef<{ under: CanvasRenderingContext2D; over: CanvasRenderingContext2D } | null>(null);

  /** One frame: pose, paint, and keep the body's dullness in step. */
  const draw = useCallback((a: WormAnimator, dt: number) => {
    const p = a.step(dt);
    const pose = poseWorm(p);
    paintRef.current(pose.shapes);
    feltRef.current.onFrame?.(p, pose, a.signals, moodRef.current);
    const e = fxRef.current;
    const c = ctxs.current;
    if (e && c) {
      const sec = Math.min(Math.max(dt, 0), 50) / 1000;
      fxClock.current += sec;
      const k = fxScale.current;
      for (const ctx of [c.under, c.over]) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
        ctx.setTransform(k, 0, 0, k, FX_PAD.left * k, FX_PAD.top * k);
      }
      e.frame({ dt: sec, t: fxClock.current, p, pose, mood: moodRef.current, sig: a.signals, reduced: calmRef.current || readReduced() });
    }
    // A tired worm is a shade duller, not grey: drowsy, never ill.
    const g = Math.round(p.scruff * 12);
    if (g !== grime.current) {
      grime.current = g;
      host.current?.style.setProperty("--worm-grime", `${g}%`);
    }
  }, []);

  /** Write one pose onto the live DOM. Only the attributes that actually vary
   *  are touched; fills and strokes are set once at mount and never again. */
  const paint = useCallback((shapes: Shape[]) => {
    for (let i = 0; i < shapes.length; i++) {
      const el = nodes.current[i];
      if (!el) continue;
      const s = shapes[i];
      if (s.op != null) el.setAttribute("opacity", String(s.op));
      if (s.k === "path") {
        el.setAttribute("d", s.d);
        if (s.sw != null) el.setAttribute("stroke-width", String(s.sw));
      } else if (s.k === "circle") {
        el.setAttribute("cx", String(s.cx));
        el.setAttribute("cy", String(s.cy));
        el.setAttribute("r", String(s.r));
      } else {
        el.setAttribute("cx", String(s.cx));
        el.setAttribute("cy", String(s.cy));
        el.setAttribute("rx", String(s.rx));
        el.setAttribute("ry", String(s.ry));
        if (s.rot != null) el.setAttribute("transform", `rotate(${s.rot} ${s.cx} ${s.cy})`);
      }
    }
  }, []);

  const paintRef = useRef(paint);
  paintRef.current = paint;

  const stop = useCallback(() => {
    if (raf.current != null) {
      cancelAnimationFrame(raf.current);
      raf.current = null;
    }
  }, []);

  /** Start the loop if it is not already running. Every imperative beat and
   *  every mood change goes through here; nothing else schedules a frame. */
  const kick = useCallback(() => {
    if (raf.current != null || !visible.current) return;
    last.current = 0;
    const frame = (t: number) => {
      const dt = last.current ? t - last.current : 16.67;
      last.current = t;
      const a = anim.current;
      if (!a) return;
      // Sampled here, in the frame, immediately before the pose is built —
      // the shortest possible path from waveform to mouth.
      if (moodRef.current === "speak") {
        const v = voiceRef.current?.();
        if (v) a.setVoice(v.level, v.wide);
      }
      draw(a, dt);
      // The whole point: stop scheduling once there is nothing left to show.
      if (a.isSettled() && (fxRef.current?.settled() ?? true)) {
        raf.current = null;
        return;
      }
      raf.current = requestAnimationFrame(frame);
    };
    raf.current = requestAnimationFrame(frame);
  }, [draw]);

  /** Tell the effect what just happened. Not under reduced motion: an event
   *  is a beat, and a calm worm has none. */
  const tell = useCallback((e: WormFxEvent, strength = 1) => {
    if (calmRef.current || readReduced()) return;
    fxRef.current?.event?.(e, strength);
    feltRef.current.onBeat?.(e, strength);
  }, []);

  useImperativeHandle(
    ref,
    (): BookWormHandle => ({
      clause: () => {
        anim.current?.clause();
        tell("clause");
        kick();
      },
      topicChange: () => {
        anim.current?.topicChange();
        tell("topic");
        kick();
      },
      pop: (s) => {
        anim.current?.pop(s);
        tell("pop", s);
        kick();
      },
      nod: (s) => {
        anim.current?.nod(s);
        tell("nod", s);
        kick();
      },
      glint: () => {
        anim.current?.glint();
        tell("glint");
        kick();
      },
      voice: (level, wide) => {
        anim.current?.setVoice(level, wide);
        if (level > 0.02) kick();
      },
      pet: () => {
        anim.current?.pet();
        tell("pet");
        kick();
      },
      advance: (ms) => {
        const a = anim.current;
        if (!a) return;
        for (let t = 0; t < ms; t += 1000 / 60) {
          if (moodRef.current === "speak") {
            const v = voiceRef.current?.();
            if (v) a.setVoice(v.level, v.wide);
          }
          draw(a, 1000 / 60);
        }
      },
    }),
    [kick, tell, draw],
  );

  useEffect(() => {
    moodRef.current = mood;
    anim.current?.setMood(mood);
    kick();
  }, [mood, kick]);

  // Paint the first frame synchronously, so the very first thing drawn is the
  // worm in its actual mood rather than a flash of the rest pose.
  useLayoutEffect(() => {
    const a = anim.current;
    if (a) draw(a, 16.67);
  }, [draw]);

  useEffect(() => {
    anim.current?.setHealth(health);
    kick();
  }, [health, kick]);

  // prefers-reduced-motion is watched, not merely read. The media query only
  // affects CSS by itself; anything driven from JS has to listen for the change
  // and stop what is already in flight.
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    let mq: MediaQueryList;
    try {
      mq = window.matchMedia(REDUCE_QUERY);
    } catch {
      return;
    }
    const onChange = () => {
      anim.current?.setReduced(mq.matches || calmRef.current);
      kick();
    };
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [kick]);

  // Lively ↔ Calm, switched while the worm is on screen.
  useEffect(() => {
    anim.current?.setReduced(calm || readReduced());
    kick();
  }, [calm, kick]);

  // Nothing animates while the tab is hidden or the worm is scrolled out of
  // view. rAF is already throttled in a background tab, but an IntersectionObserver
  // also covers the case where Chat is mounted behind another tab of the app.
  useEffect(() => {
    const onVis = () => {
      visible.current = !document.hidden;
      if (document.hidden) stop();
      else kick();
    };
    document.addEventListener("visibilitychange", onVis);

    let io: IntersectionObserver | null = null;
    const el = host.current;
    if (el && typeof IntersectionObserver !== "undefined") {
      io = new IntersectionObserver((entries) => {
        const on = entries.some((e) => e.isIntersecting);
        visible.current = on && !document.hidden;
        if (!visible.current) stop();
        else kick();
      });
      io.observe(el);
    }
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      io?.disconnect();
    };
  }, [kick, stop]);

  useEffect(() => stop, [stop]);

  /**
   * Tap to pet.
   *
   * ON POINTER-UP, WITH A MOVEMENT THRESHOLD — never on pointer-down. This
   * repo has already paid for that lesson once: the composer's prompt switcher
   * opened on the DOWN event and fired before the finger had travelled, which
   * is a documented defect with its own test. The worm sits at the bottom-right
   * of the transcript, which is exactly where a thumb lands to start a scroll,
   * so firing on down would pet it on every flick.
   */
  const down = useRef<{ x: number; y: number; t: number } | null>(null);

  const onDown = useCallback((e: React.PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY, t: e.timeStamp };
  }, []);

  const onUp = useCallback(
    (e: React.PointerEvent) => {
      const d = down.current;
      down.current = null;
      if (!d) return;
      // A drag, a scroll or a long press is not a tap.
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) return;
      if (e.timeStamp - d.t > 700) return;
      anim.current?.pet();
      tell("pet");
      kick();
      onPet?.();
    },
    [kick, onPet, tell],
  );

  /**
   * The worm's ink and a finger-sized pad round it are tappable.
   *
   * The <svg> and its wrapper are `pointer-events: none`; the body, beads and
   * head opt back in, and so does one transparent pad round the body (drawn
   * last, below). The pad is the body's column, not the whole box: a tap in
   * the empty corners still reaches the message bubble behind it.
   *
   * The target used to be the ink alone, to keep every tap for the transcript.
   * On a phone that ink is a few pixels wide, so petting missed, the tap went
   * to the bubble underneath and the bubble answered instead.
   */
  const hit = useMemo(
    () =>
      onPet === undefined
        ? undefined
        : ({
            style: { pointerEvents: "auto" as const, cursor: "pointer", touchAction: "manipulation" as const },
            onPointerDown: onDown,
            onPointerUp: onUp,
            onPointerCancel: () => {
              down.current = null;
            },
          } as const),
    [onPet, onDown, onUp],
  );

  // Mount the effect, and size its canvases to the worm as it is actually
  // laid out (the caller's class decides the width, not `size`).
  useEffect(() => {
    const svg = host.current;
    const root = wrap.current;
    const u = underEl.current;
    const o = overEl.current;
    if (!fx || !svg || !root || !u || !o) return;
    const under = u.getContext("2d");
    const over = o.getContext("2d");
    if (!under || !over) return;
    ctxs.current = { under, over };

    const fit = () => {
      const w = svg.getBoundingClientRect().width || size;
      const css = w / VIEW_W;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      fxScale.current = css * dpr;
      const pw = Math.max(1, Math.round(FX_W * css * dpr));
      const ph = Math.max(1, Math.round(FX_H * css * dpr));
      for (const c of [u, o]) {
        // Setting a canvas's size clears it, even to the size it already is.
        if (c.width !== pw) c.width = pw;
        if (c.height !== ph) c.height = ph;
        c.style.width = `${FX_W * css}px`;
        c.style.height = `${FX_H * css}px`;
        c.style.left = `${-FX_PAD.left * css}px`;
        c.style.top = `${-FX_PAD.top * css}px`;
      }
    };
    fit();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => {
            fit();
            // Redraw at once: a resized canvas is a blank one, and a settled
            // worm has no frame coming to fill it back in.
            const an = anim.current;
            if (an) draw(an, 0);
            kick();
          }) : null;
    ro?.observe(svg);

    const timers = new Set<ReturnType<typeof setTimeout>>();
    fxClock.current = 0;
    fxRef.current = fx({
      under,
      over,
      root,
      svg,
      scale: () => fxScale.current,
      wake: kick,
      later: (ms) => {
        const id = setTimeout(() => {
          timers.delete(id);
          // One frame, even from a settled worm: the loop stops itself again.
          const a = anim.current;
          if (a && raf.current == null && visible.current) draw(a, 0);
        }, ms);
        timers.add(id);
      },
      rng: fxRng ?? Math.random,
    });
    root.dataset.wormFx = "on";
    kick();
    return () => {
      ro?.disconnect();
      for (const id of timers) clearTimeout(id);
      fxRef.current?.dispose();
      fxRef.current = null;
      delete root.dataset.wormFx;
      ctxs.current = null;
      for (const c of [u, o]) c.getContext("2d")?.clearRect(0, 0, c.width, c.height);
    };
  }, [fx, fxRng, kick, draw, size]);

  /** Rendered once. After this the component never re-renders: `mood` changes
   *  go to the animator, not to React. */
  const initial = useMemo(() => poseWorm(REST_PARAMS).shapes, []);

  const framed = fx !== undefined;
  const canvasStyle: React.CSSProperties = { position: "absolute", pointerEvents: "none", maxWidth: "none" };

  const svg = (
    <svg
      ref={host}
      width={size}
      height={Math.round((size * VIEW_H) / VIEW_W)}
      viewBox={`0 0 ${VIEW_W} ${VIEW_H}`}
      className={framed ? undefined : className}
      aria-hidden="true"
      focusable="false"
      style={
        framed
          ? { pointerEvents: "none", overflow: "visible", position: "relative", display: "block", width: "100%", height: "auto" }
          : { pointerEvents: "none", overflow: "visible" }
      }
    >
      {initial.map((s, i) => {
        const key = s.key;
        const common = {
          ref: (el: SVGElement | null) => {
            nodes.current[i] = el;
          },
          // So an effect can find one shape and restyle it (wormFx.ts).
          "data-k": key,
          fill: s.fill ? INK[s.fill] : "none",
          ...(s.stroke ? { stroke: INK[s.stroke] } : {}),
          ...(s.sw != null ? { strokeWidth: s.sw } : {}),
          ...(s.op != null ? { opacity: s.op } : {}),
          ...(s.cap ? { strokeLinecap: "round" as const, strokeLinejoin: "round" as const } : {}),
          ...(hit && (s.key === "body" || s.key === "head" || s.key.startsWith("bead")) ? hit : {}),
        };
        if (s.k === "path") return <path key={key} {...common} d={s.d} />;
        if (s.k === "circle") return <circle key={key} {...common} cx={s.cx} cy={s.cy} r={s.r} />;
        return (
          <ellipse
            key={key}
            {...common}
            cx={s.cx}
            cy={s.cy}
            rx={s.rx}
            ry={s.ry}
            {...(s.rot != null ? { transform: `rotate(${s.rot} ${s.cx} ${s.cy})` } : {})}
          />
        );
      })}
      {/* A finger-sized pad round the body. The ink alone is a few pixels wide
          on a phone, so a tap meant for the worm missed it and landed on the
          chat bubble underneath, which answered instead (its neon edge, the
          four-tap Copy panel). Drawn last so it is on top; it paints nothing. */}
      {hit && (
        <rect data-k="pad" x={CX - 40} y={14} width={80} height={VIEW_H - 14} fill="transparent" {...hit} />
      )}
    </svg>
  );

  if (!framed) return svg;
  return (
    <span
      ref={wrap}
      className={className}
      data-worm=""
      aria-hidden="true"
      style={{ position: "relative", display: "inline-block", lineHeight: 0, pointerEvents: "none", width: className ? undefined : size }}
    >
      <canvas ref={underEl} style={canvasStyle} />
      {svg}
      <canvas ref={overEl} style={canvasStyle} />
    </span>
  );
});

export default BookWorm;
