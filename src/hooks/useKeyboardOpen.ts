import { useEffect } from "react";
import { isTouchPrimary } from "@/lib/focusPolicy";
import { isKeyboardOpen, isTextEntry } from "@/lib/keyboardOpen";

const CLASS = "cc-keyboard-open";

/**
 * Toggles `cc-keyboard-open` on <html> while the on-screen keyboard is up, so
 * styles/arena.css can move the dock out of the way. Mounted once, by the app
 * shell. Touches nothing but that one class, never focuses anything (Android
 * soft-keyboard rule), coalesces bursts of events into one rAF.
 */
export function useKeyboardOpen(): void {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const root = document.documentElement;
    const vv = window.visualViewport;
    let baselineWidth = window.innerWidth;
    let baselineHeight = window.innerHeight;
    let frame = 0;
    let open = false;

    const apply = () => {
      frame = 0;
      const w = window.innerWidth;
      const h = window.innerHeight;
      // A new width means a new window shape (rotation, split-screen
      // divider, fold): start the "no keyboard" baseline again.
      if (w !== baselineWidth) {
        baselineWidth = w;
        baselineHeight = h;
      }
      const textFocused = isTextEntry(document.activeElement);
      // With nothing focused no keyboard can be up, so this height IS the
      // baseline; while typing it can only grow (keyboard closed by hand).
      if (!textFocused || h > baselineHeight) baselineHeight = h;
      const next = isKeyboardOpen({
        textFocused,
        touchPrimary: isTouchPrimary(),
        layoutHeight: h,
        visualHeight: vv?.height,
        baselineHeight,
      });
      if (next !== open) {
        open = next;
        root.classList.toggle(CLASS, open);
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };

    window.addEventListener("resize", schedule);
    vv?.addEventListener("resize", schedule);
    document.addEventListener("focusin", schedule);
    document.addEventListener("focusout", schedule);
    return () => {
      window.removeEventListener("resize", schedule);
      vv?.removeEventListener("resize", schedule);
      document.removeEventListener("focusin", schedule);
      document.removeEventListener("focusout", schedule);
      if (frame) cancelAnimationFrame(frame);
      root.classList.remove(CLASS);
    };
  }, []);
}
