import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isTouchPrimary } from "@/lib/focusPolicy";
import { bodyPxFor, restFromDrag, sidePxFor, stepRest, useWidgetSurface, widgetSurface } from "@/lib/widgetSurface";
import { getWidgetPlugin } from "@/plugins/registry";
import type { WidgetHost, WidgetPlugin, WidgetRest } from "@/plugins/types";

/**
 * The live widget view in Chat, and the bar that slides it.
 *
 * WHERE IT SITS. Above the composer, under the transcript: the composer stays
 * the bottom-most thing on screen, because a phone's keyboard covers whatever
 * is at the bottom and a widget down there would vanish every time someone
 * typed. On a wide screen the view is a column beside the chat instead
 * (`WidgetSide`), since width is the spare dimension on a laptop and height is
 * not.
 *
 * THE BAR HAS STOPS. One line (peek), about half, all of it. Dragging the bar
 * is an extra: every stop is also one tap on a button and one arrow key, which
 * is what WCAG 2.2 SC 2.5.7 (Dragging Movements) asks for, and a bar left a
 * few pixels from useful is nobody's intention anyway.
 *
 * THE DRAG WRITES NO REACT STATE. The height goes straight onto the element
 * while the finger moves and is committed once, on release, as a stop. The
 * transcript above is a long list of markdown; re-rendering it per pointer
 * event is the cost WorkspaceResizeHandle documents and avoids the same way.
 *
 * There is no iframe in here and never a second copy: this component and
 * `WidgetSide` are never both showing a view at once.
 */

export interface WidgetDockProps {
  /** The live view is a column beside the chat; this then shows only the peek bar. */
  side: boolean;
  /** The transcript's box: the room the view may grow into is its height plus the view's own. */
  roomRef: React.RefObject<HTMLElement>;
  hostFor: (pluginId: string) => WidgetHost;
}

const BAR_PX = 44;
const TAP_SLOP_PX = 6;

/** A hook per plugin would break the rules of hooks if the plugin changed, so
 *  the line is its own component, keyed by plugin. */
const PeekLine: React.FC<{ plugin: WidgetPlugin }> = ({ plugin }) => <>{plugin.usePeek()}</>;

const REST_LABEL: Record<WidgetRest, string> = { peek: "one line", half: "half", full: "full height" };

