import { clampToSrgb, contrastRatio, hexToRgb, hslTripletToOklch, oklchToHex, oklchToRgb, rgbToOklch as rgbToOk, type Oklch } from "@/lib/oklch";
import type { Palette } from "./flickPaint";
import { ROLES } from "./flick";

/**
 * The AIs name colours by ROLE ("blood", "gold", "sky"); this file decides what
 * that is on the theme in front of you. Two uses, two answers: on film a colour
 * may be anything, in a bubble it is moved along its own lightness until the
 * words pass AA against that bubble, so no model can write something unreadable.
 */
const HUES: Record<string, { c: number; h: number; l: number }> = {
  gold: { l: 0.82, c: 0.16, h: 86 }, blood: { l: 0.55, c: 0.21, h: 25 }, leaf: { l: 0.66, c: 0.17, h: 146 },
  sky: { l: 0.7, c: 0.14, h: 232 }, rose: { l: 0.7, c: 0.19, h: 358 }, warm: { l: 0.7, c: 0.18, h: 50 },
  cool: { l: 0.64, c: 0.13, h: 250 }, glow: { l: 0.9, c: 0.13, h: 100 },
};

const token = (cs: CSSStyleDeclaration, name: string, dflt: string): Oklch =>
  hslTripletToOklch(cs.getPropertyValue(name).trim()) ?? hslTripletToOklch(dflt) ?? { l: 0.6, c: 0.1, h: 30 };

export interface ThemeInk { film: Palette; bubbleBg: Oklch; text: Oklch; dark: boolean; accent: Oklch; second: Oklch }
let cached: { key: string; ink: ThemeInk } | null = null;

export function themeInk(): ThemeInk {
  const root = document.documentElement, cs = getComputedStyle(root);
  const key = [root.dataset.theme, root.dataset.face, root.dataset.season, cs.getPropertyValue("--accent"), cs.getPropertyValue("--surface-container-high")].join("|");
  if (cached?.key === key) return cached.ink;
  const accent = token(cs, "--accent", "20 80% 60%"), primary = token(cs, "--primary", "200 60% 70%"), tertiary = token(cs, "--tertiary", "280 60% 70%");
  const bubbleBg = token(cs, "--surface-container-high", "220 10% 16%"), text = token(cs, "--foreground", "0 0% 95%");
  const dark = bubbleBg.l < 0.6;
  const second = Math.abs(primary.h - accent.h) > 25 ? primary : tertiary;
  const at = (l: number, c: number, h: number) => oklchToHex({ l, c, h });
  const live = (o: Oklch, l = 0.62) => at(l, Math.max(0.12, Math.min(0.24, o.c)), o.h);
  // Film stock: always a light stage with dark ink, tinted by the theme. A lit
  // screen in a dark room is what makes it read as a screen.
  const roles: Record<string, string> = {
    paper: at(0.945, 0.028, second.h), ink: at(0.24, 0.035, second.h), bone: at(0.965, 0.02, 90), night: at(0.19, 0.045, second.h),
    shade: at(0.72, 0.05, second.h), accent: live(accent), second: live(second, 0.58),
  };
  for (const [k, v] of Object.entries(HUES)) roles[k] = at(v.l, v.c, v.h);
  for (const r of ROLES) roles[r] ??= roles.accent;
  const worm = (n: string, d: string) => cs.getPropertyValue(`--worm-${n}`).trim() || d;
  const display = cs.getPropertyValue("--font-display").trim() || cs.getPropertyValue("--font-headline").trim() || "sans-serif";
  const pupil = worm("pupil", "#2B1B15"), eye = worm("eye", "#FFF6EE");
  const ink: ThemeInk = {
    dark, bubbleBg, text, accent, second,
    film: {
      dark, roles, display,
      worm: {
        body: worm("body", "#DD7C58"), bodyAlt: worm("dark", "#C9683F"), pupil, mouth: worm("mouth", "#2B1B15"), tongue: worm("tongue", "#F4A58C"),
        glass: eye, spec: eye, brow: worm("brow", pupil), frame: worm("frame", pupil), shadow: "#000000",
        hat: "#5d5f73", hatAlt: "#474859", patch: "#c9a25a", spark: "#ffd166",
      },
    },
  };
  cached = { key, ink };
  return ink;
}

/** The colour `name` as words in a bubble on this ground: same hue, lightness
 *  moved until it reaches `ratio`. Null = use the bubble's own text colour. */
export function readable(name: string | null, ground: Oklch, t: Pick<ThemeInk, "accent" | "second">, ratio = 4.8): string | null {
  if (!name || name === "ink" || name === "bone" || name === "paper") return null;
  let base: Oklch | null = null;
  if (name[0] === "#") { const rgb = hexToRgb(name); if (rgb) base = rgbToOk(rgb); }
  else if (name === "accent") base = t.accent;
  else if (name === "second") base = t.second;
  else if (HUES[name]) base = HUES[name];
  if (!base) return null;
  const bg = oklchToRgb(clampToSrgb(ground));
  const up = ground.l < 0.6;
  for (let i = 0; i <= 40; i++) {
    const l = up ? Math.max(base.l, 0.6) + i * 0.01 : Math.min(base.l, 0.62) - i * 0.0125;
    if (l > 0.985 || l < 0.12) break;
    const c = clampToSrgb({ l, c: Math.max(base.c, 0.1), h: base.h });
    if (contrastRatio(oklchToRgb(c), bg) >= ratio) return oklchToHex(c);
  }
  return null;
}
