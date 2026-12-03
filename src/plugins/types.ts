// A plugin is another program shown inside Chat: Chat asks for it, it appears,
// and the person never leaves the conversation. The calendar (Equilibrium) is
// the first one; docs/chat-widgets.md says how to add the next.
//
// Each plugin gives Chat four things, and nothing else is needed to add one:
//
//   Card     what goes in the transcript when Chat used the plugin. A RECORD of
//            that moment: it shows the data it was given and never refetches.
//   Surface  the one live view, opened on request, that follows the real data.
//   peek     one line for the collapsed bar.
//   summary  one line of plain text for a card: what a screen reader hears, and
//            what an older card folds down to.
//
// The data itself stays in the other program. A plugin keeps no copy of record.

import type React from "react";

/** How much room the live view takes: a one-line bar, about half, or all of it. */
export type WidgetRest = "peek" | "half" | "full";

/** What a tool leaves on its chat message so a card can be drawn. Saved with
 *  the message, so a card is still there after a reload. */
export interface WidgetCardRecord {
  plugin: string;
  /** The plugin's own name for what this card shows ("day", "week", "change"). */
  kind: string;
  data: unknown;
  /** When it was true (ms). */
  at: number;
}

/** What the app lends a plugin so it can act outside itself. */
export interface WidgetHost {
  /** Open a library book in the Read tab. */
  openBook: (bookId: string) => void;
  /** Open this plugin's live view. */
  openSurface: (params?: Record<string, unknown>) => void;
}

export interface WidgetCardProps {
  record: WidgetCardRecord;
  /** Only the newest card in the conversation is live; older ones are folded. */
  live: boolean;
  host: WidgetHost;
}

export interface WidgetSurfaceProps {
  rest: WidgetRest;
  /** True when the view is a column beside the chat, not a sheet above the composer. */
  side: boolean;
  host: WidgetHost;
}

export interface WidgetPlugin {
  id: string;
  title: string;
  /** A Material Symbols name. */
  icon: string;
  /** Null when it can be used; otherwise one sentence saying what is missing. */
  unavailable: () => string | null;
  Card: React.ComponentType<WidgetCardProps>;
  Surface: React.ComponentType<WidgetSurfaceProps>;
  /** Called when the live view is opened with something to show ("this day",
   *  "this task"), from a card or from Chat. */
  opened?: (params: Record<string, unknown>) => void;
  /** The collapsed bar's one line. A hook: it may subscribe to live data. */
  usePeek: () => string;
  summary: (record: WidgetCardRecord) => string;
}
