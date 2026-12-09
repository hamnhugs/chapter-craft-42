/**
 * Fruit Stripe's room (FruitStripeRoom.tsx) makes two promises the skin did
 * not have to:
 *
 *  1. The foil never costs the reader the text. It is laid OVER a sticker's
 *     fill, so every band, with the glint on top of it, is composited here at
 *     its strongest and the type on that sticker has to survive it.
 *  2. Only decoration loses its flavour, it never goes grey, and only doing
 *     something brings it back.
 *
 * The stylesheet is read too, so its numbers cannot drift from the ones
 * tested.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { contrastRatio, hexToRgb, inSrgbGamut, oklchToRgb, type Rgb } from "@/lib/oklch";
import {
  CONTROL_SELECTOR, FLAVOR, FOIL, JUICE, freshnessAt, isFreshStick, juiceBurst, phaseAt,
} from "@/components/themes/fruitStripeRoomFlavor";

const css = readFileSync(resolve(__dirname, "../styles/themes/fruit-stripe-room.css"), "utf8");
const hex = (h: string) => hexToRgb(h)!;
/** `over` laid on `under` at `alpha`, in sRGB as the compositor does it. */
const lay = (under: Rgb, over: Rgb, alpha: number): Rgb => ({
  r: under.r * (1 - alpha) + over.r * alpha,
  g: under.g * (1 - alpha) + over.g * alpha,
  b: under.b * (1 - alpha) + over.b * alpha,
});
const WHITE: Rgb = { r: 1, g: 1, b: 1 };
const INK = hex("#111111");

