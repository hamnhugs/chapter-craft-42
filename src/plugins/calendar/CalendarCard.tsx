import React from "react";
import type { WidgetCardProps, WidgetCardRecord } from "@/plugins/types";
import Agenda from "./Agenda";
import { sayDate, sayTime, type ChangeCardData, type DayCardData, type WeekCardData } from "./calendarData";

/**
 * The calendar in the transcript.
 *
 * A card is a RECORD of what Chat read or changed at that moment. It draws the
 * data it was handed and never asks Equilibrium again, so the card under "I
 * added lunch on Tuesday" still shows that, even after lunch has moved. The
 * current calendar is one tap away, in the live view.
 *
 * Kept inside the limits the chat products publish for inline cards: no
 * scrolling inside it, no tabs, two buttons at most.
 */

const VERB_ICON: Record<string, string> = {
  added: "add_circle",
  done: "task_alt",
  started: "play_circle",
  paused: "pause_circle",
  missed: "replay",
  "let go": "do_not_disturb_on",
  back: "undo",
  moved: "swap_horiz",
  changed: "edit",
  deleted: "delete",
  skipped: "skip_next",
  restored: "undo",
};

const cap = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function calendarSummary(record: WidgetCardRecord): string {
  if (record.kind === "day") {
    const d = record.data as DayCardData;
    const n = d.day.blocks.filter((b) => !b.skipped).length;
    return `${d.day.date === d.today ? "Today" : sayDate(d.day.date)}: ${n} ${n === 1 ? "block" : "blocks"}`;
  }
  if (record.kind === "week") {
    const w = record.data as WeekCardData;
    const items = w.days.reduce((k, d) => k + d.items, 0);
    return `Week of ${sayDate(w.weekOf)}: ${items} ${items === 1 ? "thing" : "things"}`;
  }
  const c = record.data as ChangeCardData;
  const where = [c.weekday ? cap(c.weekday).slice(0, 3) : c.date ? sayDate(c.date) : "", c.when].filter(Boolean).join(" ");
  return `${cap(c.verb)}: ${c.title}${c.count && c.count > 1 ? ` (${c.count} days)` : ""}${where ? `, ${where}` : ""}`;
}

const stamp = (at: number) => new Date(at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).toLowerCase().replace(" ", "");

const CalendarCard: React.FC<WidgetCardProps> = ({ record, live, host }) => {
  const summary = calendarSummary(record);
  const change = record.kind === "change" ? (record.data as ChangeCardData) : null;
  const open = () => host.openSurface(change ? { date: change.date, focusId: change.focusId } : record.kind === "day" ? { date: (record.data as DayCardData).day.date } : undefined);

  // An older card, or a receipt: one line and the way to the live calendar.
  if (!live || change) {
    return (
      <div className="cc-widget-card cc-widget-card--line" data-live={live || undefined} data-kind={record.kind}>
        <span className="material-symbols-outlined cc-widget-card-icon" aria-hidden>{change ? (VERB_ICON[change.verb] ?? "event") : "event"}</span>
        <span className="cc-widget-card-line">
          {summary}
          {!live && <span className="cc-widget-card-stamp"> · as of {stamp(record.at)}</span>}
        </span>
        {change?.book && live && (
          <button type="button" className="cc-widget-btn" onClick={() => host.openBook(change.book!.id)}>
            Open book
          </button>
        )}
        <button type="button" className="cc-widget-btn" onClick={open}>
          Open calendar
        </button>
      </div>
    );
  }

  if (record.kind === "week") {
    const w = record.data as WeekCardData;
    return (
      <div className="cc-widget-card" data-live data-kind="week" aria-label={summary}>
        <div className="cc-widget-card-head">
          <span className="material-symbols-outlined cc-widget-card-icon" aria-hidden>calendar_view_week</span>
          <span className="cc-widget-card-title">Week of {sayDate(w.weekOf)}</span>
        </div>
        <div className="cc-cal-strip" role="list">
          {w.days.map((d) => (
            <div key={d.date} role="listitem" className="cc-cal-cell" data-today={d.date === w.today || undefined} data-past={d.date < w.today || undefined} aria-label={`${d.weekday}: ${d.items} planned, ${d.done} done`}>
              <span className="cc-cal-cell-day">{d.weekday.slice(0, 1)}</span>
              <span className="cc-cal-cell-num">{Number(d.date.slice(8))}</span>
              <span className="cc-cal-dots" aria-hidden>
                {Array.from({ length: Math.min(4, d.items) }, (_, i) => (
                  <i key={i} data-done={i < Math.round((d.done / Math.max(1, d.items)) * Math.min(4, d.items)) || undefined} />
                ))}
              </span>
            </div>
          ))}
        </div>
        {w.next.length > 0 && (
          <ul className="cc-cal-next">
            {w.next.map((n, i) => (
              <li key={i}>
                <span className="cc-cal-time">{n.date === w.today ? "" : `${n.weekday.slice(0, 3)} `}{n.start === null ? "" : sayTime(n.start)}</span>
                <span className="truncate">{n.title}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="cc-widget-card-actions">
          <button type="button" className="cc-widget-btn cc-widget-btn--main" onClick={open}>Open calendar</button>
        </div>
      </div>
    );
  }

  const d = record.data as DayCardData;
  const isToday = d.day.date === d.today;
  return (
    <div className="cc-widget-card" data-live data-kind="day" aria-label={summary}>
      <div className="cc-widget-card-head">
        <span className="material-symbols-outlined cc-widget-card-icon" aria-hidden>event</span>
        <span className="cc-widget-card-title">{isToday ? "Today" : cap(d.day.weekday)} · {sayDate(d.day.date)}</span>
      </div>
      <Agenda day={d.day} now={isToday ? d.now : null} limit={4} />
      <div className="cc-widget-card-actions">
        <button type="button" className="cc-widget-btn cc-widget-btn--main" onClick={open}>Open calendar</button>
      </div>
    </div>
  );
};

export default CalendarCard;
