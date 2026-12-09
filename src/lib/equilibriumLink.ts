import { useSyncExternalStore } from "react";

/**
 * The link to Equilibrium, Manny's calendar.
 *
 * Equilibrium works out a "health" number, 10 to 100, from how much of the
 * schedule is actually getting done, and its worm wears it: sparkling when it
 * is high, in a slouched cap with stubble when it is low. This reads the same
 * number so the worm here looks exactly as it does there.
 *
 * It is one HTTP GET with a key the person pasted in. Nothing is sent to
 * Equilibrium but that key, and nothing of this app's is shared with it.
 *
 * The link follows the account: it is kept in this browser (localStorage, so
 * it works at once and signed out) and copied to the signed-in person's own
 * account record (Supabase user metadata, `equilibrium_link`), so linking on
 * the desktop links the phone too. Unlinking leaves a dated "off" record, so
 * it also travels. With no link the worm is simply its plain self.
 */

const LINK_KEY = "cc.equilibrium.link";
const HEALTH_KEY = "cc.equilibrium.health";
/** Health moves over days, so a few minutes stale is nothing. */
const REFRESH_MS = 5 * 60 * 1000;
/** A number older than this is not shown: better a plain worm than a wrong one. */
const STALE_MS = 3 * 24 * 60 * 60 * 1000;

export interface EquilibriumLink {
  /** Equilibrium's address, no trailing slash. */
  url: string;
  key: string;
}
/** What is kept, here and on the account: a link or an unlink, and when. */
export type LinkRecord = (EquilibriumLink & { at: number }) | { off: true; at: number };
export interface WormHealth {
  health: number;
  label: string;
  at: number;
}

/**
 * Where Equilibrium is served from. The production Content-Security-Policy
 * (vite.config.ts, CONNECT_ORIGINS) lets the browser call only the addresses
 * it lists, so a link to anywhere else could never work: it is refused here,
 * when the code is pasted, with a reason, not later as "could not reach".
 */
export const EQUILIBRIUM_ORIGINS = [
  "https://equilibrium-sigma-hazel.vercel.app",
  "https://program-launchpad-starter.lovable.app",
] as const;

/** Read a pasted link code: `eqw1.` then base64url of {"u": address, "k": key}. */
export function parseLinkCode(code: string): EquilibriumLink | null {
  const m = /^eqw1\.([A-Za-z0-9_-]+)$/.exec(code.trim());
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    const raw = JSON.parse(atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4))) as { u?: unknown; k?: unknown };
    if (typeof raw.u !== "string" || typeof raw.k !== "string") return null;
    return checkedLink(raw.u, raw.k);
  } catch {
    return null;
  }
}

function checkedLink(u: unknown, k: unknown): EquilibriumLink | null {
  if (typeof u !== "string" || typeof k !== "string") return null;
  try {
    const url = new URL(u);
    if (url.hostname !== "localhost" && !(EQUILIBRIUM_ORIGINS as readonly string[]).includes(url.origin)) return null;
    if (!/^eq_[A-Za-z0-9_-]{8,}$/.test(k)) return null;
    return { url: url.origin, key: k };
  } catch {
    return null;
  }
}

/** Read a stored record (this browser's or the account's), trusting nothing. */
export function parseRecord(raw: unknown): LinkRecord | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as { url?: unknown; key?: unknown; off?: unknown; at?: unknown };
  const at = typeof r.at === "number" && Number.isFinite(r.at) ? r.at : 0;
  if (r.off === true) return { off: true, at };
  const link = checkedLink(r.url, r.key);
  return link ? { ...link, at } : null;
}

const same = (a: LinkRecord, b: LinkRecord) =>
  "off" in a || "off" in b ? "off" in a && "off" in b : a.url === b.url && a.key === b.key;

/**
 * This browser's record against the account's: which one is kept. The newer
 * one wins; a browser linked before links followed the account (no date) is
 * copied up when the account has nothing, and gives way when it has something.
 */
