import React, { useEffect, useMemo, useRef } from "react";
import "@/styles/themes/rooms.css";
import "@/styles/themes/dexters-lab-room.css";
import { reducedMotion, roomOverride, roomPointer } from "./roomPointer";
import {
  chipWidth, CHIP_H, FOCUS_PAD, LINGER_MS, lockable, NO_TARGETS, PAD, partTag, placeChip, readout, reticleBox,
  reticleRadius, RETARGET_MS, rulerMarks, sparkBolts, SPARKY, steady, TAP_MS, TARGETS,
} from "./dextersLabRoomModel";

/**
 * Dexter's Laboratory — the room. Its law: EVERYTHING IS BEING MEASURED.
 *
 *  - One targeting reticle lives over the whole app and springs from control
 *    to control as the reader hovers or tabs, hugging each one's box and
 *    reading out what it has locked: part and measured size (`BTN 142×44`).
 *    For a keyboard it is a focus indicator that visibly TRAVELS, on top of
 *    the ordinary focus ring, never instead of it.
 *  - The window is a drafting table: graduated rulers under the app bar and
 *    down the left edge, each with a cursor riding at the pointer's x and y.
 *  - A primary action throws a spark where it was pressed.
 *  - Menus and dialogs are scanned in (dexters-lab-room.css).
 *
 * Nothing here can be clicked, focused or read. Everything that moves is one
 * of a handful of elements in this layer, moved by transform; nothing is ever
 * written to :root. The reticle measures on a change of target and on
 * scroll/resize, never per frame. A still pointer costs nothing.
 */
