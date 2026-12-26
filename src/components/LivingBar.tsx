import React, { useEffect, useRef, useState } from "react";
import { BAR_FX } from "@/lib/bar";
import { BAR_H, HEAT, PAD, type BarEvent, type BarFrame, type BarFx, type BarFxFactory, type WormBridge } from "@/lib/bar/barFx";
import type { BookWormHandle } from "@/components/BookWorm";
import type { Fullness } from "@/lib/contextMeter";
import type { ThemeId } from "@/lib/themes";
import { CX, VIEW_W } from "@/lib/sprite/wormGeometry";

interface Props {
  theme: ThemeId;
  /** Room left, 0..1; null when nothing has been measured. */
  left: number | null;
  level: Fullness;
  bridge?: WormBridge;
  worm?: React.RefObject<BookWormHandle>;
  /** The person asked for a calm worm: the bar holds still with it. */
  calm?: boolean;
}

const still = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

/** The canvas a theme's bar is drawn on, and the loop that draws it. The loop
 *  runs while the worm moves or the bar does, and stops when both are done. */
const LivingBar: React.FC<Props> = ({ theme, left, level, bridge, worm, calm = false }) => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const now = useRef({ left, level, calm, worm });
  now.current = { left, level, calm, worm };
  const wake = useRef<(e?: BarEvent, strength?: number, x?: number) => void>(() => {});
  const [make, setMake] = useState<{ theme: ThemeId; fx: BarFxFactory } | null>(null);

  useEffect(() => {
    let on = true;
    BAR_FX[theme]?.().then((m) => { if (on) setMake({ theme, fx: m.default }); }, () => { /* offline: the plain bar stays */ });
    return () => { on = false; };
  }, [theme]);
  const factory = make?.theme === theme ? make.fx : null;

  useEffect(() => {
    const el = canvas.current, box = el?.parentElement, ctx = el?.getContext("2d");
    if (!el || !box || !ctx || !factory) return;
    let raf = 0, last = 0, w = 0, dpr = 1, t = 0, nudged = -9, alive = true, wormX: number | null = null, rider: HTMLElement | null = null, rode = 0;
    let shown = 0, speed = 0, heat = HEAT[now.current.level], target = now.current.left ?? 1;
    const reduced = () => now.current.calm || still();
    if (reduced()) shown = target;
    const fx: BarFx = factory({
      ctx, rng: Math.random,
      nudge: (k) => { if (reduced() || t - nudged < 0.5) return; nudged = t; now.current.worm?.current?.pop(Math.min(0.55, k * 0.5)); },
      ride: (y) => carry(y),
    });
    const carry = (y: number) => {
      const v = Math.round(Math.min(5, Math.max(-16, y)) * 10) / 10;
      if (rider && v !== rode) { rode = v; rider.style.transform = v ? `translateY(${v}px)` : ""; }
    };
    const idle = bridge?.worm ?? { x: null, load: 1, lean: 0, voice: 0, think: 0, breath: 0, alive: 0, mood: "idle" as const };

    const fit = () => {
      const r = box.getBoundingClientRect();
      if (!r.width) return;
      w = r.width; dpr = Math.min(window.devicePixelRatio || 1, 2);
      el.width = Math.round((w + PAD.x * 2) * dpr); el.height = Math.round((BAR_H + PAD.top + PAD.bottom) * dpr);
      // The worm is a neighbour, not a child: find where it stands.
      const el2 = box.closest("[data-context-meter]")?.parentElement?.querySelector<HTMLElement>("[data-worm]") ?? null;
      if (el2 !== rider) { rider = el2; rode = 0; }
      const svg = rider?.querySelector("svg")?.getBoundingClientRect();
      wormX = svg?.width ? svg.left + (svg.width * CX) / VIEW_W - r.left : null;
    };
    const draw = (dt: number) => {
      if (!w) return;
      t += dt;
      const to = now.current.left ?? 1, calmNow = reduced();
      if (calmNow) { shown = to; speed = 0; heat = HEAT[now.current.level]; }
      else {
        // Critically damped: arrives, never bounces past the truth.
        speed += ((to - shown) * 20 - speed * 9) * dt; shown = Math.min(1, Math.max(0, shown + speed * dt));
        heat += (HEAT[now.current.level] - heat) * Math.min(1, dt * 3);
      }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, el.width, el.height);
      ctx.setTransform(dpr, 0, 0, dpr, PAD.x * dpr, PAD.top * dpr);
      idle.x = wormX;
      const f: BarFrame = { dt, t, w, left: shown, x0: w * (1 - shown), heat, worm: idle, reduced: calmNow };
      fx.frame(f);
    };
    const barLoop = (at: number) => {
      const dt = last ? Math.min(0.05, (at - last) / 1000) : 1 / 60; last = at;
      draw(dt);
      const arriving = Math.abs((now.current.left ?? 1) - shown) > 0.0008 || Math.abs(speed) > 0.002 || Math.abs(HEAT[now.current.level] - heat) > 0.01;
      if (alive && !document.hidden && (arriving || !fx.settled())) raf = requestAnimationFrame(barLoop);
      else raf = 0;
    };
    wake.current = (e, k = 1, x) => {
      if (e && !reduced()) fx.event?.(e, k, x ?? wormX ?? w);
      if (e === undefined && (now.current.left ?? 1) !== target) {
        const to = now.current.left ?? 1, d = to - target; target = to;
        // Small drift is not news; a real change is.
        if (Math.abs(d) > 0.004 && !reduced()) fx.event?.(d < 0 ? "spend" : "refill", 1, w * (1 - shown));
      }
      if (!raf && !document.hidden) { last = 0; raf = requestAnimationFrame(barLoop); }
    };
    const unlisten = bridge?.listen((e, k) => wake.current(e, k));
    const ro = new ResizeObserver(() => { fit(); draw(0); wake.current(); });
    fit(); draw(0); el.dataset.on = "1"; ro.observe(box); wake.current();
    const room = box.closest("[data-context-meter]")?.parentElement;
    // The worm arrives after its own chunk does, and leaves with the pocket screen.
    const mo = room ? new MutationObserver(() => { fit(); draw(0); wake.current(); }) : null;
    const roomBox = room?.querySelector("[data-worm-stand]"); if (roomBox) mo?.observe(roomBox, { childList: true });
    const onShow = () => { if (!document.hidden) wake.current(); };
    document.addEventListener("visibilitychange", onShow);

    // A finger or pointer on the bar moves what is in it. The tap still opens
    // the details: this only listens.
    const row = box.closest("button") ?? box; let lastPoke = 0;
    const onMove = (ev: PointerEvent) => {
      const x = ev.clientX - box.getBoundingClientRect().left;
      if (x < 0 || x > w || (ev.type === "pointermove" && ev.timeStamp - lastPoke < 140)) return;
      lastPoke = ev.timeStamp;
      if (x >= w * (1 - shown)) wake.current("poke", ev.type === "pointerdown" ? 1 : 0.45, x);
    };
    row.addEventListener("pointerdown", onMove as EventListener, { passive: true });
    row.addEventListener("pointermove", onMove as EventListener, { passive: true });
    return () => {
      alive = false; cancelAnimationFrame(raf); unlisten?.(); ro.disconnect(); mo?.disconnect(); wake.current = () => {}; delete el.dataset.on; if (rider) rider.style.transform = "";
      document.removeEventListener("visibilitychange", onShow);
      row.removeEventListener("pointerdown", onMove as EventListener); row.removeEventListener("pointermove", onMove as EventListener);
    };
  }, [factory, bridge]);

  useEffect(() => { wake.current(); }, [left, level, calm]);

  return <canvas ref={canvas} aria-hidden className="cc-ctx-canvas" style={{ left: -PAD.x, top: -PAD.top, width: `calc(100% + ${PAD.x * 2}px)`, height: BAR_H + PAD.top + PAD.bottom }} />;
};

export default LivingBar;
