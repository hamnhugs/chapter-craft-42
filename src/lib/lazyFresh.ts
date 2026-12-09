import { createElement, lazy, useState, type ComponentProps, type ComponentType } from "react";

// Each deploy renames every code chunk. A tab (or installed app window) left
// open across a deploy still asks for the old names, the host answers with
// index.html, and the import fails — for good, since React.lazy keeps the
// rejection. So when a chunk fails to load and the site has moved to a newer
// build, reload once to pick it up.

const RELOAD_KEY = "cc.chunkReloadAt";
const RELOAD_GAP_MS = 60_000;

/** True when the server's index.html no longer loads the entry script this page runs. */
export async function newBuildIsOut(): Promise<boolean> {
  const entry = document
    .querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]')
    ?.getAttribute("src");
  if (!entry) return false; // dev server: no hashed entry
  try {
    const res = await fetch(`${window.location.pathname}?build-check=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) return false;
    return !(await res.text()).includes(entry);
  } catch {
    return false; // offline: a reload would only make it worse
  }
}

/** Reloads for the newer build. False when there is none, or we only just reloaded. */
export async function reloadIfNewBuild(): Promise<boolean> {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
  } catch { /* storage blocked */ }
  if (Date.now() - last < RELOAD_GAP_MS) return false;
  if (!(await newBuildIsOut())) return false;
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch { /* storage blocked */ }
  window.location.reload();
  return true;
}

/** React.lazy that survives a deploy: a failed chunk load reloads onto the new build. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyFresh<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  return lazy(() =>
    load().catch(async (err) => {
      console.error("Code chunk failed to load:", err);
      // Reloading: stay pending so the spinner shows instead of an error flash.
      if (await reloadIfNewBuild()) return new Promise<{ default: T }>(() => {});
      throw err;
    }),
  );
}

/**
 * lazyFresh, plus a way to start the download early.
 *
 * Splitting a screen out of the startup script must not make it slower to
 * open. `preload()` fetches the chunk ahead of the tap (when the app goes idle
 * after starting, or as the finger lands on the tab), so by the time React
 * asks for it the answer is already there. Calling it twice costs nothing; a
 * failed preload is forgotten, so opening the screen tries again.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyFreshPreload<T extends ComponentType<any>>(load: () => Promise<{ default: T }>) {
  let pending: Promise<{ default: T }> | null = null;
  let loaded: T | null = null;
  const once = () => {
    if (!pending) {
      pending = load();
      pending.then(
        (m) => {
          loaded = m.default;
        },
        () => {
          pending = null;
        },
      );
    }
    return pending;
  };
  const Lazy = lazyFresh(once);
  // React.lazy suspends once even when its chunk is already here, which would
  // flash the fallback on every first open. So a screen whose code has
  // arrived is drawn directly. The choice is made once per mount: swapping
  // from one to the other mid-life would remount the screen and lose its state.
  const Component = (props: ComponentProps<T>) => {
    const [Impl] = useState<ComponentType<ComponentProps<T>>>(
      () => (loaded ?? Lazy) as unknown as ComponentType<ComponentProps<T>>,
    );
    return createElement(Impl, props);
  };
  return Object.assign(Component, {
    preload: () => {
      once().catch(() => {
        /* opening the screen will try again, and report it */
      });
    },
  });
}

/** Run `task` when the browser has a quiet moment (or shortly, where it cannot say). */
export function whenIdle(task: () => void, timeout = 4000): () => void {
  const w = window as Window & {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
    cancelIdleCallback?: (id: number) => void;
  };
  if (typeof w.requestIdleCallback === "function") {
    const id = w.requestIdleCallback(task, { timeout });
    return () => w.cancelIdleCallback?.(id);
  }
  const id = window.setTimeout(task, 1200);
  return () => window.clearTimeout(id);
}
