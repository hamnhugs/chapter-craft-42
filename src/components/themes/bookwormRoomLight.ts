/**
 * Bookworm Studio's room — the numbers behind the neon (BookwormRoom.tsx,
 * styles/themes/bookworm-room.css). Pure, so the test suite can hold them.
 *
 * The law of this room is NEON: the signs light the street. Tubes hum
 * brighter as the reader comes near, bulbs chase round the things worth
 * pressing, and the dock is the wet pavement the Strip is reflected in.
 *
 * Every layer that can lie over (or leak under) text has its peak alpha here.
 * bookworm-room.css mirrors each as a custom property of the same name
 * (--bw-a-pool: 0.04 …) and src/test/bookwormRoom.test.ts checks both that the
 * stylesheet still says these numbers and that the faintest ink in the theme
 * clears WCAG AA with all of them laid on at once.
 */
export const NEON = {
  /** The pool of sign-light that follows the reader, over the whole page. */
  pool: 0.04,
  /**
   * A rain streak on the glass, at its brightest pixel (layer × stroke). A
   * streak is a pixel wide and gone in a frame, so it is held to a different
   * promise than a standing layer: body ink stays AAA where one crosses it,
   * and the sheets together veil under RAIN_COVER of the page.
   */
  rain: 0.16,
  /** A klieg beam behind the page, at its brightest. Panels (0.88 glass) hide most of it. */
  klieg: 0.07,
  /** Reflections in the wet pavement of the dock, dry and in the rain. */
  wet: 0.3,
  wetRain: 0.42,
  /** How much of a lit tube leaks through the glass of a text field. */
  spill: 0.08,
} as const;

/** The share of the glass a rain sheet's streaks cover (both sheets, generously). */
export const RAIN_COVER = 0.015;
/** How much of what is behind a panel shows through it (index.css: rgba(23,20,58,0.88)). */
export const PANEL_LEAK = 0.12;

/** The three tubes. Mirrored as --bw-magenta / --bw-cyan / --bw-gold in index.css. */
export const TUBES = { magenta: "#ff3d9a", cyan: "#2ee6ff", gold: "#ffc94d", white: "#f4f0ff" } as const;

/** How far from a tube (px, edge to pointer) the hum can still be seen. */
export const HUM_REACH = 190;

/** Everything bookworm-room.css gives a tube to. */
export const HUM_SELECTOR = [
  ".cc-deck",
  ".cc-card:not([data-paper='open'])",
  ".message-bubble-ai",
  "textarea",
  "input:not([type='checkbox']):not([type='radio']):not([type='range']):not([type='file']):not([type='color'])",
].join(",");

export interface Box { left: number; top: number; right: number; bottom: number }

/** Squared distance from a point to a box; 0 inside it. */
export function distance2(box: Box, x: number, y: number): number {
  const dx = Math.max(box.left - x, 0, x - box.right);
  const dy = Math.max(box.top - y, 0, y - box.bottom);
  return dx * dx + dy * dy;
}

/** Whether the tube round `box` can be seen humming from (x, y). */
export const withinHum = (box: Box, x: number, y: number, reach = HUM_REACH): boolean =>
  distance2(box, x, y) < reach * reach;

/** `?room=` states this room answers to. */
export type BookwormRoomState = "rain" | "clear" | null;
export function roomState(raw: string | null): BookwormRoomState {
  return raw === "rain" || raw === "clear" ? raw : null;
}
