import React, { useCallback, useEffect, useRef } from "react";
import type { WidgetSurfaceProps } from "@/plugins/types";
import { wormGesture } from "@/lib/wormGesture";
import Agenda from "./Agenda";
import { dayCounts, peekLine, sayDate, type CalBook, type CalTask } from "./calendarData";
import { calendarLive, selectedDay, todayOf, useCalendarLive } from "./calendarLive";

/**
 * The live calendar: a strip of the week's seven days over the chosen day's
 * list. It is the only place the calendar is drawn from Equilibrium as it is
 * NOW, and it redraws itself whenever Chat changes something.
 *
 * Everything here can also be asked for out loud ("what's on Thursday", "mark
 * it done"), so hands-free never needs a tap; the taps are for when a tap is
 * quicker.
 */
const CalendarSurface: React.FC<WidgetSurfaceProps> = ({ host }) => {
  const s = useCalendarLive();
  const day = selectedDay(s);
  const listRef = useRef<HTMLDivElement>(null);

  const complete = useCallback((t: CalTask) => {
    // The tick shows at once; the worm cheers because something was FINISHED.
    wormGesture("cheer");
    void calendarLive.complete(t.id).then((err) => {
      if (err) wormGesture("oops");
    });
  }, []);
  const openBook = useCallback((b: CalBook) => host.openBook(b.id), [host]);

  // What Chat just touched scrolls into view inside the list (never the page).
  useEffect(() => {
    if (!s.focusId) return;
    const el = listRef.current?.querySelector<HTMLElement>("[data-focus]");
    el?.scrollIntoView({ block: "nearest" });
  }, [s.focusId, s.selected, s.days]);

  if (!s.days) {
    return (
      <div className="cc-cal-surface">
        {s.error ? (
          <div className="cc-cal-empty" role="alert">
            {s.error}{" "}
            <button type="button" className="cc-widget-btn" onClick={() => void calendarLive.refresh()}>Try again</button>
          </div>
        ) : (
          <p className="cc-cal-empty">Opening your calendar…</p>
        )}
      </div>
    );
  }

  const thisWeek = s.days.some((d) => d.date === s.today);
  return (
    <div className="cc-cal-surface">
      <div className="cc-cal-nav">
        <button type="button" className="cc-cal-arrow" aria-label="Week before" onClick={() => calendarLive.shiftWeek(-1)}>
          <span className="material-symbols-outlined" aria-hidden>chevron_left</span>
        </button>
        <div className="cc-cal-strip" role="tablist" aria-label="Days of the week">
          {s.days.map((d) => {
            const c = dayCounts(d);
            const dots = Math.min(4, c.items);
            return (
              <button
                key={d.date}
                type="button"
                role="tab"
                aria-selected={d.date === s.selected}
                aria-label={`${d.weekday} ${Number(d.date.slice(8))}: ${c.items} planned, ${c.done} done`}
                className="cc-cal-cell"
                data-today={d.date === s.today || undefined}
                data-selected={d.date === s.selected || undefined}
                data-past={d.date < s.today || undefined}
                onClick={() => calendarLive.select(d.date)}
              >
                <span className="cc-cal-cell-day">{d.weekday.slice(0, 1)}</span>
                <span className="cc-cal-cell-num">{Number(d.date.slice(8))}</span>
                <span className="cc-cal-dots" aria-hidden>
                  {Array.from({ length: dots }, (_, i) => (
                    <i key={i} data-done={i < Math.round((c.done / Math.max(1, c.items)) * dots) || undefined} />
                  ))}
                </span>
              </button>
            );
          })}
        </div>
        <button type="button" className="cc-cal-arrow" aria-label="Week after" onClick={() => calendarLive.shiftWeek(1)}>
          <span className="material-symbols-outlined" aria-hidden>chevron_right</span>
        </button>
      </div>
      <div className="cc-cal-dayhead">
        <span className="cc-cal-dayname">
          {day ? (day.date === s.today ? "Today" : day.weekday) : ""}
          {day && <span className="cc-cal-daydate"> · {sayDate(day.date)}</span>}
        </span>
        {s.error && <span className="cc-cal-note" role="alert">{s.error}</span>}
        {(!thisWeek || s.selected !== s.today) && (
          <button type="button" className="cc-widget-btn" onClick={() => calendarLive.goToday()}>Today</button>
        )}
      </div>
      <div className="cc-cal-list" ref={listRef} role="tabpanel">
        {day && <Agenda day={day} now={day.date === s.today ? s.now : null} onComplete={complete} onOpenBook={openBook} focusId={s.focusId} />}
      </div>
    </div>
  );
};

/** The collapsed bar's line: what is on now, or what is next. */
export function useCalendarPeek(): string {
  const s = useCalendarLive();
  if (!s.days) return s.error ? "Calendar: could not be read" : "Calendar";
  return peekLine(todayOf(s), s.now);
}

export default CalendarSurface;
