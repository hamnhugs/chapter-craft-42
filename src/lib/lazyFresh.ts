import { lazy, type ComponentType } from "react";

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