const DextersLabRoom: React.FC = () => {
  const room = useRef<HTMLDivElement>(null);
  const reticle = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLSpanElement>(null);
  const curX = useRef<HTMLDivElement>(null);
  const curY = useRef<HTMLDivElement>(null);
  const labX = useRef<HTMLSpanElement>(null);
  const labY = useRef<HTMLSpanElement>(null);
  const spark = useRef<SVGSVGElement>(null);
  const marks = useMemo(() => rulerMarks(2600), []);

  useEffect(() => {
    const ret = reticle.current!;
    const chipEl = chip.current!;
    const roomEl = room.current!;
    const still = reducedMotion();
    const pinned = roomOverride();

    let locked: HTMLElement | null = null;
    let hovered: HTMLElement | null = null;
    let speed = 0;
    let retarget = 0;
    let linger = 0;
    let measureFrame = 0;
    let watch = 0;
    let lastBox = "";
    let rulerTop = 0;
    const sizeWatch = typeof ResizeObserver === "function" ? new ResizeObserver(() => remeasure()) : null;

    // ── The reticle ────────────────────────────────────────────────────────
    const resolve = (from: EventTarget | null): HTMLElement | null => {
      const el = from instanceof Element ? from.closest<HTMLElement>(TARGETS) : null;
      if (!el || el.closest(NO_TARGETS)) return null;
      if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return null;
      return el;
    };

    /** Put the reticle on `el`. `snap` moves it without the spring (scrolling, first sight). */
    const place = (el: HTMLElement, snap: boolean): boolean => {
      const r = el.getBoundingClientRect();
      const vp = { width: window.innerWidth, height: window.innerHeight };
      if (!lockable(r, vp)) return false;
      // Keyboard focus already has a ring; the brackets stand outside it.
      let ringed = false;
      try { ringed = el !== hovered && el.matches(":focus-visible"); } catch { /* old engine */ }
      const pad = ringed ? FOCUS_PAD : PAD;
      const box = reticleBox(r, pad);
      // A control with its menu open keeps its brackets but not its readout,
      // which would hang over the menu it has just opened.
      const quiet = el.getAttribute("aria-expanded") === "true" || el.getAttribute("data-state") === "open";
      const key = `${box.left.toFixed(1)},${box.top.toFixed(1)},${box.width.toFixed(1)},${box.height.toFixed(1)},${quiet}`;
      if (key === lastBox && ret.hasAttribute("data-on")) return true;
      lastBox = key;
      const text = readout(partTag({
        tag: el.tagName, role: el.getAttribute("role"), type: el.getAttribute("type"),
        deckCard: el.hasAttribute("data-deck-card"),
      }), r);
      const at = placeChip(box, { width: chipWidth(text), height: CHIP_H }, vp);
      const radius = reticleRadius(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, r, pad);
      if (quiet) ret.setAttribute("data-quiet", "");
      else ret.removeAttribute("data-quiet");
      const fresh = !ret.hasAttribute("data-on");
      if (snap || fresh || still) ret.setAttribute("data-snap", "");
      else ret.removeAttribute("data-snap");
      ret.style.transform = `translate3d(${box.left.toFixed(1)}px, ${box.top.toFixed(1)}px, 0)`;
      ret.style.width = `${box.width.toFixed(1)}px`;
      ret.style.height = `${box.height.toFixed(1)}px`;
      ret.style.setProperty("--dlr-r", `${radius.toFixed(1)}px`);
      chipEl.style.transform = `translate3d(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px, 0)`;
      if (chipEl.textContent !== text) chipEl.textContent = text;
      if (fresh) {
        // First sight: it appears where it is wanted rather than flying in
        // from the corner; the brackets then close on the target (CSS).
        void ret.offsetWidth;
        ret.setAttribute("data-on", "");
      }
      return true;
    };

    const release = () => {
      if (locked) sizeWatch?.unobserve(locked);
      locked = null;
      lastBox = "";
      ret.removeAttribute("data-on");
      window.clearInterval(watch);
      watch = 0;
    };

    const lock = (el: HTMLElement | null) => {
      if (el === locked) return;
      if (!el) { release(); return; }
      if (!place(el, false)) { release(); return; }
      if (locked) sizeWatch?.unobserve(locked);
      locked = el;
      sizeWatch?.observe(el);
      // The page can move under a locked reticle without a scroll or a resize
      // (a shelf opening, a dialog closing). Twice a second, while locked and
      // only then, it checks that it is still on its target.
      if (!watch) watch = window.setInterval(() => {
        if (document.hidden || !locked) return;
        if (!locked.isConnected) { settle(); return; }
        if (!place(locked, true)) release();
      }, 500);
    };

    function remeasure() {
      if (measureFrame || !locked) return;
      measureFrame = requestAnimationFrame(() => {
        measureFrame = 0;
        if (!locked) return;
        if (!locked.isConnected || !place(locked, true)) release();
      });
    }

    /** What the reticle should be on when nothing new is asking for it. */
    const focused = (): HTMLElement | null => {
      const a = document.activeElement;
      if (!(a instanceof HTMLElement) || a === document.body) return null;
      let visible = false;
      try { visible = a.matches(":focus-visible"); } catch { /* old engine */ }
      return visible ? resolve(a) : null;
    };
    function settle() {
      lock(hovered && hovered.isConnected ? hovered : focused());
    }

    const reading = () => !!document.querySelector("[data-reader-bar]");

    const consider = () => {
      window.clearTimeout(retarget);
      retarget = window.setTimeout(function go() {
        // Sweeping across a deck: wait for the hand to slow before locking.
        if (!steady(speed)) { retarget = window.setTimeout(go, RETARGET_MS); return; }
        window.clearTimeout(linger);
        if (hovered) lock(hovered);
        else linger = window.setTimeout(settle, LINGER_MS);
      }, RETARGET_MS);
    };

    const over = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      // Over the book, the reticle is a focus indicator and nothing more.
      const next = reading() ? null : resolve(e.target);
      if (next === hovered) return;
      hovered = next;
      consider();
    };
    const out = () => { hovered = null; consider(); };

    const focusIn = (e: FocusEvent) => {
      const t = e.target;
      let visible = false;
      try { visible = t instanceof Element && t.matches(":focus-visible"); } catch { /* old engine */ }
      if (!visible) return;
      const el = resolve(t);
      if (!el) return;
      window.clearTimeout(linger);
      window.clearTimeout(retarget);
      hovered = null;
      lock(el);
    };
    const focusOut = (e: FocusEvent) => {
      if (e.target !== locked || hovered === locked) return;
      window.clearTimeout(linger);
      linger = window.setTimeout(settle, 160);
    };

    // ── Sparks ─────────────────────────────────────────────────────────────
    let sparkSeed = 1;
    const throwSpark = (x: number, y: number, hold = false) => {
      const svg = spark.current;
      if (!svg) return;
      const lines = svg.querySelectorAll("polyline");
      const bolts = sparkBolts(sparkSeed++ * 2654435761, 26, lines.length / 2);
      // Each bolt is drawn twice: a wide soft stroke under a thin hot one.
      lines.forEach((l, i) => l.setAttribute("points", bolts[i % bolts.length]));
      svg.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      if (hold) { svg.style.opacity = "1"; return; }
      svg.getAnimations().forEach((a) => a.cancel());
      svg.animate(
        [{ opacity: 1 }, { opacity: 1, offset: 0.55 }, { opacity: 0 }],
        { duration: 190, easing: "linear" },
      );
      lines.forEach((l) => {
        l.getAnimations().forEach((a) => a.cancel());
        l.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: 80, easing: "ease-out" });
      });
    };

    const down = (e: PointerEvent) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!still && t) {
        const hot = t.closest<HTMLButtonElement>(SPARKY);
        if (hot && !hot.disabled) throwSpark(e.clientX, e.clientY);
      }
      if (e.pointerType === "touch") {
        // No hover on glass: a tap is measured, briefly.
        const el = reading() ? null : resolve(t);
        window.clearTimeout(linger);
        hovered = null;
        if (el) { lock(el); linger = window.setTimeout(settle, TAP_MS); }
        else settle();
      }
    };

    // ── Rulers ─────────────────────────────────────────────────────────────
    const frameRulers = () => {
      const bar = document.querySelector("[data-app-header]")?.getBoundingClientRect();
      const dock = document.querySelector("[data-mobile-nav]")?.getBoundingClientRect();
      if (!bar || bar.height === 0) { roomEl.removeAttribute("data-rulers"); return; }
      rulerTop = Math.round(bar.bottom);
      roomEl.style.setProperty("--dlr-top", `${rulerTop}px`);
      const bottom = dock && dock.top > rulerTop + 80 ? Math.round(window.innerHeight - dock.top) : 0;
      roomEl.style.setProperty("--dlr-bottom", `${bottom}px`);
      roomEl.setAttribute("data-rulers", "");
    };
    let lx = -1;
    let ly = -1;
    const stopPointer = roomPointer((p) => {
      speed = p.speed;
      if (curX.current) curX.current.style.transform = `translate3d(${p.x.toFixed(1)}px, 0, 0)`;
      if (curY.current) curY.current.style.transform = `translate3d(0, ${(p.y - rulerTop).toFixed(1)}px, 0)`;
      const x = Math.round(p.x);
      const y = Math.max(0, Math.round(p.y - rulerTop));
      if (x !== lx && labX.current) { lx = x; labX.current.textContent = String(x); }
      if (y !== ly && labY.current) { ly = y; labY.current.textContent = String(y); }
      const live = p.inside ? "" : null;
      if ((roomEl.getAttribute("data-live") === "") !== (live === "")) {
        if (live === "") roomEl.setAttribute("data-live", "");
        else roomEl.removeAttribute("data-live");
      }
    }, { ease: 0.34, followFocus: false, rest: () => ({ x: window.innerWidth / 2, y: window.innerHeight / 2 }) });

    const resized = () => { frameRulers(); remeasure(); };
    // A press usually changes something about the thing pressed (its menu
    // opens, it moves); look again once the page has answered.
    let after = 0;
    const clicked = () => { window.clearTimeout(after); after = window.setTimeout(remeasure, 60); };

    frameRulers();
    // The app bar mounts after the room does on a cold load.
    const late = window.setTimeout(frameRulers, 900);
    const later = window.setTimeout(frameRulers, 3000);
    document.addEventListener("pointerover", over, { capture: true, passive: true });
    document.documentElement.addEventListener("pointerleave", out);
    document.addEventListener("focusin", focusIn);
    document.addEventListener("focusout", focusOut);
    document.addEventListener("pointerdown", down, { capture: true, passive: true });
    window.addEventListener("scroll", remeasure, { capture: true, passive: true });
    window.addEventListener("resize", resized);
    window.addEventListener("click", clicked, { passive: true });
    if (pinned === "spark") {
      window.setTimeout(() => throwSpark(window.innerWidth * 0.5, window.innerHeight * 0.45, true), 600);
    }

    return () => {
      stopPointer();
      window.clearTimeout(retarget);
      window.clearTimeout(linger);
      window.clearTimeout(late);
      window.clearTimeout(later);
      window.clearInterval(watch);
      cancelAnimationFrame(measureFrame);
      sizeWatch?.disconnect();
      document.removeEventListener("pointerover", over, { capture: true });
      document.documentElement.removeEventListener("pointerleave", out);
      document.removeEventListener("focusin", focusIn);
      document.removeEventListener("focusout", focusOut);
      document.removeEventListener("pointerdown", down, { capture: true });
      window.removeEventListener("scroll", remeasure, { capture: true });
      window.removeEventListener("resize", resized);
      window.removeEventListener("click", clicked);
      window.clearTimeout(after);
    };
  }, []);

  return (
    <div ref={room} className="cc-room dlr-room" data-over="" aria-hidden="true">
      <div className="dlr-ruler dlr-ruler-x">
        {marks.map((v) => <b key={v} style={{ left: v }}>{v}</b>)}
        <div className="dlr-cursor" ref={curX}><span ref={labX} /></div>
      </div>
      <div className="dlr-ruler dlr-ruler-y">
        {marks.map((v) => <b key={v} style={{ top: v }}>{v}</b>)}
        <div className="dlr-cursor" ref={curY}><span ref={labY} /></div>
      </div>
      <div className="dlr-reticle" ref={reticle}>
        <i /><i /><i /><i />
        <span className="dlr-chip" ref={chip} />
      </div>
      <svg className="dlr-spark" ref={spark} width="64" height="64" viewBox="-32 -32 64 64">
        <polyline className="dlr-bolt-glow" pathLength={1} />
        <polyline className="dlr-bolt-glow" pathLength={1} />
        <polyline className="dlr-bolt-glow" pathLength={1} />
        <polyline className="dlr-bolt" pathLength={1} />
        <polyline className="dlr-bolt" pathLength={1} />
        <polyline className="dlr-bolt" pathLength={1} />
        <circle r="2.2" />
      </svg>
    </div>
  );
};

export default DextersLabRoom;
