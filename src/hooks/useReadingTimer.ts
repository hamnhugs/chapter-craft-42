import { useEffect, useRef, useSyncExternalStore } from "react";
import { ReadingClock, type Credit } from "@/lib/readingClock";
import { readingLog } from "@/lib/readingLog";
import { coverage } from "@/lib/coverage/store";
import { countWords } from "@/lib/wormholes/passages";

const STEP_MS = 15_000;
const ACTIVITY = ["pointerdown", "pointermove", "wheel", "keydown", "scroll", "touchmove"] as const;
/** A page seen for less than this was on the way to another one. */
const LEAF_MS = 3_000;
/** pointermove fires hundreds of times a second; once every few is enough. */
const ACTIVITY_EVERY_MS = 2_000;

/**
 * Counts reading time for the book on screen.
 *
 * `visibilitychange` is where time is settled: on a phone it is the last event
 * a page is sure to get. Everything is already in localStorage by then, so
 * the upload that follows may fail without losing anything.
 */
export function useReadingTimer({ bookId, ready, page, listening, pageText, frame, frameVersion }: {
  bookId: string | null;
  /** The book is really showing, not still loading. */
  ready: boolean;
  page: number | null;
  listening: boolean;
  /** The words of a page. With it, each page keeps its own record (lib/coverage). */
  pageText?: ((page: number) => Promise<string>) | null;
  /** An HTML book lives in an iframe, whose events never reach this window. */
  frame?: React.RefObject<HTMLIFrameElement>;
  frameVersion?: number;
}) {
  const clockRef = useRef<{ clock: ReadingClock; take: (c: Credit) => void; settlePage: () => void } | null>(null);
  const pageRef = useRef(page);
  /** This visit to this page: time not yet on its record, and its length. */
  const visit = useRef({ ms: 0, stayed: false });
  const wordsRef = useRef(new Map<number, number>());
  const pageTextRef = useRef(pageText);
  pageTextRef.current = pageText;
  const listeningRef = useRef(listening);
  const touch = useRef<() => void>(() => {});

  useEffect(() => {
    if (!bookId || !ready) return;
    const clock = new ReadingClock(Date.now(), document.visibilityState === "visible");
    const pending: Credit = { readMs: 0, listenMs: 0 };
    wordsRef.current.clear();
    visit.current = { ms: 0, stayed: false };
    const take = (c: Credit) => { pending.readMs += c.readMs; pending.listenMs += c.listenMs; visit.current.ms += c.readMs; };
    const settlePage = () => {
      const v = visit.current, at = pageRef.current;
      if (!v.stayed && v.ms < LEAF_MS) return;
      if (at && pageTextRef.current && v.ms > 0) coverage.seen(bookId, at, v.ms, wordsRef.current.get(at) ?? null);
      visit.current = { ms: 0, stayed: true };
    };
    const settle = () => {
      settlePage();
      readingLog.spent(bookId, { ...pending }, pageRef.current);
      pending.readMs = pending.listenMs = 0;
    };
    clockRef.current = { clock, take, settlePage };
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
      void coverage.sync();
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
    // The time up to now belongs to the page being left, not the new one.
    const c = clockRef.current;
    if (c && pageRef.current !== page) {
      c.take(c.clock.step(Date.now()));
      c.settlePage();
      visit.current = { ms: 0, stayed: false };
    }
    pageRef.current = page;
    touch.current();
  }, [page]);

  useEffect(() => {
    if (!ready || !page || !pageText || wordsRef.current.has(page)) return;
    let live = true;
    void pageText(page).then((t) => { if (live) wordsRef.current.set(page, countWords(t)); }).catch(() => { /* judged as an ordinary page */ });
    return () => { live = false; };
  }, [page, pageText, ready]);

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

/** Which pages of each book are covered, live. Returns a new number on every change. */
export const useCoverage = () => useSyncExternalStore(coverage.subscribe, coverage.getVersion);

/** Every book's activity, live. */
export function useReadingLog() {
  return useSyncExternalStore(readingLog.subscribe, readingLog.getSnapshot);
}
