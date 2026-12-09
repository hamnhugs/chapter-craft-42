/**
 * Desolate Lab's room is dust, and dust lies over the text. The promises:
 *
 *  1. Under the thickest dust the canvas can show, every text pair in the
 *     theme still clears WCAG AA — including steel, which the room lifts
 *     because the skin left it no room at all.
 *  2. The dust tile really is no thicker than its budget, in any
 *     neighbourhood, and a wipe's pile-up cannot build without bound.
 *  3. A wipe is one continuous stroke however fast the hand moves; dust
 *     settles only on what is left alone, and then the room goes quiet.
 *  4. The strike is a dip, not a strobe.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  BLOCK, DUST, MOTES, PILE, SETTLE, STEEL_UNDER_DUST, STEEL_UNDER_DUST_HSL, STRIKE, TILE, WIPE_RADIUS,
  cleanness, dustTile, moteAlpha, motesFor, rimMean, strokeStamps, thickestBlock, thickness, type RGB,
} from "@/components/themes/desolateLabRoom";
import { getTheme } from "@/lib/themes";
import { contrastRatio, hexToRgb, hslToRgb, parseHslTriplet, rgbToHex } from "@/lib/oklch";

const css = readFileSync(resolve(__dirname, "../styles/themes/desolate-lab-room.css"), "utf8");
const theme = getTheme("desolate-lab");

const rgb = (hex: string): RGB => { const c = hexToRgb(hex)!; return [c.r * 255, c.g * 255, c.b * 255]; };
const token = (name: string): RGB => {
  const { r, g, b } = hslToRgb(parseHslTriplet(theme.tokens[name])!);
  return [r * 255, g * 255, b * 255];
};
/** `over` laid on `under` at `alpha`, in sRGB as the compositor does it. */
const lay = (under: RGB, alpha: number, over: RGB = DUST.color): RGB =>
  under.map((c, i) => c * (1 - alpha) + over[i] * alpha) as RGB;
const ratio = (a: RGB, b: RGB) =>
  contrastRatio({ r: a[0] / 255, g: a[1] / 255, b: a[2] / 255 }, { r: b[0] / 255, g: b[1] / 255, b: b[2] / 255 });
const underDust = (ink: RGB, ground: RGB) => ratio(lay(ink, DUST.peak), lay(ground, DUST.peak));