export function reconcile(local: LinkRecord | null, account: LinkRecord | null): { adopt?: LinkRecord; push?: LinkRecord } {
  if (!local && !account) return {};
  if (!account) return local && !("off" in local) ? { push: local } : {};
  if (!local) return "off" in account ? {} : { adopt: account };
  if (same(local, account)) return {};
  return local.at > account.at ? { push: local } : { adopt: account };
}

function read<T>(k: string): T | null {
  try {
    const v = localStorage.getItem(k);
    return v ? (JSON.parse(v) as T) : null;
  } catch {
    return null;
  }
}

let cached: WormHealth | null = read<WormHealth>(HEALTH_KEY);
let timer: ReturnType<typeof setInterval> | null = null;
let inFlight = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function localRecord(): LinkRecord | null {
  return parseRecord(read<unknown>(LINK_KEY));
}

function writeLocal(rec: LinkRecord | null): void {
  const hadLink = !!getLink();
  try {
    if (rec) localStorage.setItem(LINK_KEY, JSON.stringify(rec));
    else localStorage.removeItem(LINK_KEY);
    if (!rec || "off" in rec) localStorage.removeItem(HEALTH_KEY);
  } catch {
    /* private window */
  }
  const link = getLink();
  if (!link) cached = null;
  emit();
  if (link && (!hadLink || !cached)) void refreshHealth();
}

export function getLink(): EquilibriumLink | null {
  const rec = localRecord();
  return rec && !("off" in rec) ? { url: rec.url, key: rec.key } : null;
}

/** Link (or, with null, unlink) on this device and on the account. */
export function setLink(link: EquilibriumLink | null): void {
  const rec: LinkRecord = link ? { ...link, at: Date.now() } : { off: true, at: Date.now() };
  if (link) cached = null;
  writeLocal(rec);
  void pushToAccount(rec);
}

// ── The account's copy ───────────────────────────────────────────────────

const META_KEY = "equilibrium_link";
let syncStarted = false;
let lastPull = 0;

async function auth() {
  return (await import("@/integrations/supabase/client")).supabase.auth;
}

async function pushToAccount(rec: LinkRecord): Promise<void> {
  try {
    const a = await auth();
    if (!(await a.getSession()).data.session) return;
    await a.updateUser({ data: { [META_KEY]: rec } });
  } catch {
    /* offline or signed out: the next pull settles it */
  }
}

/** Compare with the account and settle. Asks the server, since the user kept
 *  in this browser's session can be days old. */
async function pullFromAccount(): Promise<void> {
  if (Date.now() - lastPull < 30_000) return;
  lastPull = Date.now();
  try {
    const a = await auth();
    if (!(await a.getSession()).data.session) return;
    const { data, error } = await a.getUser();
    if (error || !data.user) return;
    const { adopt, push } = reconcile(localRecord(), parseRecord(data.user.user_metadata?.[META_KEY]));
    if (adopt) writeLocal(adopt);
    if (push) await pushToAccount(push);
  } catch {
    /* offline: this device keeps what it has */
  }
}

function startAccountSync(): void {
  if (syncStarted) return;
  syncStarted = true;
  void auth()
    .then((a) => {
      a.onAuthStateChange((event) => {
        // Never call Supabase from inside its own callback: it deadlocks.
        if (event === "SIGNED_OUT") {
          // The link belongs to the account, not to whoever uses this browser next.
          lastPull = 0;
          setTimeout(() => writeLocal(null), 0);
        } else if (event === "INITIAL_SESSION" || event === "SIGNED_IN") {
          setTimeout(() => void pullFromAccount(), 0);
        }
      });
    })
    .catch(() => {
      /* no account here (tests, a lab page): the link stays per device */
    });
}

