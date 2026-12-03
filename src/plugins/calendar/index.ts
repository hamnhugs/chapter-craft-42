import { getLink } from "@/lib/equilibriumLink";
import type { WidgetPlugin } from "@/plugins/types";
import { calendarIsStandIn } from "./calendarData";
import CalendarCard, { calendarSummary } from "./CalendarCard";
import { calendarLive } from "./calendarLive";
import CalendarSurface, { useCalendarPeek } from "./CalendarSurface";

/** The calendar is Equilibrium, a separate app. Nothing of it is kept here:
 *  every look and every change is a call to its API with the linked key. */
export const calendarPlugin: WidgetPlugin = {
  id: "calendar",
  title: "Calendar",
  icon: "calendar_month",
  unavailable: () => (getLink() || calendarIsStandIn() ? null : "No calendar is linked. Make a link code on Equilibrium's Health tab and paste it in Settings → Account → Equilibrium."),
  Card: CalendarCard,
  Surface: CalendarSurface,
  opened: (p) => calendarLive.focus(typeof p.focusId === "string" ? p.focusId : null, typeof p.date === "string" ? p.date : undefined),
  usePeek: useCalendarPeek,
  summary: calendarSummary,
};
