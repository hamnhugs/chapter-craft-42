// OpenRouter OAuth PKCE — the no-copy-paste path for non-technical users.
// Everything runs client-side; pasting a key by hand stays as the fallback.

function base64url(bytes: Uint8Array): string {
  let s = "";
  bytes.forEach((b) => { s += String.fromCharCode(b); });
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(text: string): Promise<Uint8Array> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return new Uint8Array(digest);
}

// ── Connecting without leaving the page ───────────────────────────────────
//
// OpenRouter refuses to be framed (frame-ancestors 'self'), so its sign-in can
// never sit inside a panel of ours. The next best thing is a small window over
// the app: Chat stays exactly where it was, the window closes itself, and the
// key arrives here. public/openrouter-callback.html is the page it lands on —
// a static file, not the app, so nothing boots twice and supabase-js never
// sees the ?code=.
//
// The code travels over a BroadcastChannel (same origin only) and is useless
// without the verifier, which never leaves this tab. Where the two pages can't
// hear each other — the Android app hands the window to Chrome, some previews
// partition storage — the callback page shows the code to copy instead, and
// redeemConnectCode takes it typed in.

const ATTEMPT_KEY = "or_connect_attempt";
const CONNECT_CHANNEL = "bookworm-openrouter";
/** OpenRouter's codes last ten minutes. */
const ATTEMPT_MS = 10 * 60_000;

interface Attempt { verifier: string; state: string; t: number }

export interface PreparedConnect { url: string; state: string }

/** Built ahead of the tap: a window may only be opened synchronously inside
 *  one, and hashing the verifier is not synchronous. */
export async function prepareConnect(limitUsd?: number): Promise<PreparedConnect> {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(48)));
  const state = base64url(crypto.getRandomValues(new Uint8Array(16)));
  const challenge = base64url(await sha256(verifier));
  const params = new URLSearchParams({
    callback_url: `${window.location.origin}/openrouter-callback.html`,
    code_challenge: challenge,
    code_challenge_method: "S256",
    key_label: "Bookworm Studio",
    state,
  });
  if (limitUsd) params.set("limit", String(limitUsd));
  sessionStorage.setItem(ATTEMPT_KEY, JSON.stringify({ verifier, state, t: Date.now() } satisfies Attempt));
  return { url: `https://openrouter.ai/auth?${params.toString()}`, state };
}

/** Call straight from the click. False when the browser blocked the window. */
export function openConnectWindow(url: string): boolean {
  const w = 480, h = Math.min(760, window.screen?.availHeight || 760);
  const left = Math.round((window.screenX || 0) + Math.max(0, (window.outerWidth - w) / 2));
  const top = Math.round((window.screenY || 0) + Math.max(0, (window.outerHeight - h) / 2));
  return !!window.open(url, "bookworm-openrouter", `popup,width=${w},height=${h},left=${left},top=${top}`);
}

/** Trade the one-time code for a key. Accepts the code alone, or the whole
 *  callback address if that is what was copied. */
export async function redeemConnectCode(input: string): Promise<string> {
  let attempt: Attempt | null = null;
  try { attempt = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) || "null"); } catch { /* handled below */ }
  if (!attempt || Date.now() - attempt.t > ATTEMPT_MS) throw new Error("That sign-in ran out of time. Open the OpenRouter window again.");
  const raw = input.trim();
  const code = /[?&]code=([^&#\s]+)/.exec(raw)?.[1] ?? raw;
  if (!code) throw new Error("Paste the code OpenRouter gave you.");
  const res = await fetch("https://openrouter.ai/api/v1/auth/keys", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: decodeURIComponent(code), code_verifier: attempt.verifier, code_challenge_method: "S256" }),
  });
  if (!res.ok) throw new Error("OpenRouter didn't accept that code. Open the window again for a fresh one.");
  const key = (await res.json())?.key;
  if (typeof key !== "string" || !key) throw new Error("OpenRouter sent no key back. Try connecting again.");
  sessionStorage.removeItem(ATTEMPT_KEY);
  return key;
}

/** Wait for the callback page. `onCode` gets the one-time code of OUR attempt;
 *  a message from any other is ignored. Returns the unsubscribe. */
export function listenForConnect(onCode: (code: string) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  const ch = new BroadcastChannel(CONNECT_CHANNEL);
  ch.onmessage = (e: MessageEvent) => {
    const m = e.data;
    if (m?.type !== "code" || typeof m.code !== "string") return;
    let mine: string | null = null;
    try { mine = JSON.parse(sessionStorage.getItem(ATTEMPT_KEY) || "null")?.state ?? null; } catch { /* not ours */ }
    if (!mine || m.state !== mine) return;
    ch.postMessage({ type: "ack", state: m.state });
    onCode(m.code);
  };
  return () => ch.close();
}

/** Validate a key with a real (free) API call. */
export async function testOpenRouterKey(key: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch("https://openrouter.ai/api/v1/key", {
      headers: { Authorization: `Bearer ${key}` },
    });
    if (res.ok) return { ok: true };
    if (res.status === 401) return { ok: false, error: "OpenRouter rejected this key — double-check you copied the whole thing." };
    return { ok: false, error: `OpenRouter returned an error (${res.status}). Try again in a moment.` };
  } catch {
    return { ok: false, error: "Couldn't reach OpenRouter — check your connection." };
  }
}

export function looksLikeOpenRouterKey(key: string): boolean {
  return key.trim().startsWith("sk-or-");
}
