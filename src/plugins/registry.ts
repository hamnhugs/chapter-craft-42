// Every program Chat can show. To add one: write a folder beside `calendar/`
// that exports a WidgetPlugin, add it to this list, and have its chat tool
// leave a `widget` record on the events it returns (docs/chat-widgets.md).

import { calendarPlugin } from "./calendar";
import { phonePlugin } from "./phone";
import type { WidgetPlugin } from "./types";

export const WIDGET_PLUGINS: readonly WidgetPlugin[] = [calendarPlugin, phonePlugin];
/** Those with a live view, for a chat tool's enum. Kept as a literal so the tool roster can be
 *  built without loading any plugin's components. */
export const WIDGET_PLUGIN_IDS = ["calendar"] as const;

export const getWidgetPlugin = (id: string | null | undefined): WidgetPlugin | null => WIDGET_PLUGINS.find((p) => p.id === id) ?? null;
