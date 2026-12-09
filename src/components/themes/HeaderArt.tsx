// Each theme's living app-bar backdrop. Bookworm Studio's is the Vegas sky;
// the others each have their own signature piece here.
import { useEffect } from "react";
import type { ThemeId } from "@/lib/themes";
import { slowAnimations } from "@/lib/slowAnimations";
import VegasSky from "@/components/VegasSky";
import FruitStripeArt from "./FruitStripeArt";
import DextersLabArt from "./DextersLabArt";
import AuroraArt from "./AuroraArt";
import DesolateLabArt from "./DesolateLabArt";
import ScriptoriumArt from "./ScriptoriumArt";

/**
 * App-bar animations the browser can only run on the main thread (a text
 * shadow, a gradient's position, a rotation inside an SVG). Each kept the
 * whole page re-styling 60 times a second while the app sat idle; stepped at
 * these rates they look the same and cost a fraction (lib/slowAnimations.ts).
 * Bookworm Studio's sky keeps its own list in VegasSky.tsx.
 */
const HEADER_FPS: Partial<Record<ThemeId, Record<string, number>>> = {
  "fruit-stripe": { "fs-register": 10, "fsa-spin": 10, "fsa-twinkle": 20 },
  aurora: { "aur-shimmer": 10 },
};

export default function HeaderArt({ themeId }: { themeId: ThemeId }) {
  useEffect(() => {
    const rates = HEADER_FPS[themeId];
    const header = document.querySelector("[data-app-header]");
    if (!rates || !header) return;
    return slowAnimations(header, rates);
  }, [themeId]);
  switch (themeId) {
    case "bookworm-studio": return <VegasSky />;
    case "fruit-stripe": return <FruitStripeArt />;
    case "dexters-lab": return <DextersLabArt />;
    case "aurora": return <AuroraArt />;
    case "desolate-lab": return <DesolateLabArt />;
    case "scriptorium": return <ScriptoriumArt />;
    default: return null;
  }
}
