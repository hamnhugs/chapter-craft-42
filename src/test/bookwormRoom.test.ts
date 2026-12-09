/**
 * Bookworm Studio's room lays light over the page — a pool of sign-light under
 * the reader's hand, rain on the glass, kliegs behind, reflections in the dock.
 * The promise is the Scriptorium's: the light never costs the reader the text.
 * Every layer is composited here at its peak, all at once, and the faintest
 * ink in the theme has to clear WCAG AA under it; and the stylesheet has to
 * still be using the numbers that were measured.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { distance2, HUM_REACH, NEON, PANEL_LEAK, RAIN_COVER, roomState, TUBES, withinHum } from "@/components/themes/bookwormRoomLight";
import { getTheme } from "@/lib/themes";
import { contrastRatio, hexToRgb, hslToRgb, parseHslTriplet, type Rgb } from "@/lib/oklch";

const css = readFileSync(resolve(__dirname, "../styles/themes/bookworm-room.css"), "utf8");
const theme = getTheme("bookworm-studio");
const token = (name: string): Rgb => hslToRgb(parseHslTriplet(theme.tokens[name])!);
const hex = (h: string): Rgb => hexToRgb(h)!;
/** `over` laid on `under` at `alpha`, in sRGB as the compositor does it. */
const lay = (under: Rgb, over: Rgb, alpha: number): Rgb => ({
  r: under.r * (1 - alpha) + over.r * alpha,
  g: under.g * (1 - alpha) + over.g * alpha,
  b: under.b * (1 - alpha) + over.b * alpha,
});

const KLIEG = hex("#cdd6ff");
const RAIN = hex("#cfe6ff");
const POOLS = [hex(TUBES.magenta), hex(TUBES.cyan)];

describe("the stylesheet uses the measured numbers", () => {
  it.each([
    ["--bw-a-pool", NEON.pool],
    ["--bw-a-rain", NEON.rain],
    ["--bw-a-klieg", NEON.klieg],
    ["--bw-a-wet", NEON.wet],
    ["--bw-a-wet-rain", NEON.wetRain],
    ["--bw-a-spill", NEON.spill],
  ])("%s", (name, value) => {
    expect(css).toContain(`${name}: ${value};`);
  });

  it("draws the rain no brighter than its number (stroke × sheet)", () => {
    expect(css).toContain("stroke-opacity='.55'");
    expect(css).toContain("opacity: calc(var(--bw-a-rain) / 0.55);");
  });

  it("keeps the two halves of the pool under the whole", () => {
    // Two overlapping lights at half the peak each: even where both are at
    // their brightest at once they stay under it.
    expect(css.match(/calc\(var\(--bw-a-pool\) \* 0\.5\)/g)).toHaveLength(2);
    expect(1 - (1 - NEON.pool * 0.5) ** 2).toBeLessThanOrEqual(NEON.pool);
  });
});

describe("the light never costs the text", () => {
  // [ink, ground] pairs that sit under the full-page layers.
  const PAIRS: [string, string, number][] = [
    ["--foreground", "--background", 7],
    ["--foreground", "--card", 7],
    ["--muted-foreground", "--background", 4.5],
    ["--muted-foreground", "--card", 4.5],
    ["--on-surface-variant", "--surface-container-highest", 4.5],
    ["--primary", "--background", 4.5],
    ["--accent", "--background", 4.5],
    ["--accent", "--card", 4.5],
    ["--tertiary", "--background", 4.5],
  ];

  it.each(PAIRS)("%s on %s under klieg + pool + the rain's veil", (ink, ground, min) => {
    // The klieg is behind the page: it lights the canvas, and only leaks
    // through a panel. The pool and the rain are over ink and ground alike.
    const behind = ground === "--background" ? NEON.klieg : NEON.klieg * PANEL_LEAK;
    for (const pool of POOLS) {
      let bg = lay(token(ground), KLIEG, behind);
      let fg = token(ink);
      for (const [over, a] of [[pool, NEON.pool], [RAIN, NEON.rain * RAIN_COVER]] as const) {
        bg = lay(bg, over, a);
        fg = lay(fg, over, a);
      }
      expect(contrastRatio(fg, bg), `${ink} on ${ground}`).toBeGreaterThanOrEqual(min);
    }
  });

  it("keeps body ink AAA even on the pixel a rain streak is crossing", () => {
    for (const ground of ["--background", "--card"]) {
      const bg = lay(token(ground), RAIN, NEON.rain);
      const fg = lay(token("--foreground"), RAIN, NEON.rain);
      expect(contrastRatio(fg, bg), ground).toBeGreaterThanOrEqual(7);
    }
  });

  it("keeps the dock's labels readable on the wettest pavement", () => {
    const block = css.slice(css.indexOf("4. The street"), css.indexOf("Rain: the live Vegas sky"));
    const reflections = [...block.matchAll(/rgb\((\d+) (\d+) (\d+) \/ ([\d.]+)\), transparent/g)];
    expect(reflections.length).toBeGreaterThan(10);
    // The dock: night ink at 0.86 over the canvas (index.css).
    const dock = lay(token("--background"), hex("#07061a"), 0.86);
    const inks: [string, Rgb, number][] = [
      ["label", token("--muted-foreground"), 4.5],
      ["active label", hex("#ff7ab8"), 3], // bold, with its icon beside it
      ["icon", token("--secondary"), 3],
    ];
    for (const [, r, g, b, a] of reflections) {
      const colour = { r: +r / 255, g: +g / 255, b: +b / 255 };
      const ground = lay(dock, colour, +a * NEON.wetRain);
      for (const [what, ink, min] of inks) {
        expect(contrastRatio(ink, ground), `${what} on rgb(${r} ${g} ${b}) at ${a}`).toBeGreaterThanOrEqual(min);
      }
    }
  });

  it("keeps a placeholder readable in a field whose tube is lit", () => {
    // The glass over the canvas, with the hottest part of the tube leaking through.
    const glass = lay(token("--background"), hex("#0a0920"), 1 - NEON.spill);
    const lit = lay(glass, hex("#fff6dc"), NEON.spill);
    expect(contrastRatio(hex("#9d97c4"), lit)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(token("--foreground"), lit)).toBeGreaterThanOrEqual(7);
  });
});

describe("the hum", () => {
  const box = { left: 100, top: 100, right: 300, bottom: 200 };
  it("is zero distance inside a box and grows outside it", () => {
    expect(distance2(box, 150, 150)).toBe(0);
    expect(distance2(box, 90, 150)).toBe(100);
    expect(distance2(box, 303, 204)).toBe(25);
  });
  it("reaches only so far", () => {
    expect(withinHum(box, 150, 150)).toBe(true);
    expect(withinHum(box, 300 + HUM_REACH - 1, 150)).toBe(true);
    expect(withinHum(box, 300 + HUM_REACH + 1, 150)).toBe(false);
  });
  it("only answers to the room states it knows", () => {
    expect(roomState("rain")).toBe("rain");
    expect(roomState("clear")).toBe("clear");
    expect(roomState("idle")).toBeNull();
    expect(roomState(null)).toBeNull();
  });
});

describe("the room keeps the house rules", () => {
  it("writes nothing to :root per frame and uses no blend modes or fixed attachments", () => {
    expect(css).not.toMatch(/mix-blend-mode|background-blend-mode/);
    expect(css).not.toMatch(/background-attachment:\s*fixed/);
    expect(css).toMatch(/@property --bw-x \{[^}]*inherits: false/);
  });
  it("stands down over the reader and holds still under reduced motion", () => {
    expect(css).toContain(":root:has([data-reader-bar]) .bw-room");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
});
