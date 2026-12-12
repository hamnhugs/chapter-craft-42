/**
 * Is the on-screen keyboard up? — the pure half of useKeyboardOpen.
 *
 * There is no "keyboard open" event on the web. With
 * `interactive-widget=resizes-content` (index.html) Chrome and Firefox on
 * Android shrink the WHOLE page when the keyboard opens, so the signal is:
 * a text field has focus AND the window got much shorter than the tallest
 * height we have seen at this same width. Without the meta tag (Safari) only
 * the visual viewport shrinks, so the smaller of the two heights is used.
 *
 * A divider drag in split screen also changes height, but only rarely while a
 * text field is focused — and blur always clears the state — so the worst
 * case is the dock stepping aside while the user is typing anyway.
 */

/** A keyboard takes at least this much; browser toolbars sliding away do not.
 *  In a short window (a split-screen third is ~260px) the cut-off scales down
 *  to 30% of the window, but never below 80px. */
export const KEYBOARD_MIN_PX = 120;
const KEYBOARD_FLOOR_PX = 80;
export const keyboardThreshold = (baseline: number): number =>
  Math.max(KEYBOARD_FLOOR_PX, Math.min(KEYBOARD_MIN_PX, Math.round(baseline * 0.3)));

export interface KeyboardSample {
  /** A text input / textarea / contenteditable has focus. */
  textFocused: boolean;
  /** Primary pointer is touch — a mouse-and-keyboard window never has one. */
  touchPrimary: boolean;
  /** window.innerHeight now. */
  layoutHeight: number;
  /** visualViewport.height now, or undefined where there is none. */
  visualHeight?: number;
  /** Tallest innerHeight seen at the current width (the "no keyboard" height). */
  baselineHeight: number;
}

export function isKeyboardOpen(s: KeyboardSample): boolean {
  if (!s.textFocused || !s.touchPrimary) return false;
  if (!(s.baselineHeight > 0) || !(s.layoutHeight > 0)) return false;
  const visible =
    s.visualHeight != null && s.visualHeight > 0
      ? Math.min(s.layoutHeight, s.visualHeight)
      : s.layoutHeight;
  return s.baselineHeight - visible >= keyboardThreshold(s.baselineHeight);
}

export function isTextEntry(el: Element | null): boolean {
  if (!el) return false;
  if ((el as HTMLElement).isContentEditable) return true;
  const tag = el.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag !== "INPUT") return false;
  const type = ((el as HTMLInputElement).type || "text").toLowerCase();
  return !["button", "checkbox", "radio", "range", "color", "file", "submit", "reset", "image", "hidden"].includes(type);
}