const WidgetDock: React.FC<WidgetDockProps> = ({ side, roomRef, hostFor }) => {
  const { plugin: pluginId, rest: storedRest } = useWidgetSurface();
  const plugin = getWidgetPlugin(pluginId);
  const bodyRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLElement>(null);
  /** The composer has focus on a touch device: the keyboard is up, so the view
   *  folds to its bar and comes back when the keyboard goes. */
  const [typing, setTyping] = useState(false);
  const rest: WidgetRest = side || typing ? "peek" : storedRest;
  const sideRef = useRef(side);
  sideRef.current = side;
  const restRef = useRef(rest);
  restRef.current = rest;

  const drag = useRef<{ id: number; startY: number; basePx: number; room: number; lastY: number; lastT: number; v: number; moved: boolean; onTitle: boolean } | null>(null);

  const room = useCallback((): number => {
    const r = roomRef.current?.clientHeight ?? 0;
    const b = bodyRef.current?.clientHeight ?? 0;
    return r + b;
  }, [roomRef]);

  const paint = useCallback((px: number) => {
    const el = bodyRef.current;
    if (el) el.style.height = `${Math.max(0, Math.round(px))}px`;
  }, []);

  // The stop decides the height; the column changing size re-decides it.
  useLayoutEffect(() => {
    if (!plugin) return;
    paint(bodyPxFor(rest, room()));
    // The room is the transcript's height plus the view's own, so painting
    // the view never changes it: this settles in one pass and cannot loop.
    // It does change when the window, the composer or a header strip does.
    const box = roomRef.current;
    if (!box || typeof ResizeObserver === "undefined") return;
    let last = room();
    let frame = 0;
    const ro = new ResizeObserver(() => {
      if (drag.current) return;
      const now = room();
      if (now === last) return;
      last = now;
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = 0;
        paint(bodyPxFor(restRef.current, room()));
      });
    });
    ro.observe(box);
    return () => {
      if (frame) cancelAnimationFrame(frame);
      ro.disconnect();
    };
  }, [plugin, rest, paint, room, roomRef]);

  // Keyboard up on a phone → fold; keyboard down → as it was.
  useEffect(() => {
    if (!plugin || !isTouchPrimary()) return;
    const col = dockRef.current?.parentElement;
    if (!col) return;
    const isField = (t: EventTarget | null) => t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && t.type !== "checkbox" && t.type !== "radio");
    const onIn = (e: FocusEvent) => { if (isField(e.target)) setTyping(true); };
    const onOut = (e: FocusEvent) => { if (isField(e.target)) setTyping(false); };
    col.addEventListener("focusin", onIn);
    col.addEventListener("focusout", onOut);
    return () => {
      col.removeEventListener("focusin", onIn);
      col.removeEventListener("focusout", onOut);
    };
  }, [plugin]);

  // The phone's Back button folds an open view instead of leaving the app.
  const pushedRef = useRef(false);
  useEffect(() => {
    if (!isTouchPrimary() || side) return;
    const open = !!plugin && storedRest !== "peek";
    if (open && !pushedRef.current) {
      try {
        history.pushState({ ...(history.state ?? {}), ccWidget: 1 }, "");
        pushedRef.current = true;
      } catch { /* a sandboxed frame: Back simply does what it did */ }
    } else if (!open && pushedRef.current) {
      pushedRef.current = false;
      try { if (history.state?.ccWidget) history.back(); } catch { /* noop */ }
    }
    const onPop = () => {
      if (!pushedRef.current) return;
      pushedRef.current = false;
      widgetSurface.setRest("peek");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [plugin, storedRest, side]);

  // ── the drag ────────────────────────────────────────────────────────────

  /** What a tap on the title does; set each render, called from endDrag. */
  const toggleRef = useRef<() => void>(() => {});

  const onPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    // The small buttons are only buttons. The title is both: a tap toggles it,
    // a drag that starts on it slides the bar, since it covers most of the bar.
    if ((e.target as HTMLElement).closest(".cc-widget-bar-btn")) return;
    const r = room();
    drag.current = { id: e.pointerId, startY: e.clientY, basePx: bodyRef.current?.clientHeight ?? 0, room: r, lastY: e.clientY, lastT: e.timeStamp, v: 0, moved: false, onTitle: !!(e.target as HTMLElement).closest(".cc-widget-bar-main") };
    // Captured at once: a quick flick leaves a 44px bar within one frame, and
    // without capture the bar would never hear the move. Capture also sends the
    // click that follows to the bar, so a plain tap on the title is finished by
    // hand in endDrag (and the title's own onClick answers only the keyboard).
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* the moves still arrive while over the bar */ }
  }, [room]);

  const onPointerMove = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dy = d.startY - e.clientY; // up is larger
    if (sideRef.current || (!d.moved && Math.abs(dy) < TAP_SLOP_PX)) return;
    if (!d.moved) {
      d.moved = true;
      dockRef.current?.setAttribute("data-dragging", "true");
    }
    const dt = e.timeStamp - d.lastT;
    if (dt > 0) d.v = (d.lastY - e.clientY) / dt;
    d.lastY = e.clientY;
    d.lastT = e.timeStamp;
    paint(Math.min(d.room, Math.max(0, d.basePx + dy)));
  }, [paint]);

  const endDrag = useCallback((e: React.PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = null;
    dockRef.current?.removeAttribute("data-dragging");
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already gone */ }
    if (!d.moved) {
      if (!cancelled && d.onTitle) toggleRef.current();
      return;
    }
    const next = cancelled ? restRef.current : restFromDrag(bodyRef.current?.clientHeight ?? 0, d.room, restRef.current, d.v);
    // Paint the stop even when it is the one we started from: the store will
    // not change, so no effect would otherwise put the bar back.
    paint(bodyPxFor(next, d.room));
    widgetSurface.setRest(next);
  }, [paint]);

  const onKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === "ArrowUp") { e.preventDefault(); widgetSurface.setRest(stepRest(restRef.current, 1)); }
    else if (e.key === "ArrowDown") { e.preventDefault(); widgetSurface.setRest(stepRest(restRef.current, -1)); }
    else if (e.key === "Home") { e.preventDefault(); widgetSurface.setRest("full"); }
    else if (e.key === "End" || e.key === "Escape") { e.preventDefault(); widgetSurface.setRest("peek"); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); widgetSurface.setRest(restRef.current === "peek" ? "half" : "peek"); }
  }, []);

  toggleRef.current = () => widgetSurface.setRest(storedRest === "peek" ? "half" : "peek");

  if (!plugin) return null;
  // Beside the chat and open: the column has its own header, so no second bar.
  if (side && storedRest !== "peek") return null;

  const Surface = plugin.Surface;
  const missing = plugin.unavailable();
  const openTo = (r: WidgetRest) => (side ? widgetSurface.setRest(r === "peek" ? "peek" : r) : widgetSurface.setRest(r));

  return (
    <section ref={dockRef} className="cc-widget-dock" data-rest={rest} data-side={side || undefined} aria-label={plugin.title}>
      <div
        className="cc-widget-bar"
        role="separator"
        tabIndex={0}
        aria-orientation="horizontal"
        aria-label={`${plugin.title}: ${REST_LABEL[rest]}. Arrow keys resize.`}
        aria-valuemin={0}
        aria-valuemax={2}
        aria-valuenow={rest === "peek" ? 0 : rest === "half" ? 1 : 2}
        aria-valuetext={REST_LABEL[rest]}
        style={{ minHeight: BAR_PX }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(e) => endDrag(e, false)}
        onPointerCancel={(e) => endDrag(e, true)}
        onKeyDown={onKeyDown}
      >
        {!side && <span className="cc-widget-grip" aria-hidden />}
        <button type="button" className="cc-widget-bar-main" onClick={(e) => { if (e.detail === 0) toggleRef.current(); }} aria-expanded={rest !== "peek"}>
          <span className="material-symbols-outlined" aria-hidden>{plugin.icon}</span>
          <span className="cc-widget-bar-line">{rest === "peek" ? (missing ? plugin.title : <PeekLine key={plugin.id} plugin={plugin} />) : plugin.title}</span>
        </button>
        {!side && rest !== "peek" && (
          <button type="button" className="cc-widget-bar-btn" onClick={() => openTo(stepRest(rest, -1))} aria-label="Smaller" title="Smaller">
            <span className="material-symbols-outlined" aria-hidden>keyboard_arrow_down</span>
          </button>
        )}
        {rest !== "full" && (
          <button type="button" className="cc-widget-bar-btn" onClick={() => openTo(stepRest(rest, 1))} aria-label={rest === "peek" ? `Open ${plugin.title}` : "Larger"} title={rest === "peek" ? "Open" : "Larger"}>
            <span className="material-symbols-outlined" aria-hidden>keyboard_arrow_up</span>
          </button>
        )}
        <button type="button" className="cc-widget-bar-btn" onClick={() => widgetSurface.close()} aria-label={`Close ${plugin.title}`} title="Close">
          <span className="material-symbols-outlined" aria-hidden>close</span>
        </button>
      </div>
      {!side && (
        <div ref={bodyRef} className="cc-widget-body" aria-hidden={rest === "peek" || undefined} {...(rest === "peek" ? { inert: "" as unknown as boolean } : {})}>
          {missing ? <p className="cc-cal-empty">{missing}</p> : <Surface rest={rest} side={false} host={hostFor(plugin.id)} />}
        </div>
      )}
    </section>
  );
};

