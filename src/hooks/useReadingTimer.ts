import { useEffect, useRef, useSyncExternalStore } from "react";
import { ReadingClock, type Credit } from "@/lib/readingClock";
import { readingLog } from "@/lib/readingLog";

const STEP_MS = 15_000;
const ACTIVITY = ["pointerdown", "pointermove", "wheel", "keydown", "scroll", "touchmove"] as const;
/** pointermove fires hundreds of times a second; once every few is enough. */
const ACTIVITY_EVERY_MS = 2_000;

/**
 * Counts reading time for the book on screen.
 *
 * `visibilitychange` is where time is settled: on a phone it is the last event
 * a page is sure to get. Everything is already in localStorage by then, so
 * the upload that follows may fail without losing anything.
 */
export function useReadingTimer({ bookId, ready, page, listening, frame, frameVersion }: {
  bookId: string | null;
  /** The book is really showing, not still loading. */
  ready: boolean;
  page: number | null;
  listening: boolean;
  /** An HTML book lives in an iframe, whose events never reach this window. */
  frame?: React.RefObject<HTMLIFrameElement>;
  frameVersion?: number;
}) {
  const clockRef = useRef<{ clock: ReadingClock; take: (c: Credit) => void } | null>(null);
  const pageRef = useRef(page);
  const listeningRef = useRef(listening);
  const touch = useRef<() => void>(() => {});

  useEffect(() => {
    if (!bookId || !ready) return;
    const clock = new ReadingClock(Date.now(), document.visibilityState === "visible");
    const pending: Credit = { readMs: 0, listenMs: 0 };
    const take = (c: Credit) => { pending.readMs += c.readMs; pending.listenMs += c.listenMs; };
    const settle = () => {
      readingLog.spent(bookId, { ...pending }, pageRef.current);
      pending.readMs = pending.listenMs = 0;
    };
    clockRef.current = { clock, take };
    if (listeningRef.current) clock.setListening(Date.now(), true);
    readingLog.opened(bookId);

    let lastTouch = 0;
    touch.current = () => {
      const now = Date.now();
      if (now - lastTouch < ACTIVITY_EVERY_MS) return;
      lastTouch = now;
      take(clock.activity(now));
    };
    const onActivity = () => touch.current();
    const onVisibility = () => {
      take(clock.setVisible(Date.now(), document.visibilityState === "visible"));
      settle();
      void readingLog.sync({ force: true });
    };
    const onHide = () => { take(clock.step(Date.now())); settle(); };
    const timer = window.setInterval(() => {
      take(clock.step(Date.now()));
      settle();
      void readingLog.sync();
    }, STEP_MS);
    for (const e of ACTIVITY) window.addEventListener(e, onActivity, { capture: true, passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onHide);
    return () => {
      window.clearInterval(timer);
      for (const e of ACTIVITY) window.removeEventListener(e, onActivity, { capture: true });
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onHide);
      onHide();
      clockRef.current = null;
      touch.current = () => {};
      void readingLog.sync({ force: true });
    };
  }, [bookId, ready]);

  useEffect(() => {
    pageRef.current = page;
    touch.current();
  }, [page]);

  useEffect(() => {
    listeningRef.current = listening;
    const c = clockRef.current;
    if (c) c.take(c.clock.setListening(Date.now(), listening));
  }, [listening]);

  useEffect(() => {
    const doc = frame?.current?.contentDocument;
    if (!doc) return;
    const on = () => touch.current();
    for (const e of ACTIVITY) doc.addEventListener(e, on, { capture: true, passive: true });
    return () => { for (const e of ACTIVITY) doc.removeEventListener(e, on, { capture: true }); };
  }, [frame, frameVersion]);
}

/** Every book's activity, live. */
export function useReadingLog() {
  return useSyncExternalStore(readingLog.subscribe, readingLog.getSnapshot);
}
