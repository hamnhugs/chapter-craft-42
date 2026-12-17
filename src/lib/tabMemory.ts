/**
 * Which dock tab the person was on, kept across a reload.
 *
 * A reload used to land on Chat every time. Reloads the person never asked
 * for are common: the app reloads itself onto a new build after a deploy
 * (lib/lazyFresh.ts), and Android may kill the page while the file picker or
 * the camera is in front of it, then reload it on the way back. Landing on
 * Chat in the middle of adding a book looked like the upload had thrown them
 * out.
 *
 * Two stores:
 *  - sessionStorage: this tab only, survives a reload. The normal case.
 *  - localStorage, stamped: survives the Android app's page being killed and
 *    recreated (sessionStorage goes with it). Trusted for RECENT_MS only, so
 *    opening the app tomorrow still starts on Chat, the home tab.
 */

export type RememberedTab = "library" | "viewer" | "chat" | "wikis" | "settings" | "admin";

const SESSION_KEY = "cc.activeTab";
const LOCAL_KEY = "cc.activeTab.recent";
const RECENT_MS = 30 * 60_000;

/** An open notebook needs state a reload loses; the list is where it lives. */
function storable(tab: string): RememberedTab | null {
  if (tab === "wiki") return "wikis";
  return (["library", "viewer", "chat", "wikis", "settings", "admin"] as const).find((t) => t === tab) ?? null;
}

export function rememberTab(tab: string): void {
  const t = storable(tab);
  if (!t) return;
  try { sessionStorage.setItem(SESSION_KEY, t); } catch { /* storage blocked */ }
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify({ tab: t, at: Date.now() })); } catch { /* storage blocked */ }
}

/** The tab to open on, or null for the default (Chat). */
export function recallTab(now = Date.now()): RememberedTab | null {
  try {
    const s = sessionStorage.getItem(SESSION_KEY);
    if (s) return storable(s);
  } catch { /* storage blocked */ }
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return null;
    const { tab, at } = JSON.parse(raw) as { tab?: string; at?: number };
    if (!tab || !at || now - at > RECENT_MS || at > now) return null;
    return storable(tab);
  } catch {
    return null;
  }
}
