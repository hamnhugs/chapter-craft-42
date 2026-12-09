import React, { useRef } from "react";
import { getWidgetPlugin } from "@/plugins/registry";
import type { WidgetCardRecord, WidgetHost } from "@/plugins/types";

/**
 * One plugin card in the transcript.
 *
 * It looks the plugin up by name and hands it the record the tool left on the
 * message. A record whose plugin this build does not know (an older build, a
 * plugin since removed) still gets one honest line and never breaks the chat.
 *
 * A card that has only just been made arrives with a small rise from the
 * worm's corner; one that was already in the conversation when it was opened
 * is simply there. It can be tapped from its first frame: the motion is on the
 * card itself, and nothing waits for it.
 */
const FRESH_MS = 4000;

export interface WidgetCardHostProps {
  record: WidgetCardRecord;
  live: boolean;
  /** Made for the plugin in ChatPanel, which owns navigation. */
  hostFor: (pluginId: string) => WidgetHost;
}

const WidgetCard: React.FC<WidgetCardHostProps> = ({ record, live, hostFor }) => {
  // Decided once, at mount: a re-render must not replay the arrival.
  const fresh = useRef(Date.now() - record.at < FRESH_MS).current;
  const plugin = getWidgetPlugin(record.plugin);
  if (!plugin) {
    return (
      <div className="cc-widget-card cc-widget-card--line">
        <span className="material-symbols-outlined cc-widget-card-icon" aria-hidden>widgets</span>
        <span className="cc-widget-card-line">Shown with “{record.plugin}”, which this version of the app does not have.</span>
      </div>
    );
  }
  const Card = plugin.Card;
  return (
    <div className={fresh ? "cc-widget-arrive" : undefined} data-widget-card={record.plugin}>
      <Card record={record} live={live} host={hostFor(plugin.id)} />
    </div>
  );
};

export default React.memo(WidgetCard);
