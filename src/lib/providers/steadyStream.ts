// A reply that never starts must not hold a conversation hostage.
//
// Nothing in the browser ends a request that has gone quiet: a phone that
// changed from wifi to mobile data leaves the old connection open and empty,
// and OpenRouter sends keep-alive comments while a model is stuck in a queue,
// so even the bytes look alive. Hands-free then sat in "thinking" for good.
//
// So silence is measured between parsed events, not bytes. A request that broke
// or stalled before its FIRST event is sent once more: nothing had been said
// and no tool had run. After the first event it is never repeated.

import { ProviderError } from "./types";

export interface SteadyOptions {
  signal?: AbortSignal;
  /** Longest silence between two events. */
  idleMs: number;
  retries?: number;
  onRetry?: (why: "stalled" | "network") => void;
}

export class StalledError extends Error {
  constructor(ms: number) {
    super(`No answer for ${Math.round(ms / 1000)} seconds. Try again, or pick another model.`);
    this.name = "StalledError";
  }
}

/** A timer this late means the device was asleep: that was not the model's
 *  silence, and the answer may be waiting behind it. */
const ASLEEP_MS = 5000;
const RETRY_AFTER_MS = 800;
const ONLINE_WAIT_MS = 10_000;

const stopped = () => new DOMException("Stopped", "AbortError");

/** Reaching the service failed; the service did not refuse. */
export function isConnectionError(e: unknown): boolean {
  if (e instanceof ProviderError) return e.code === "network" || [502, 503, 504].includes(e.status ?? 0);
  return e instanceof TypeError && /fetch|network|load failed|connection/i.test(e.message);
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) return resolve();
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });
}

/** `open` is called once per attempt, with that attempt's own signal. */
export async function* steadyStream<T>(open: (signal: AbortSignal) => AsyncIterable<T>, o: SteadyOptions): AsyncGenerator<T, void, unknown> {
  for (let attempt = 0; ; attempt++) {
    if (o.signal?.aborted) throw stopped();
    const ctl = new AbortController();
    const pass = () => ctl.abort();
    o.signal?.addEventListener("abort", pass, { once: true });
    let started = false;
    let again: "stalled" | "network" | null = null;
    try {
      const it = open(ctl.signal)[Symbol.asyncIterator]();
      for (;;) {
        const r = await nextWithin(it, o.idleMs);
        if (r.done) return;
        started = true;
        yield r.value;
      }
    } catch (e) {
      if (o.signal?.aborted) throw e instanceof DOMException ? e : stopped();
      const why = e instanceof StalledError ? "stalled" : isConnectionError(e) ? "network" : null;
      if (!why || started || attempt >= (o.retries ?? 1)) throw e;
      again = why;
    } finally {
      // Also when the reader walks away early: the request must not run on.
      o.signal?.removeEventListener("abort", pass);
      ctl.abort();
    }
    o.onRetry?.(again!);
    if (again === "network") {
      await pause(RETRY_AFTER_MS, o.signal);
      for (let w = 0; typeof navigator !== "undefined" && navigator.onLine === false && w < ONLINE_WAIT_MS && !o.signal?.aborted; w += 250) await pause(250, o.signal);
    }
  }
}

function nextWithin<T>(it: AsyncIterator<T>, ms: number): Promise<IteratorResult<T>> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;
    const wait = (left: number) => {
      const due = Date.now() + left;
      timer = setTimeout(() => {
        if (Date.now() - due > ASLEEP_MS) wait(Math.min(ms, 15_000));
        else reject(new StalledError(ms));
      }, left);
    };
    wait(ms);
    it.next().then((r) => { clearTimeout(timer); resolve(r); }, (e) => { clearTimeout(timer); reject(e); });
  });
}

/** `p`, or an error once `ms` have passed or the turn is stopped. */
export function within<T>(p: Promise<T>, ms: number, signal: AbortSignal | undefined, late: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => end(() => reject(new Error(late))), ms);
    const stop = () => end(() => reject(stopped()));
    const end = (f: () => void) => { clearTimeout(timer); signal?.removeEventListener("abort", stop); f(); };
    if (signal?.aborted) { stop(); p.catch(() => {}); return; }
    signal?.addEventListener("abort", stop, { once: true });
    p.then((v) => end(() => resolve(v)), (e) => end(() => reject(e)));
  });
}
