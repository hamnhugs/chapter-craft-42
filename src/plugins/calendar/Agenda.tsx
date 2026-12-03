import React from "react";
import { agenda, sayTime, type CalBook, type CalDay, type CalTask } from "./calendarData";

/**
 * A day as a list: the one drawing both the card in the transcript and the
 * live view use, so they can never disagree about what a day looks like.
 *
 * A list, not a time grid: seven columns do not fit a phone, and a grid of
 * mostly empty hours spends a small card on nothing.
 */
export interface AgendaProps {
  day: CalDay;
  /** Minutes after midnight, or null when the day is not today. */
  now: number | null;
  /** Show at most this many rows, then "+N more". */
  limit?: number;
  /** The live view: tasks can be ticked and books opened. A card passes neither. */
  onComplete?: (task: CalTask) => void;
  onOpenBook?: (book: CalBook) => void;
  /** A task or block to glow. */
  focusId?: string | null;
}

const Agenda: React.FC<AgendaProps> = ({ day, now, limit, onComplete, onOpenBook, focusId }) => {
  const rows = agenda(day);
  const shown = limit ? rows.slice(0, limit) : rows;
  const more = rows.length - shown.length;
  if (rows.length === 0) return <p className="cc-cal-empty">Nothing planned.</p>;
  return (
    <ul className="cc-cal-agenda">
      {shown.map((r) => {
        const current = now !== null && r.start !== null && r.end !== null && r.start <= now && now < r.end && !r.skipped;
        const past = now !== null && r.end !== null && r.end <= now;
        return (
          <li
            key={r.key}
            className="cc-cal-row"
            data-current={current || undefined}
            data-past={past || undefined}
            data-skipped={r.skipped || undefined}
            data-focus={(focusId && r.blockId === focusId) || undefined}
          >
            <span className="cc-cal-time">{r.start === null ? "" : sayTime(r.start)}</span>
            <div className="cc-cal-what">
              <span className="cc-cal-title">
                {r.title}
                {current && <span className="cc-cal-now">now</span>}
                {r.skipped && <span className="cc-cal-note">skipped today</span>}
              </span>
              {r.tasks.map((t) => {
                const done = t.status === "done";
                return (
                  <span key={t.id} className="cc-cal-task" data-done={done || undefined} data-status={t.status} data-focus={(focusId && t.id === focusId) || undefined}>
                    {onComplete ? (
                      <button
                        type="button"
                        className="cc-cal-check"
                        disabled={done || t.status === "dropped"}
                        aria-label={done ? `${t.title}: done` : `Mark ${t.title} done`}
                        onClick={() => onComplete(t)}
                      >
                        <span className="material-symbols-outlined" aria-hidden>{done ? "check_circle" : "radio_button_unchecked"}</span>
                      </button>
                    ) : (
                      <span className="material-symbols-outlined cc-cal-dot" aria-hidden>{done ? "check_circle" : "radio_button_unchecked"}</span>
                    )}
                    <span className="cc-cal-task-title">
                      {t.title}
                      {t.running && <span className="cc-cal-now">running</span>}
                      {t.status === "missed" && <span className="cc-cal-note">missed, not failed</span>}
                      {t.status === "dropped" && <span className="cc-cal-note">let go</span>}
                    </span>
                    {t.book &&
                      (onOpenBook ? (
                        <button type="button" className="cc-cal-book" onClick={() => onOpenBook(t.book!)} aria-label={`Open ${t.book.title}`}>
                          <span className="material-symbols-outlined" aria-hidden>auto_stories</span>
                          <span className="truncate">{t.book.title}</span>
                        </button>
                      ) : (
                        <span className="cc-cal-book" data-static>
                          <span className="material-symbols-outlined" aria-hidden>auto_stories</span>
                          <span className="truncate">{t.book.title}</span>
                        </span>
                      ))}
                  </span>
                );
              })}
            </div>
          </li>
        );
      })}
      {more > 0 && <li className="cc-cal-more">+{more} more</li>}
    </ul>
  );
};

export default Agenda;
