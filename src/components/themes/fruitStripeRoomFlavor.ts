/**
 * Fruit Stripe's room — the pure half (FruitStripeRoom.tsx, docs/theme-rooms.md).
 *
 * The room's law is FLAVOR. Everything is wrapper and sticker, and like the
 * gum, it is at its best the moment it is unwrapped: the printed stripes are
 * full strength while the reader is doing things and fade when they stop,
 * until the next thing they do — a fresh stick — snaps the colour back.
 *
 * Only the DECORATION fades (the stripe bar, the shelf's stick of gum, the
 * wrapper in the app bar). Text, controls and covers never do.
 *
 * Numbers here are mirrored by src/styles/themes/fruit-stripe-room.css and
 * pinned by src/test/fruitStripeRoom.test.ts.
 */

export const FLAVOR = {
  /** After an action the stripes stay at full strength this long (ms). */
  hold: 8_000,
  /** Then fade for this long (ms), as one CSS transition. */
  fade: 90_000,
  /** Saturation the stripes fade down to. Never grey: it is still gum. */
  floor: 0.55,
  /** Below this the next fresh stick is worth a burst of juice. */
  burstBelow: 0.9,
} as const;

/** How strong the flavour is `ms` after the last fresh stick: 1 → FLAVOR.floor. */
export function freshnessAt(ms: number): number {
  if (!(ms > FLAVOR.hold)) return 1;
  const t = Math.min((ms - FLAVOR.hold) / FLAVOR.fade, 1);
  return 1 - (1 - FLAVOR.floor) * t;
}

export type FlavorPhase = "fresh" | "fading" | "gone";

export function phaseAt(ms: number): FlavorPhase {
  if (!(ms > FLAVOR.hold)) return "fresh";
  return ms >= FLAVOR.hold + FLAVOR.fade ? "gone" : "fading";
}

/** What the room knows about something the reader just did. */
export interface Deed {
  type: "click" | "keydown";
  key?: string;
  /** The reader pressed a button, link, tab, menu item, switch or option. */
  onControl: boolean;
  /** The reader is in a text field. */
  inField: boolean;
  /** …and that field is a multi-line one, where Enter is just a new line. */
  multiline?: boolean;
  shift?: boolean;
}

/** Elements a press on which counts as doing something. */
export const CONTROL_SELECTOR =
  "button, a[href], [role='button'], [role='tab'], [role='menuitem'], [role='option'], [role='switch'], [role='radio'], summary";

/**
 * Is this a fresh stick? Doing something is; fidgeting is not. Moving the
 * pointer, scrolling, typing a sentence and clicking on bare paper all leave
 * the flavour where it was. Pressing a control does it, and so does sending
 * (Enter in a field — Shift+Enter in a multi-line one is only a new line).
 */
export function isFreshStick(d: Deed): boolean {
  if (d.type === "click") return d.onControl;
  if (d.key !== "Enter") return false;
  if (d.onControl) return true;
  return d.inField && !(d.multiline && d.shift);
}

/**
 * The foil. It is a highlight laid OVER a sticker's solid fill, so each kind
 * has a peak alpha it may not pass: where the faintest text on that sticker
 * still clears WCAG AA under the brightest band plus the glint.
 *
 *  - `dark`: white type on cherry stickers (the gum-stick buttons, the hour
 *    badges). White on cherry ink is only 6:1, so the foil here is mid-light
 *    and the sticker under it is printed a shade deeper (`base`).
 *  - `light`: ink type on the pale stickers (the "5 FLAVORS" tag, the active
 *    tab's pill). Ink has contrast to burn, so this is the vivid one.
 */
export const FOIL = {
  /** How far the glint reaches past a sticker's edge before it lets go (px). */
  reach: 180,
  /** Hues are OKLCH degrees. Violet → gold only: green and blue over red are mud. */
  dark: { hues: [295, 325, 355, 25, 55, 85], l: 0.72, c: 0.14, alpha: 0.32, glint: 0.08, base: "#A81826" },
  /** One even turn of the wheel. */
  light: { hues: [15, 75, 135, 195, 255, 315], l: 0.82, c: 0.085, alpha: 0.6, glint: 0.35 },
} as const;

/** The five flavours at brand strength, in wrapper order — the juice. */
export const JUICE = ["#E63946", "#F4844D", "#F4C95D", "#6BBF59", "#EE7B9E"] as const;

export interface Crystal {
  color: string;
  /** Where it lands, relative to the press (px). Up and out, then gravity. */
  dx: number;
  dy: number;
  /** Total spin, degrees. */
  spin: number;
}

/**
 * One burst: five crystals, one per flavour, fanned upward. `seed` (0..1)
 * turns the fan a little so two bursts in a row are not the same picture.
 */
export function juiceBurst(seed = 0): Crystal[] {
  const turn = (seed - 0.5) * 24; // ±12°
  return JUICE.map((color, i) => {
    // -150° … -30°: a fan over the top of the press, never downward.
    const deg = -150 + (120 / (JUICE.length - 1)) * i + turn;
    const rad = (deg * Math.PI) / 180;
    const far = 30 + ((i * 7 + Math.round(seed * 10)) % 3) * 7; // 30 | 37 | 44
    return {
      color,
      dx: Math.round(Math.cos(rad) * far),
      dy: Math.round(Math.sin(rad) * far),
      spin: (i % 2 ? -1 : 1) * (70 + i * 25),
    };
  });
}
