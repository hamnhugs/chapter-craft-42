import { useSyncExternalStore } from "react";

/**
 * The link to Covered, Manny's wall of needs, subscriptions and spending.
 *
 * Covered shows a link code in its Settings → Sharing:
 * `https://<site>/settings#join=cv_<40 letters and digits>`. The site is where
 * to call and the `cv_…` part is the key to that wall. Pasted in Settings →
 * Account → Covered, it gives Chat one tool, `covered` (lib/coveredTool.ts).
 *
 * The link is kept in this browser only (localStorage): the key reads and
 * changes money records, so it goes nowhere but to Covered itself. A second
 * device needs the code pasted there too.
 */

const LINK_KEY = "cc.covered.link";

export interface CoveredLink {
  /** Covered's address, no trailing slash. */
  url: string;
  key: string;
}

/**
 * Where Covered is served from. The production Content-Security-Policy
 * (vite.config.ts, CONNECT_ORIGINS) lets the browser call only the addresses
 * it lists, so a link to anywhere else could never work: it is refused here,
 * when the code is pasted, with a reason, not later as "could not reach".
 * A Covered on this computer (localhost) is always allowed, for development.
 *
 * Covered's published address goes here AND in CONNECT_ORIGINS
 * (coveredTool.test.ts fails when they drift).
 */
export const COVERED_ORIGINS: readonly string[] = ["https://code-harbor-workspace.lovable.app"];

export type CoveredCode =
  | { ok: true; link: CoveredLink }
  /** `why` is a sentence for the person who pasted it. */
  | { ok: false; why: string };

/** Read a pasted link code. A bare key is not enough: it does not say where Covered is. */
export function parseCoveredCode(code: string): CoveredCode {
  const text = code.trim();
  const key = /cv_[A-Za-z0-9]{40}(?![A-Za-z0-9])/.exec(text)?.[0];
  if (!key) return { ok: false, why: "That is not a Covered link code. Copy it from Covered's Settings → Sharing." };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { ok: false, why: "That is only the key. Paste the whole link code from Covered's Settings → Sharing, starting with https://." };
  }
  if (url.hash !== `#join=${key}` || !/^https?:$/.test(url.protocol)) {
    return { ok: false, why: "That is not a Covered link code. Copy it from Covered's Settings → Sharing." };
  }
  // Lovable's preview address (preview--<name>.lovable.app) sits behind a
  // Lovable sign-in, so nothing outside can call it. A code copied there is
  // read as the published site, which serves the same wall.
  if (/^preview--.+\.lovable\.app$/.test(url.hostname)) url.hostname = url.hostname.replace(/^preview--/, "");
  const link = checkedLink(url.origin, key);
  if (!link) return { ok: false, why: `Bookworm Studio is not set up to reach Covered at ${url.host} yet. That address has to be added to the app first.` };
  return { ok: true, link };
}

function checkedLink(u: unknown, k: unknown): CoveredLink | null {
  if (typeof u !== "string" || typeof k !== "string") return null;
  try {
    const url = new URL(u);
    if (url.hostname !== "localhost" && !COVERED_ORIGINS.includes(url.origin)) return null;
    if (!/^cv_[A-Za-z0-9]{40}$/.test(k)) return null;
    return { url: url.origin, key: k };
  } catch {
    return null;
  }
}

const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function getCoveredLink(): CoveredLink | null {
  try {
    const v = localStorage.getItem(LINK_KEY);
    const raw = v ? (JSON.parse(v) as { url?: unknown; key?: unknown }) : null;
    return raw ? checkedLink(raw.url, raw.key) : null;
  } catch {
    return null;
  }
}

/** Link (or, with null, remove the link) on this device. */
export function setCoveredLink(link: CoveredLink | null): void {
  try {
    if (link) localStorage.setItem(LINK_KEY, JSON.stringify(link));
    else localStorage.removeItem(LINK_KEY);
  } catch {
    /* private window */
  }
  emit();
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  // Another tab of this app linking or removing the link.
  const onStorage = (e: StorageEvent) => {
    if (e.key === LINK_KEY || e.key === null) l();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(l);
    window.removeEventListener("storage", onStorage);
  };
}

// A string, not the link object: useSyncExternalStore needs the same value back while nothing changed.
const snapshot = () => getCoveredLink()?.url ?? "";

/** Covered's address when a wall is linked, otherwise "". */
export function useCoveredSite(): string {
  return useSyncExternalStore(subscribe, snapshot, () => "");
}

/** Is a wall linked? The chat offers its `covered` tool only when one is. */
export function useCoveredLinked(): boolean {
  return useCoveredSite() !== "";
}

export type CoveredAnswer =
  | { ok: true; status: number; data: unknown }
  | { ok: false; status: number; error: string };

/**
 * One call to Covered's API (`docs/api.md` there). Money, dates and names are
 * all worked out over there; a refusal comes back in Covered's own words.
 * Never throws. `link` is given only to try a code before it is stored.
 */
export async function callCovered(method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown, link: CoveredLink | null = getCoveredLink()): Promise<CoveredAnswer> {
  if (!link) return { ok: false, status: 0, error: "Covered is not linked." };
  let res: Response;
  try {
    res = await fetch(`${link.url}/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${link.key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    return { ok: false, status: 0, error: "Could not reach Covered." };
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON: handled below */
  }
  if (!res.ok) {
    const said = data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string" ? (data as { error: string }).error : "";
    return { ok: false, status: res.status, error: said || `Covered answered ${res.status}.` };
  }
  return { ok: true, status: res.status, data };
}

/** Does this link work? Reads the wall. Resolves to a sentence for the person, or null when it worked. */
export async function checkCovered(link: CoveredLink | null = getCoveredLink()): Promise<string | null> {
  if (!link) return "Covered is not linked.";
  const a = await callCovered("GET", "/wall", undefined, link);
  if (a.ok === true) return null;
  if (a.status === 401) return "Covered did not accept that code. Copy it again from Covered's Settings → Sharing.";
  return a.error;
}
