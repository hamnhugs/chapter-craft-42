import { useEffect, useRef } from "react";

type WakeLockSentinelLike = { release(): Promise<void>; released?: boolean };
type NavigatorWithWakeLock = Navigator & { wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> } };

/**
 * Keeps the screen on while `active` (Screen Wake Lock API). The browser drops
 * the lock whenever the page is hidden, so it is re-requested on return.
 * Unsupported or refused (battery saver): optionally reports why it cannot
 * keep the screen awake; callers that do not need a notice stay silent.
 */
export function useWakeLock(active: boolean, onIssue?: (why: "unsupported" | "denied") => void) {
  const onIssueRef = useRef(onIssue);
  useEffect(() => {
    onIssueRef.current = onIssue;
  }, [onIssue]);

  useEffect(() => {
    const nav = navigator as NavigatorWithWakeLock;
    if (!active) return;
    if (!nav.wakeLock) {
      onIssueRef.current?.("unsupported");
      return;
    }
    let sentinel: WakeLockSentinelLike | null = null;
    let cancelled = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible" || (sentinel && !sentinel.released)) return;
      try {
        const s = await nav.wakeLock!.request("screen");
        if (cancelled) s.release().catch(() => {});
        else sentinel = s;
      } catch {
        onIssueRef.current?.("denied");
      }
    };
    const onVisible = () => { if (document.visibilityState === "visible") acquire(); };
    acquire();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      sentinel?.release().catch(() => {});
    };
  }, [active]);
}
