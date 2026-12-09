/**
 * Aurora's room puts a moving sky behind the whole app and makes the big
 * panes translucent, so it has one promise to keep that the app bar's aurora
 * never had to: the light may not cost the reader the text — bare on the sky
 * or through any pane of ice, on any night of the year, at any Kp.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { auroraState, contrast, luminance, overrideDate, type RGB } from "@/components/themes/auroraSky";
import {
  brightestSky, FRAGMENT_SHADER, GLASS, ROOM_COLORS, ROOM_PEAK, roomSky, STAR_PEAK, throughGlass,
} from "@/components/themes/auroraRoomSky";
import { getTheme } from "@/lib/themes";
import { hslToRgb, parseHslTriplet } from "@/lib/oklch";

const css = readFileSync(resolve(__dirname, "../styles/themes/aurora-room.css"), "utf8");
const theme = getTheme("aurora");
const token = (name: string): RGB => {
  const { r, g, b } = hslToRgb(parseHslTriplet(theme.tokens[name])!);
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
};

/** Every text colour that can sit on the sky or on ice, and the least it may measure. */
const INKS: [string, number][] = [
  ["--foreground", 7],
  ["--muted-foreground", 4.5],
  ["--on-surface-variant", 4.5],
  ["--secondary", 4.5],
  ["--accent", 4.5],
  ["--tertiary", 4.5],
];

/** Every hour of a day in each month, both hemispheres, every Kp — and the worst sky imaginable. */
const moments = () => {
  const out = [];
  for (let m = 0; m < 12; m++)
    for (let h = 0; h < 24; h++)
      for (const kp of [1, 3, 5, 7, 9])
        for (const hemi of ["north", "south"] as const)
          out.push(auroraState(new Date(2026, m, 15, h, 20), hemi, kp));
  out.push({ ...auroraState(new Date(2026, 2, 20, 23, 30), "north", 9), strength: 1 });
  return out;
};

describe("aurora room — the sky", () => {
  it("never lays on more aurora than ROOM_PEAK", () => {
    for (const s of moments()) expect(roomSky(s).alpha).toBeLessThanOrEqual(ROOM_PEAK + 1e-9);
  });

  it("green is the lightest colour a curtain can be, so it is the one measured", () => {
    const g = luminance(ROOM_COLORS.green);
    for (const c of Object.values(ROOM_COLORS)) expect(luminance(c)).toBeLessThanOrEqual(g + 1e-9);
  });

  it("the shader has no other way to brighten the sky", () => {
    expect(FRAGMENT_SHADER).toContain("float a=uAlpha*(1.-exp(");
    expect(FRAGMENT_SHADER).toContain("vec3 outc=mix(sky,C,a);");
    expect(FRAGMENT_SHADER).toContain(`uStars*${STAR_PEAK.toFixed(2)}`);
  });

  it("is quiet by day and alive at a stormy midnight", () => {
    const day = roomSky(auroraState(overrideDate("day")!, "north", 8));
    const night = roomSky(auroraState(overrideDate("night")!, "north", 8));
    expect(day.alpha).toBeLessThan(night.alpha * 0.4);
    expect(day.stars).toBeLessThan(0.05);
    expect(night.stars).toBeGreaterThan(0.9);
  });

  it("text bare on the sky clears contrast at the brightest pixel, all year", () => {
    for (const s of moments()) {
      const ground = brightestSky(s);
      for (const [ink, min] of INKS) expect(contrast(token(ink), ground), `${ink} kp${s.kp}`).toBeGreaterThanOrEqual(min);
    }
  });
});

describe("aurora room — the ice", () => {
  it("text clears contrast through every pane at the brightest pixel", () => {
    for (const s of moments()) {
      for (const pane of [GLASS.pane, GLASS.bubble, GLASS.dock]) {
        const ground = throughGlass(brightestSky(s), pane);
        for (const [ink, min] of INKS) expect(contrast(token(ink), ground), ink).toBeGreaterThanOrEqual(min);
      }
    }
  });

  it("the stylesheet uses the alphas that were measured", () => {
    const rgba = (g: { rgb: RGB; alpha: number }) => `rgb(${g.rgb.join(" ")} / ${g.alpha})`;
    expect(css).toContain(`--aur-ice-pane: ${rgba(GLASS.pane)};`);
    expect(css).toContain(`--aur-ice-bubble: ${rgba(GLASS.bubble)};`);
    expect(css).toContain(`--aur-ice-dock: ${rgba(GLASS.dock)};`);
    expect(css).toContain(`--aur-ice-filter: blur(22px) saturate(${GLASS.saturate});`);
    // No pane's own blur may saturate harder than the one measured (the rim is not a text ground).
    const sats = [...css.matchAll(/^\s*(?:-webkit-)?backdrop-filter:[^;]*saturate\(([\d.]+)\)(?![^;]*brightness)/gm)].map((m) => Number(m[1]));
    for (const n of sats) expect(n).toBeLessThanOrEqual(GLASS.saturate);
  });

  it("stands down over the reader and holds still for reduced motion", () => {
    expect(css).toMatch(/:root:has\(\[data-reader-bar\]\) \.au-room canvas \{ opacity: 0; \}/);
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\)[\s\S]*au-condense/);
  });
});
