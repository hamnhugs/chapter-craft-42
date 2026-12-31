import type { ThemeId } from "@/lib/themes";
import type { StagePainter } from "./stage";

/** Each its own chunk, like the rooms: you download the one you stand in. */
export const STAGES: Record<ThemeId, () => Promise<{ default: StagePainter }>> = {
  "bookworm-studio": () => import("./neon"),
  "aurora": () => import("./aurora"),
  "dexters-lab": () => import("./scope"),
  "fruit-stripe": () => import("./gum"),
  "desolate-lab": () => import("./dust"),
  "scriptorium": () => import("./ink"),
};