/**
 * The same live view as a column beside the chat, for screens with width to
 * spare. Two widths (half, full); "one line" folds it back to the bar above
 * the composer.
 */
export const WidgetSide: React.FC<{ viewportWidth: number; hostFor: (pluginId: string) => WidgetHost }> = ({ viewportWidth, hostFor }) => {
  const { plugin: pluginId, rest } = useWidgetSurface();
  const plugin = getWidgetPlugin(pluginId);
  if (!plugin || rest === "peek") return null;
  const Surface = plugin.Surface;
  const missing = plugin.unavailable();
  return (
    <aside className="cc-widget-side" style={{ width: sidePxFor(rest, viewportWidth) }} aria-label={plugin.title} data-rest={rest}>
      <div className="cc-widget-bar" style={{ minHeight: BAR_PX }}>
        <span className="cc-widget-bar-main" data-static>
          <span className="material-symbols-outlined" aria-hidden>{plugin.icon}</span>
          <span className="cc-widget-bar-line">{plugin.title}</span>
        </span>
        <button type="button" className="cc-widget-bar-btn" onClick={() => widgetSurface.setRest(rest === "full" ? "half" : "full")} aria-label={rest === "full" ? "Narrower" : "Wider"} title={rest === "full" ? "Narrower" : "Wider"}>
          <span className="material-symbols-outlined" aria-hidden>{rest === "full" ? "chevron_right" : "chevron_left"}</span>
        </button>
        <button type="button" className="cc-widget-bar-btn" onClick={() => widgetSurface.setRest("peek")} aria-label="Fold to one line" title="Fold to one line">
          <span className="material-symbols-outlined" aria-hidden>keyboard_arrow_down</span>
        </button>
        <button type="button" className="cc-widget-bar-btn" onClick={() => widgetSurface.close()} aria-label={`Close ${plugin.title}`} title="Close">
          <span className="material-symbols-outlined" aria-hidden>close</span>
        </button>
      </div>
      <div className="cc-widget-body cc-widget-body--side">
        {missing ? <p className="cc-cal-empty">{missing}</p> : <Surface rest={rest} side host={hostFor(plugin.id)} />}
      </div>
    </aside>
  );
};

export default WidgetDock;
