import type { ThemeId } from "@/lib/themes";
import type { WormFxFactory } from "../wormFx";

/** Each theme's worm effect, loaded on demand like each theme's room. */
export const WORM_FX: Record<ThemeId, () => Promise<{ default: WormFxFactory }>> = {
  "bookworm-studio": () => import("./neonFx"),
  "aurora": () => import("./auroraFx"),
  "dexters-lab": () => import("./specimenFx"),
  "fruit-stripe": () => import("./gumFx"),
  "desolate-lab": () => import("./dustFx"),
  "scriptorium": () => import("./marginaliaFx"),
};

