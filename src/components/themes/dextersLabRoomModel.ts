/**
 * Dexter's Laboratory — the room's one law: EVERYTHING IS BEING MEASURED.
 *
 * The pure half of DextersLabRoom.tsx, so the test suite can pin it down:
 * what the reticle may lock on to, what its readout says, where the readout
 * chip sits so it never lies over the thing it is measuring, and the shape of
 * the spark a primary action throws.
 */
import { DL } from "./DextersLabSignal";

export interface Box { left: number; top: number; width: number; height: number }
export interface Size { width: number; height: number }

/** Anything the reticle may lock on to. */
export const TARGETS = [
  "button", "a[href]", "input:not([type='hidden'])", "textarea", "select", "summary",
  "[role='tab']", "[role='radio']", "[role='switch']", "[role='checkbox']", "[role='slider']",
  "[role='button']", "[data-deck-card]",
].join(",");

/**
 * Where it stands down. Menus and lists already light the row under the
 * pointer, and a chip hanging off a row would cover the next one; the room's
 * own layer and anything marked `data-no-reticle` are never measured.
 */
export const NO_TARGETS = "[role='menu'], [role='listbox'], [role='tooltip'], [cmdk-root], [data-no-reticle], .dlr-room";

/** Primary actions — the ones that throw a spark when pressed. */
export const SPARKY = "button.bg-primary, button.bg-accent, button[data-sticker-btn], .cc-btn3d:not([data-tone])";

/** The readout's two inks, and the chip they are printed on. */
export const READOUT = { calm: DL.cyan, hot: DL.pink, chip: DL.well } as const;

/** How far outside the element's box the brackets stand. */
export const PAD = 4;
/** Around keyboard focus they stand further off, clear of the focus ring and its glow. */
export const FOCUS_PAD = 9;
/** Gap between the brackets and the readout chip. */
export const CHIP_GAP = 3;
export const CHIP_H = 14;
/** Target changes wait this long, so a sweep across a deck does not strobe. */
export const RETARGET_MS = 60;
/** Eased pointer speed (px/frame) above which the reticle will not re-target. */
export const TOO_FAST = 9;
/** How long the reticle lingers once nothing is under the pointer. */
export const LINGER_MS = 900;
/** How long it shows after a tap on a touch screen. */
export const TAP_MS = 1100;

export interface PartInfo {
  tag: string;
  role?: string | null;
  type?: string | null;
  deckCard?: boolean;
}

/** The part number stamped on the readout — what kind of thing is locked. */
export function partTag(p: PartInfo): string {
  if (p.deckCard) return "CARD";
  switch (p.role) {
    case "tab": return "TAB";
    case "switch": return "SW";
    case "radio": return "OPT";
    case "checkbox": return "CHK";
    case "slider": return "DIAL";
    case "button": return "BTN";
  }
  switch (p.tag.toLowerCase()) {
    case "a": return "LINK";
    case "textarea": return "INPUT";
    case "select": return "SEL";
    case "summary": return "FOLD";
    case "input":
      if (p.type === "checkbox") return "CHK";
      if (p.type === "radio") return "OPT";
      if (p.type === "range") return "DIAL";
      return "INPUT";
    default: return "BTN";
  }
}

/** `BTN 142×44` — whole CSS pixels, as a caliper would report them. */
export function readout(tag: string, size: Size): string {
  return `${tag} ${Math.round(size.width)}×${Math.round(size.height)}`;
}

/** A chip's width for a given readout (9px mono, ~5.4px a glyph, 5px padding each side). */
export function chipWidth(text: string): number {
  return Math.ceil(text.length * 5.4) + 10;
}

/**
 * Whether a box is worth locking on to: big enough to bracket, and not so
 * big that the reticle would simply frame the page (a full-width textarea
 * that fills the window, a card-sized wrapper button).
 */
export function lockable(box: Box, vp: Size): boolean {
  if (box.width < 12 || box.height < 12) return false;
  if (box.left >= vp.width || box.top >= vp.height || box.left + box.width <= 0 || box.top + box.height <= 0) return false;
  return !(box.width > vp.width * 0.92 && box.height > vp.height * 0.55);
}

/** The reticle's own box: the element's, stood off by PAD. */
export function reticleBox(box: Box, pad = PAD): Box {
  return { left: box.left - pad, top: box.top - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
}

/** The reticle's corner radius: the element's, carried out by PAD, never more than half the short side. */
export function reticleRadius(elementRadius: number, box: Box, pad = PAD): number {
  const r = Math.max(2, elementRadius + pad);
  return Math.min(r, (Math.min(box.width, box.height) + pad * 2) / 2);
}

export interface ChipPlace {
  /** Offset of the chip's top-left corner from the reticle's. */
  x: number;
  y: number;
  side: "below" | "above" | "inside";
}

/**
 * Where the readout chip goes. Always OUTSIDE the box it measures: under it
 * by preference, over it when there is no room below, and kept inside the
 * viewport sideways. Only when the box fills the window top to bottom does
 * the chip tuck inside its lower-left corner.
 */
export function placeChip(ret: Box, chip: Size, vp: Size): ChipPlace {
  const margin = 2;
  const maxLeft = vp.width - chip.width - margin;
  const left = Math.max(margin, Math.min(ret.left, maxLeft));
  const below = ret.top + ret.height + CHIP_GAP;
  const above = ret.top - CHIP_GAP - chip.height;
  let top: number;
  let side: ChipPlace["side"];
  if (below + chip.height <= vp.height - margin) { top = below; side = "below"; }
  else if (above >= margin) { top = above; side = "above"; }
  else { top = ret.top + ret.height - chip.height - PAD - 2; side = "inside"; }
  return { x: left - ret.left, y: top - ret.top, side };
}

/** Whether the pointer is still enough to lock on. */
export const steady = (speed: number): boolean => speed <= TOO_FAST;

// ── Sparks ──────────────────────────────────────────────────────────────────

/** A small deterministic generator, so a seed always throws the same arc. */
function rng(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/**
 * One spark: a few jagged bolts leaving the press point, each an SVG
 * polyline `points` string in a box centred on (0,0). Bolts never leave
 * `reach` — the spark is a wink at the fingertip, not a flash on the screen.
 */
export function sparkBolts(seed: number, reach = 26, bolts = 3): string[] {
  const rand = rng(seed);
  const base = rand() * Math.PI * 2;
  const out: string[] = [];
  for (let b = 0; b < bolts; b++) {
    const angle = base + (b / bolts) * Math.PI * 2 + (rand() - 0.5) * 0.9;
    const len = reach * (0.6 + rand() * 0.4);
    const steps = 4;
    const pts: string[] = ["0,0"];
    for (let i = 1; i <= steps; i++) {
      const along = (len * i) / steps;
      // Jitter across the bolt's direction; none at the tip's far limit.
      const across = i === steps ? 0 : (rand() - 0.5) * len * 0.34;
      const x = Math.cos(angle) * along - Math.sin(angle) * across;
      const y = Math.sin(angle) * along + Math.cos(angle) * across;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    out.push(pts.join(" "));
  }
  return out;
}

/** Ruler labels: one every `every` px, up to `max`. */
export function rulerMarks(max: number, every = 100): number[] {
  const out: number[] = [];
  for (let v = every; v <= max; v += every) out.push(v);
  return out;
}