describe("Fruit Stripe room — the foil keeps the type", () => {
  it("uses band colours sRGB can print, so CSS and this test agree on them", () => {
    for (const kind of [FOIL.dark, FOIL.light]) {
      for (const h of kind.hues) expect(inSrgbGamut(oklchToRgb({ l: kind.l, c: kind.c, h }))).toBe(true);
    }
  });

  it("white type on the cherry stickers clears AA under the brightest band and the glint", () => {
    const base = hex(FOIL.dark.base);
    // The deeper cherry is what buys the foil its alpha.
    expect(contrastRatio(WHITE, base)).toBeGreaterThan(7);
    for (const h of FOIL.dark.hues) {
      const band = oklchToRgb({ l: FOIL.dark.l, c: FOIL.dark.c, h });
      const worst = lay(lay(base, band, FOIL.dark.alpha), WHITE, FOIL.dark.glint);
      expect(contrastRatio(WHITE, worst), `hue ${h}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("ink type on the pale stickers clears AAA under the vivid foil, on every tint", () => {
    const grounds = ["#F4C95D", "#F8CDD0", "#FCDCCB", "#FBEBC2", "#D6EDD0", "#FADAE3"]; // lemon tag + the five tab tints
    for (const g of grounds) for (const h of FOIL.light.hues) {
      const band = oklchToRgb({ l: FOIL.light.l, c: FOIL.light.c, h });
      // The emboss grating adds white (0.32) on top of the glint: take both.
      const worst = lay(lay(lay(hex(g), band, FOIL.light.alpha), WHITE, 0.32), WHITE, FOIL.light.glint);
      const plain = lay(hex(g), band, FOIL.light.alpha);
      expect(contrastRatio(INK, worst), `${g} hue ${h}`).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(INK, plain), `${g} hue ${h}`).toBeGreaterThanOrEqual(7);
    }
  });

  it("the stylesheet prints the foil with the numbers tested here", () => {
    for (const [kind, name] of [[FOIL.dark, "dark"], [FOIL.light, "light"]] as const) {
      const from = css.indexOf(`--fsr-foil-${name}: repeating-linear-gradient`);
      const block = css.slice(from, css.indexOf(";", from));
      const stops = [...block.matchAll(/oklch\(([\d.]+) ([\d.]+) ([\d.]+) \/ ([\d.]+)\)/g)];
      expect(stops.length).toBeGreaterThanOrEqual(kind.hues.length);
      for (const [, l, c, h, a] of stops) {
        expect(Number(l)).toBe(kind.l);
        expect(Number(c)).toBe(kind.c);
        expect(kind.hues as readonly number[]).toContain(Number(h));
        expect(Number(a)).toBe(kind.alpha);
      }
      // …and every hue in the list is actually printed.
      for (const h of kind.hues) expect(stops.some((s) => Number(s[3]) === h)).toBe(true);
    }
    expect(css).toContain(`--fsr-cherry-foiled: ${FOIL.dark.base};`);
    // Glints: none brighter than its budget.
    const glints = [...css.matchAll(/radial-gradient\(circle \d+px at .*?, rgb\(255 255 255 \/ ([\d.]+)\), transparent\)/g)].map((m) => Number(m[1]));
    expect(glints.length).toBe(4);
    expect(glints.filter((g) => g === FOIL.dark.glint).length).toBe(2);
    expect(glints.filter((g) => g === FOIL.light.glint).length).toBe(2);
    // The grating on the dark stickers is ink: it can only help white type.
    expect(css).toMatch(/--fsr-grate-dark: repeating-linear-gradient\(25deg, rgb\(17 17 17 \//);
  });
});

describe("Fruit Stripe room — flavor", () => {
  it("is full strength through the hold, then fades evenly to the floor and stops there", () => {
    expect(freshnessAt(0)).toBe(1);
    expect(freshnessAt(FLAVOR.hold)).toBe(1);
    expect(freshnessAt(FLAVOR.hold + FLAVOR.fade / 2)).toBeCloseTo((1 + FLAVOR.floor) / 2);
    expect(freshnessAt(FLAVOR.hold + FLAVOR.fade)).toBeCloseTo(FLAVOR.floor);
    expect(freshnessAt(10 * 60_000)).toBeCloseTo(FLAVOR.floor);
    let last = 1;
    for (let ms = 0; ms <= FLAVOR.hold + FLAVOR.fade + 5_000; ms += 1_000) {
      const f = freshnessAt(ms);
      expect(f).toBeLessThanOrEqual(last);
      expect(f).toBeGreaterThanOrEqual(FLAVOR.floor - 1e-9);
      last = f;
    }
    // A bad clock (NaN, negative) is a fresh stick, not a crash.
    expect(freshnessAt(Number.NaN)).toBe(1);
    expect(freshnessAt(-5)).toBe(1);
  });

  it("never fades to grey, and takes its time about it", () => {
    expect(FLAVOR.floor).toBeGreaterThanOrEqual(0.5);
    expect(FLAVOR.fade).toBeGreaterThanOrEqual(60_000);
    expect(FLAVOR.burstBelow).toBeLessThan(1);
    expect(FLAVOR.burstBelow).toBeGreaterThan(FLAVOR.floor);
  });

  it("names its phases", () => {
    expect(phaseAt(0)).toBe("fresh");
    expect(phaseAt(FLAVOR.hold + 1)).toBe("fading");
    expect(phaseAt(FLAVOR.hold + FLAVOR.fade)).toBe("gone");
  });

  it("a fresh stick is doing something — not fidgeting", () => {
    // Pressing a control, or sending.
    expect(isFreshStick({ type: "click", onControl: true, inField: false })).toBe(true);
    expect(isFreshStick({ type: "keydown", key: "Enter", onControl: false, inField: true })).toBe(true);
    expect(isFreshStick({ type: "keydown", key: "Enter", onControl: false, inField: true, multiline: true })).toBe(true);
    // Clicking bare paper, typing, a new line in the composer.
    expect(isFreshStick({ type: "click", onControl: false, inField: false })).toBe(false);
    expect(isFreshStick({ type: "keydown", key: "a", onControl: false, inField: true })).toBe(false);
    expect(isFreshStick({ type: "keydown", key: "Enter", onControl: false, inField: true, multiline: true, shift: true })).toBe(false);
    expect(isFreshStick({ type: "keydown", key: "Enter", onControl: false, inField: false })).toBe(false);
    expect(CONTROL_SELECTOR).toContain("button");
    expect(CONTROL_SELECTOR).toContain("[role='menuitem']");
  });

  it("the stylesheet fades only decoration, to the floor, over the fade", () => {
    expect(css).toContain(`filter: saturate(${FLAVOR.floor});`);
    expect(css).toContain(`transition: filter ${FLAVOR.fade / 1000}s linear;`);
    // Every rule that touches saturation names the same four decorative things.
    const faded = [...css.matchAll(/:is\(([^)]*)\)\s*\{\s*(?:filter: saturate|transition: none)/g)].map((m) => m[1]);
    expect(faded.length).toBeGreaterThanOrEqual(4);
    for (const list of faded) {
      expect(list).toBe(".cc-plank, .fsa-stripes, .cc-rail-split, [data-app-header] + div[aria-hidden]");
    }
    expect(css.match(/saturate\(/g)!.length).toBe(2);
  });
});

describe("Fruit Stripe room — juice", () => {
  it("throws one crystal of each flavour, upward", () => {
    for (const seed of [0, 0.25, 0.5, 0.99]) {
      const burst = juiceBurst(seed);
      expect(burst.map((c) => c.color)).toEqual([...JUICE]);
      for (const c of burst) {
        expect(c.dy).toBeLessThan(0);
        expect(Math.hypot(c.dx, c.dy)).toBeLessThanOrEqual(46);
        expect(Math.hypot(c.dx, c.dy)).toBeGreaterThanOrEqual(28);
      }
      // Fanned left to right.
      expect(burst[0].dx).toBeLessThan(0);
      expect(burst[4].dx).toBeGreaterThan(0);
    }
  });
});

describe("Fruit Stripe room — the rules every room keeps", () => {
  it("stands down over the reader and under reduced motion", () => {
    expect(css).toContain(":root:has([data-reader-bar]) .fsr { display: none; }");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });
  it("uses no blend modes and animates nothing on :root", () => {
    expect(css).not.toMatch(/mix-blend-mode|background-blend-mode/);
    expect(css).not.toMatch(/:root\[data-theme="fruit-stripe"\]\s*\{[^}]*(animation|transition):/);
  });
  it("styles only its own theme and its own layer", () => {
    const selectors = css.replace(/\/\*[\s\S]*?\*\//g, "").match(/^[^@{}\n][^{}]*(?=\{)/gm) ?? [];
    for (const sel of selectors) {
      const s = sel.trim();
      if (/^(from|to|\d+%|@)/.test(s) || s === "") continue;
      expect(/\[data-theme="fruit-stripe"\]|\.fsr|:root:has\(\[data-reader-bar\]\) \.fsr/.test(s), s).toBe(true);
    }
  });
});