/** Ask Equilibrium now. Resolves to an error sentence, or null when it worked. */
export async function refreshHealth(): Promise<string | null> {
  const link = getLink();
  if (!link) return "Not linked.";
  if (inFlight) return null;
  inFlight = true;
  try {
    const res = await fetch(`${link.url}/api/v1/health`, { headers: { authorization: `Bearer ${link.key}` } });
    if (res.status === 401) return "Equilibrium did not accept the code. Make a new one there.";
    if (!res.ok) return `Equilibrium answered ${res.status}.`;
    const body = (await res.json()) as { health?: unknown; label?: unknown };
    if (typeof body.health !== "number") return "Equilibrium sent no health number.";
    cached = { health: body.health, label: typeof body.label === "string" ? body.label : "", at: Date.now() };
    try {
      localStorage.setItem(HEALTH_KEY, JSON.stringify(cached));
    } catch {
      /* private window */
    }
    emit();
    return null;
  } catch {
    return "Could not reach Equilibrium.";
  } finally {
    inFlight = false;
  }
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  if (!timer && typeof window !== "undefined") {
    void refreshHealth();
    startAccountSync();
    timer = setInterval(() => void refreshHealth(), REFRESH_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) return;
      // Coming back to the app: a link made on another device since arrives now.
      void pullFromAccount();
      if (!cached || Date.now() - cached.at > 60_000) void refreshHealth();
    });
  }
  return () => listeners.delete(l);
}

const snapshot = () => cached;

/** What Equilibrium last said, or null when unlinked or too old to trust. */
export function useEquilibriumHealth(): WormHealth | null {
  const v = useSyncExternalStore(subscribe, snapshot, () => null);
  return v && Date.now() - v.at < STALE_MS ? v : null;
}

/** The number to hand the worm: undefined leaves it plain. */
export function useWormHealth(): number | undefined {
  return useEquilibriumHealth()?.health;
}

/** `#eq=<code>` on arrival: Equilibrium's "Open Bookworm Studio with it" button. */
export function takeLinkFromHash(hash: string): boolean {
  const m = /^#eq=(eqw1\.[A-Za-z0-9_-]+)$/.exec(hash);
  if (!m) return false;
  const link = parseLinkCode(m[1]);
  if (link) setLink(link);
  return !!link;
}

const linkedSnapshot = () => !!getLink();

/** Is a calendar linked? The chat offers its calendar tool only when one is. */
export function useEquilibriumLinked(): boolean {
  return useSyncExternalStore(subscribe, linkedSnapshot, () => false);
}

/** Fired on `window` after any call that changed the calendar, so whatever is
 *  drawing it (the live view in Chat) asks again. */
export const EQUILIBRIUM_CHANGED_EVENT = "equilibrium-changed";

export type EquilibriumAnswer =
  | { ok: true; status: number; data: unknown }
  | { ok: false; status: number; error: string };

/**
 * One call to Equilibrium's API with the linked key: how the chat reads and
 * changes the calendar. The same rules run there as on Equilibrium's own
 * screens, so a task marked missed here rolls to recovery exactly as it would
 * there. Never throws; a failure comes back as a sentence.
 */
export async function callEquilibrium(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown): Promise<EquilibriumAnswer> {
  const link = getLink();
  if (!link) return { ok: false, status: 0, error: "No calendar is linked." };
  let res: Response;
  try {
    res = await fetch(`${link.url}/api/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${link.key}`, ...(body === undefined ? {} : { "content-type": "application/json" }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  } catch {
    return { ok: false, status: 0, error: "Could not reach Equilibrium." };
  }
  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    /* not JSON: handled below */
  }
  if (res.status === 401) return { ok: false, status: 401, error: "Equilibrium did not accept the link code. A new one has to be made there and pasted in Settings." };
  if (!res.ok) {
    const said = data && typeof data === "object" && typeof (data as { error?: unknown }).error === "string" ? (data as { error: string }).error : "";
    return { ok: false, status: res.status, error: said || `Equilibrium answered ${res.status}.` };
  }
  if (method !== "GET") {
    void refreshHealth();
    try {
      window.dispatchEvent(new CustomEvent(EQUILIBRIUM_CHANGED_EVENT));
    } catch {
      /* non-browser */
    }
  }
  return { ok: true, status: res.status, data };
}
