import { phoneLinked } from "@/lib/phone/phoneLink";
import type { WidgetPlugin } from "@/plugins/types";
import PhoneCard, { phoneSummary } from "./PhoneCard";

/** The phone Bookworm runs on (lib/phoneTool.ts). Cards only: it has no live
 *  view, so it is not in WIDGET_PLUGIN_IDS and Chat cannot try to open one. */
export const phonePlugin: WidgetPlugin = {
  id: "phone",
  title: "Phone",
  icon: "smartphone",
  unavailable: () => (phoneLinked() ? null : "Phone actions need the Bookworm Android app."),
  Card: PhoneCard,
  Surface: () => null,
  usePeek: () => "Phone",
  summary: phoneSummary,
};
