import { useEffect, useRef } from "react";

type WakeLockSentinelLike = {
  release(): Promise<void>;
  released?: boolean;
  addEventListener?: (type: "release", cb: () => void) => void;
};
type NavigatorWithWakeLock = Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> } };

/**
 * Keeps the screen on while `active` (Screen Wake Lock API).
 *
 * The lock is not ours to keep: the browser drops it whenever the page is
 * hidden, and the phone may take it back at any time (low battery, Battery
 * Saver). So it is asked for again on the way back to the page, whenever it
 * is taken away while the page is still showing, and on a slow heartbeat.
 *
 * `onRefused` is told, once per activation, when the screen cannot be kept
 * on at all — no such API, or the phone said no — so the caller can say so.
 */
export function useWakeLock(active: boolean, onRefused?: (why: "unsupported" | "denied") => void) {
  const refusedRef = useRef(onRefused);
  refusedRef.current = onRefused;
  useEffect(() => {
    if (!active) return;
    const nav = navigator as NavigatorWithWakeLock;
    if (!nav.wakeLock) {
      refusedRef.current?.("unsupported");
      return;
    }
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;
    let asking = false;
    let told = false;
    const acquire = async () => {
      if (cancelled || asking || document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      asking = true;
      try {
        const s = await nav.wakeLock!.request("screen");
        if (cancelled) {
          s.release().catch(() => {});
          return;
        }
        sentinel = s;
        // Taken back while we are still on screen: ask again.
        s.addEventListener?.("release", () => {
          if (sentinel === s) sentinel = null;
          if (!cancelled) window.setTimeout(acquire, 250);
        });
      } catch {
        if (!told && !cancelled) {
          told = true;
          refusedRef.current?.("denied");
        }
      } finally {
        asking = false;
      }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void acquire(); };
    void acquire();
    document.addEventListener("visibilitychange", onVisible);
    // A refusal is often temporary (the charger goes in, Battery Saver goes off).
    const beat = window.setInterval(acquire, 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(beat);
      document.removeEventListener("visibilitychange", onVisible);
      sentinel?.release().catch(() => {});
    };
  }, [active]);
}
