import type { ThemeId } from "@/lib/themes";
import type { BarFxFactory } from "./barFx";

/** Each theme's bar, loaded on demand like its room and its worm effect. */
export const BAR_FX: Record<ThemeId, () => Promise<{ default: BarFxFactory }>> = {
  "bookworm-studio": () => import("./dischargeBar"),
  "aurora": () => import("./meltwaterBar"),
  "dexters-lab": () => import("./beamBar"),
  "fruit-stripe": () => import("./gumBar"),
  "desolate-lab": () => import("./chladniBar"),
  "scriptorium": () => import("./vineBar"),
};
