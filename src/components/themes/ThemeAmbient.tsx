// Each theme's ROOM — a layer over (or under) the whole app rather than a skin
// on its surfaces, where the theme's one law of physics lives. See
// docs/theme-rooms.md. Scriptorium's is light; the five below it each have
// their own. They are loaded on demand, so a reader only ever downloads the
// room they are standing in.
import { lazy, Suspense } from "react";
import { useTheme } from "@/context/ThemeContext";
import ScriptoriumAmbient from "./ScriptoriumAmbient";

const BookwormRoom = lazy(() => import("./BookwormRoom"));
const AuroraRoom = lazy(() => import("./AuroraRoom"));
const DextersLabRoom = lazy(() => import("./DextersLabRoom"));
const FruitStripeRoom = lazy(() => import("./FruitStripeRoom"));
const DesolateLabRoom = lazy(() => import("./DesolateLabRoom"));

export default function ThemeAmbient() {
  const { themeId } = useTheme();
  if (themeId === "scriptorium") return <ScriptoriumAmbient />;
  const Room = {
    "bookworm-studio": BookwormRoom,
    "aurora": AuroraRoom,
    "dexters-lab": DextersLabRoom,
    "fruit-stripe": FruitStripeRoom,
    "desolate-lab": DesolateLabRoom,
  }[themeId];
  return Room ? <Suspense fallback={null}><Room /></Suspense> : null;
}
