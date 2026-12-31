/**
 * How long somebody was really reading.
 *
 * "The book was open" is not reading: a page left up over lunch would count an
 * hour. So time only counts while the page is on screen AND the reader did
 * something (turned a page, scrolled, tapped) in the last few minutes — the
 * same idea as KOReader's cap on time per page. Listening is different: the
 * voice is the activity, so it counts with the screen off.
 *
 * Pure: every method is told the time.
 */

/** A dense page can take a few minutes with no touch at all. */
export const IDLE_MS = 3 * 60_000;
/** The most one step may credit. The clock is stepped every 15 s, and browsers
 *  slow a hidden tab's timers to one a minute; anything longer means the
 *  machine was asleep. */
export const MAX_STEP_MS = 90_000;

export interface Credit { readMs: number; listenMs: number }

export class ReadingClock {
  private last: number;
  private activeUntil: number;
  private visible: boolean;
  private listening = false;

  constructor(now: number, visible: boolean) {
    this.last = now;
    this.visible = visible;
    this.activeUntil = now + IDLE_MS;
  }

  /** Credit the time since the last step, under the state that held during it. */
  step(now: number): Credit {
    const from = this.last;
    this.last = now;
    const span = Math.min(MAX_STEP_MS, Math.max(0, now - from));
    if (this.listening) return { readMs: 0, listenMs: span };
    if (!this.visible) return { readMs: 0, listenMs: 0 };
    return { readMs: Math.max(0, Math.min(span, this.activeUntil - from)), listenMs: 0 };
  }

  activity(now: number): Credit {
    const c = this.step(now);
    this.activeUntil = now + IDLE_MS;
    return c;
  }

  setVisible(now: number, visible: boolean): Credit {
    const c = this.step(now);
    if (visible && !this.visible) this.activeUntil = now + IDLE_MS;
    this.visible = visible;
    return c;
  }

  setListening(now: number, listening: boolean): Credit {
    const c = this.step(now);
    // The voice stopping is the moment the reader is back on their own.
    if (this.listening && !listening) this.activeUntil = now + IDLE_MS;
    this.listening = listening;
    return c;
  }
}
