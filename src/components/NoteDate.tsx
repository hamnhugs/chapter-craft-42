import { useState, useSyncExternalStore } from "react";
import { exactDate, friendlyDate, localDay, msToMidnight, parseDate } from "@/lib/noteDates";

// One timer for the whole page: every date redraws when the day turns, so a
// list left open overnight stops calling yesterday's note "Today".
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | undefined;
const tell = () => listeners.forEach((l) => l());
const arm = () => {
  clearTimeout(timer);
  timer = setTimeout(() => { tell(); arm(); }, msToMidnight(new Date()) + 50);
};
// Timers sleep with the phone or laptop; coming back checks the day again.
const wake = () => { if (document.visibilityState === "visible") { tell(); arm(); } };
function subscribe(l: () => void) {
  listeners.add(l);
  if (listeners.size === 1) { arm(); document.addEventListener("visibilitychange", wake); }
  return () => {
    listeners.delete(l);
    if (listeners.size === 0) { clearTimeout(timer); document.removeEventListener("visibilitychange", wake); }
  };
}
const today = () => localDay(new Date());

/**
 * When something was entered: friendly to read, exact on hover and for screen
 * readers. `tap` makes it a button that swaps to the exact date, for places
 * where a finger has no other way to it (never inside another button).
 */
export function NoteDate({ at, label = "Added", showLabel, long, tap, className = "" }: {
  at: string | number | null | undefined;
  /** Said before the date by screen readers, and on screen with showLabel. */
  label?: string;
  showLabel?: boolean;
  long?: boolean;
  tap?: boolean;
  className?: string;
}) {
  useSyncExternalStore(subscribe, today, today);
  const [open, setOpen] = useState(false);
  const d = parseDate(at);
  if (!d) return null;
  const exact = exactDate(d);
  // `relative` keeps the hidden label below inside: without it, it hangs off
  // whatever box is positioned further up, and stretches it.
  const time = (
    <time dateTime={d.toISOString()} title={exact} className={`relative ${tap ? "" : className}`}>
      <span aria-hidden>{showLabel ? `${label} ` : ""}{open ? exact : friendlyDate(d, { long })}</span>
      <span className="sr-only">{label} {exact}</span>
    </time>
  );
  if (!tap) return time;
  return (
    <button
      type="button"
      onClick={() => setOpen((o) => !o)}
      className={`text-left rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${className}`}
    >
      {time}
    </button>
  );
}
