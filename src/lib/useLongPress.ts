import { useCallback, useEffect, useRef } from "react";

/**
 * Press and hold → onLongPress; a plain tap still clicks.
 *
 * Pointer events cover touch, pen and mouse in one path. The hold is
 * cancelled when the finger moves more than a few pixels (the user is
 * scrolling the list), and the click that the browser fires after a
 * completed hold is swallowed so a hold never ALSO opens the row.
 * Right-click (contextmenu) is treated as a hold on desktop.
 */
export function useLongPress<T>(onLongPress: (target: T) => void, { delay = 450, moveTolerance = 10 } = {}) {
  const timer = useRef<number | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const fired = useRef(false);
  const cb = useRef(onLongPress);
  cb.current = onLongPress;

  const clear = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    start.current = null;
  }, []);

  useEffect(() => clear, [clear]);

  return useCallback(
    (target: T) => ({
      onPointerDown: (e: React.PointerEvent) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        fired.current = false;
        start.current = { x: e.clientX, y: e.clientY };
        if (timer.current !== null) window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => {
          timer.current = null;
          fired.current = true;
          try { navigator.vibrate?.(12); } catch { /* not supported */ }
          cb.current(target);
        }, delay);
      },
      onPointerMove: (e: React.PointerEvent) => {
        const s = start.current;
        if (!s) return;
        if (Math.abs(e.clientX - s.x) > moveTolerance || Math.abs(e.clientY - s.y) > moveTolerance) clear();
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
      onContextMenu: (e: React.MouseEvent) => {
        // Touch browsers fire contextmenu on a long press too; the timer has
        // already handled (or is about to handle) that one.
        e.preventDefault();
        if (fired.current || timer.current !== null) return;
        cb.current(target);
      },
      onClickCapture: (e: React.MouseEvent) => {
        if (fired.current) {
          fired.current = false;
          e.preventDefault();
          e.stopPropagation();
        }
      },
    }),
    [clear, delay, moveTolerance],
  );
}