describe("Desolate Lab room — the dust budget", () => {
  it("adds up: film + rim = peak, and thick is only for inspection", () => {
    expect(DUST.film + DUST.rim).toBeCloseTo(DUST.peak, 6);
    expect(DUST.thick).toBeGreaterThan(DUST.peak);
  });

  it("keeps every text pair of the skin at AA under the thickest dust", () => {
    const steel = rgb(STEEL_UNDER_DUST);
    // [ink, ground, minimum, what] — the pairs listed at the head of the
    // skin block in index.css, with steel as the room re-issues it.
    const pairs: [RGB, RGB, number, string][] = [
      [rgb("#e5e2e1"), rgb("#131313"), 7, "phosphor on base"],
      [rgb("#e5e2e1"), rgb("#1c1b1b"), 7, "phosphor on a panel"],
      [rgb("#e5e2e1"), rgb("#2a2a2a"), 7, "phosphor on a raised plate"],
      [steel, rgb("#131313"), 4.5, "steel on base"],
      [steel, rgb("#1c1b1b"), 4.5, "steel on a panel"],
      [steel, rgb("#2a2a2a"), 4.5, "steel on a raised plate"],
      [steel, rgb("#0b0b0b"), 4.5, "steel on the void"],
      [rgb("#cf6959"), rgb("#131313"), 4.5, "signal on base"],
      [rgb("#cf6959"), rgb("#1c1b1b"), 4.5, "signal on a panel"],
      [rgb("#cf6959"), rgb("#0b0b0b"), 4.5, "signal on the void"],
      [rgb("#131313"), rgb("#ffffff"), 7, "charcoal on white"],
      [rgb("#131313"), rgb("#e5e2e1"), 7, "charcoal on phosphor"],
      [rgb("#131313"), rgb("#cf6959"), 4.5, "charcoal on signal"],
    ];
    for (const [ink, ground, min, what] of pairs) {
      expect(underDust(ink, ground), what).toBeGreaterThanOrEqual(min);
    }
  });

  it("keeps the theme's own token pairs at AA under the thickest dust", () => {
    const pairs: [string, string][] = [
      ["--foreground", "--background"], ["--foreground", "--card"], ["--card-foreground", "--card"],
      ["--popover-foreground", "--popover"], ["--accent", "--background"], ["--accent", "--card"],
      ["--accent-foreground", "--accent"], ["--primary-foreground", "--primary"],
      ["--on-surface-variant", "--surface-container-highest"],
      ["--on-primary-container", "--primary-container"],
      ["--destructive", "--background"], ["--on-error-container", "--error-container"],
    ];
    for (const [ink, ground] of pairs) {
      expect(underDust(token(ink), token(ground)), `${ink} on ${ground}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("needed to lift steel, and the stylesheet lifts it to the tested value", () => {
    // The skin's own steel cannot carry so much as the film on a raised plate…
    expect(underDust(token("--muted-foreground"), rgb("#2a2a2a"))).toBeLessThan(4.5);
    // …so the room re-issues it, as the same colour in both spellings.
    const { r, g, b } = hslToRgb(parseHslTriplet(STEEL_UNDER_DUST_HSL)!);
    const fromHsl: RGB = [r * 255, g * 255, b * 255];
    const fromHex = rgb(STEEL_UNDER_DUST);
    fromHsl.forEach((c, i) => expect(Math.abs(c - fromHex[i])).toBeLessThanOrEqual(2));
    expect(rgbToHex({ r: fromHex[0] / 255, g: fromHex[1] / 255, b: fromHex[2] / 255 })).toBe(STEEL_UNDER_DUST);
    expect(css).toContain(`--dlab-steel: ${STEEL_UNDER_DUST};`);
    expect(css).toContain(`--muted-foreground: ${STEEL_UNDER_DUST_HSL} !important;`);
    expect(css).toContain(`--outline: ${STEEL_UNDER_DUST_HSL} !important;`);
  });
});

describe("Desolate Lab room — the dust itself", () => {
  const tile = dustTile();

  it("is the same dust on every load", () => {
    expect(tile.length).toBe(TILE * TILE);
    expect(Array.from(dustTile().slice(1000, 1040))).toEqual(Array.from(tile.slice(1000, 1040)));
  });

  it("is never thicker than the film in any neighbourhood, though single flecks are", () => {
    expect(thickestBlock(tile, BLOCK)).toBeLessThanOrEqual(DUST.film);
    let max = 0, sum = 0;
    for (const a of tile) { if (a > max) max = a; sum += a; }
    expect(max).toBeGreaterThan(DUST.film * 4);       // there are real flecks…
    expect(max).toBeLessThanOrEqual(0.5);
    expect(sum / tile.length).toBeLessThan(DUST.film / 3); // …and they are far apart
  });

  it("can only be thinned by the room, never thickened", () => {
    const w = 956, h = 506;
    let max = 0;
    for (let y = 0; y < h; y += 7) for (let x = 0; x < w; x += 7) max = Math.max(max, thickness(x, y, w, h));
    expect(max).toBeLessThanOrEqual(1);
    // Thickest where nothing goes, thinnest where hands have been.
    expect(thickness(4, h - 70, w, h)).toBeGreaterThan(thickness(w / 2, 120, w, h));
    expect(thickness(w / 2, 20, w, h)).toBeLessThan(thickness(w / 2, 120, w, h));
    expect(thickness(w / 2, h - 10, w, h)).toBeLessThan(thickness(w / 2, h - 70, w, h));
  });

  it("piles up at a wipe's rim within the rim budget, however often it is wiped", () => {
    expect(PILE.keep).toBeLessThan(1);
    for (const r of Object.values(WIPE_RADIUS)) expect(rimMean(r)).toBeLessThanOrEqual(DUST.rim);
  });
});

describe("Desolate Lab room — wiping and settling", () => {
  it("leaves one continuous stroke however fast the hand moves", () => {
    const r = WIPE_RADIUS.mouse;
    const stamps = strokeStamps(10, 10, 410, 310, r);
    let prev = { x: 10, y: 10 };
    for (const s of stamps) {
      expect(Math.hypot(s.x - prev.x, s.y - prev.y)).toBeLessThanOrEqual(r * 0.36);
      prev = s;
    }
    expect(prev).toEqual({ x: 410, y: 310 });
    expect(strokeStamps(10, 10, 10.2, 10, r)).toEqual([]);
    expect(strokeStamps(0, 0, 100_000, 0, r).length).toBeLessThanOrEqual(160);
  });

  it("settles only on what is left alone, in about a minute, and then stops", () => {
    expect(cleanness(0)).toBe(1);
    expect(cleanness(SETTLE.hold)).toBe(1);
    let last = 1;
    for (let t = SETTLE.hold; t <= SETTLE.done; t += SETTLE.tick) {
      const c = cleanness(t);
      expect(c).toBeLessThanOrEqual(last);
      last = c;
    }
    expect(cleanness(SETTLE.done - 1)).toBeLessThan(0.08);
    expect(cleanness(SETTLE.done)).toBe(0);
    expect(SETTLE.done).toBeGreaterThanOrEqual(60_000);
    expect(SETTLE.done).toBeLessThanOrEqual(90_000);
  });

  it("lifts motes for a swipe, none for a creep, and never past the cap", () => {
    expect(motesFor(3, MOTES.max)).toBe(0);
    expect(motesFor(120, MOTES.max)).toBeGreaterThan(2);
    expect(motesFor(5000, 4)).toBe(4);
    expect(motesFor(5000, 0)).toBe(0);
    expect(moteAlpha(0, 2000)).toBe(0);
    expect(moteAlpha(2000, 2000)).toBe(0);
    for (let t = 0; t <= 2000; t += 50) {
      expect(moteAlpha(t, 2000)).toBeGreaterThanOrEqual(0);
      expect(moteAlpha(t, 2000)).toBeLessThanOrEqual(1);
    }
  });
});

describe("Desolate Lab room — emergency power", () => {
  it("is a dip, not a strobe", () => {
    const f = STRIKE.frames;
    expect(f[0][0]).toBe(0);
    expect(f[f.length - 1]).toEqual([1, 0]);
    expect(Math.max(...f.map(([, d]) => d))).toBeLessThanOrEqual(STRIKE.dark);
    expect(STRIKE.dark).toBeLessThan(0.5);
    // Changes of direction — a flash is a pair of them. General flash
    // thresholds allow three flashes in any second; this is under two.
    let turns = 0, dir = 0;
    for (let i = 1; i < f.length; i++) {
      const d = Math.sign(f[i][1] - f[i - 1][1]);
      if (d && d !== dir) { turns++; dir = d; }
    }
    expect(turns).toBeLessThanOrEqual(3);
    expect(STRIKE.ms).toBeLessThanOrEqual(700);
  });

  it("is the animation the stylesheet actually runs", () => {
    const block = css.slice(css.indexOf("@keyframes dl-room-strike"));
    for (const [t, dark] of STRIKE.frames) {
      expect(block).toMatch(new RegExp(`${Math.round(t * 100)}%\\s*\\{ opacity: ${dark}; \\}`));
    }
    expect(css).toContain(`dl-room-strike ${STRIKE.ms}ms`);
  });

  it("leaves the reader alone: no dust over an open book, nothing moving under reduced motion", () => {
    expect(css).toMatch(/:root:has\(\[data-reader-bar\]\) \.dl-room-dust,\s*:root:has\(\[data-reader-bar\]\) \.dl-room-air \{ display: none; \}/);
    const reduced = css.slice(css.lastIndexOf("@media (prefers-reduced-motion: reduce)"));
    expect(reduced).toContain(".dl-room-strike { animation: none; }");
    expect(css).not.toMatch(/mix-blend-mode/);
  });
});
