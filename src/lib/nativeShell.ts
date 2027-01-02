// The BookWorm Android app (android/) loads this site in a WebView and
// exposes a message port named `BookwormNative` to it — only on the site's own
// origins (androidx.webkit addWebMessageListener). Everything here is inert in
// a normal browser: `isNativeShell` is false and nothing is installed.
//
// Why the app exists at all: on an Android phone, Chrome (and a TWA, which is
// Chrome) aborts Web Speech recognition the moment the page is hidden and
// Android feeds a backgrounded browser's mic silence. Hands-free could never
// survive the screen turning off. The app owns the microphone itself, in a
// foreground service, and runs speech recognition and the wake phrase on the
// phone — see docs/native-hands-free/README.md.
//
// IMPORT THIS FIRST (main.tsx): it installs SpeechRecognition and
// speechSynthesis stand-ins backed by the app, and hooks that capture
// `window.SpeechRecognition` at module load must see them.
//
// Protocol: JSON strings both ways, `{ type, ...fields }`. Page → app:
// hello, wake-enable, assistant-settings, update-check, handsfree-start, handsfree-stop, handsfree-state, speaking,
// listen, listen-stop, tts-speak, tts-stop, signin-google. App → page: info,
// wake, front, speaking-stop, handsfree-stop, listen-start, speech-start, final, listen-end,
// listen-error, tts-start, tts-boundary, tts-end, tts-error, session, notice.

import { installNativeSpeech } from "@/lib/nativeSpeech";

export type NativeMsg = { type: string; [key: string]: unknown };

interface NativePort {
  postMessage(data: string): void;
  onmessage: ((event: { data: unknown }) => void) | null;
}

const port: NativePort | undefined =
  typeof window !== "undefined" ? ((window as unknown as { BookwormNative?: NativePort }).BookwormNative) : undefined;

/** True inside the BookWorm Android app. */
export const isNativeShell = !!port && typeof port.postMessage === "function";

const listeners = new Map<string, Set<(msg: NativeMsg) => void>>();

export function sendNative(msg: NativeMsg): void {
  if (!isNativeShell) return;
  try { port!.postMessage(JSON.stringify(msg)); } catch { /* app gone — nothing to do */ }
}

/** Subscribe to one message type from the app. Returns the unsubscribe. */
export function onNative(type: string, cb: (msg: NativeMsg) => void): () => void {
  let set = listeners.get(type);
  if (!set) { set = new Set(); listeners.set(type, set); }
  set.add(cb);
  return () => { set!.delete(cb); };
}

function dispatch(msg: NativeMsg): void {
  const set = listeners.get(msg.type);
  if (!set) return;
  for (const cb of Array.from(set)) {
    try { cb(msg); } catch (e) { console.warn("[native]", msg.type, e); }
  }
}

// ── Wake phrase ("activate hands free mode") ────────────────────────────────
// Opt-in: it keeps the mic open while it listens. By default that is always —
// screen off, another app in front, the app closed — or, if the person prefers,
// only while the app is on screen. The phrase is spotted on the phone
// (sherpa-onnx keyword spotter) — no audio leaves it.

export const WAKE_PHRASE_KEY = "hands_free_wake_phrase";
export const WAKE_PHRASE_EVENT = "cc-wake-phrase";

export function wakePhraseEnabled(): boolean {
  try { return localStorage.getItem(WAKE_PHRASE_KEY) === "true"; } catch { return false; }
}

const WAKE_BACKGROUND_KEY = "hands_free_wake_background";

/** Listen with the screen off or the app closed too? Yes, unless turned off. */
export function wakeBackgroundEnabled(): boolean {
  try { return localStorage.getItem(WAKE_BACKGROUND_KEY) !== "false"; } catch { return true; }
}

/** `ask` marks a tap in Settings, where Android may show its battery dialog. */
function sendWake(ask: boolean): void {
  sendNative({ type: "wake-enable", enabled: wakePhraseEnabled(), background: wakeBackgroundEnabled(), ask });
}

export function setWakePhraseEnabled(on: boolean): void {
  try { localStorage.setItem(WAKE_PHRASE_KEY, String(on)); } catch { /* private mode */ }
  sendWake(on);
}

export function setWakeBackgroundEnabled(on: boolean): void {
  try { localStorage.setItem(WAKE_BACKGROUND_KEY, String(on)); } catch { /* private mode */ }
  sendWake(on);
}

// What the installed app can do: older ones only listen while on screen. `store`
// is the Play Store version, which Google updates (docs/play-store/README.md).
let shellInfo: { background: boolean; assistant: boolean; updates: boolean; store: boolean; version: string; barge: boolean } = { background: false, assistant: false, updates: false, store: false, version: "", barge: false };
/** This app hears someone talking over the reply and says "barge" (4.9+). */
export const nativeBarge = (): boolean => shellInfo.barge;
export const nativeInfo = () => shellInfo;

/** Android's own screen for choosing the assistant app. */
export const openAssistantSettings = () => sendNative({ type: "assistant-settings" });

/** The app looks for a newer version of itself and answers with a notice. */
export const checkForAppUpdate = () => sendNative({ type: "update-check" });
/** Always the newest app, whatever its version. */
export const APP_DOWNLOAD_URL = "https://github.com/hamnhugs/chapter-craft-42/releases/latest/download/app-release.apk";

// The phrase can be heard on any tab, but hands-free lives in Chat, which may
// not be mounted yet. The request waits here until Chat takes it.
let pendingWake = false;
/** A program's home-screen icon was tapped. The app says so right after
 *  "hello", long before React is there to listen, so it waits here. */
export const PROGRAM_ICON_EVENT = "bookworm-program-icon";
let pendingProgram: string | null = null;
export function takePendingProgram(): string | null {
  const was = pendingProgram;
  pendingProgram = null;
  return was;
}

/** Chat calls this on mount and on WAKE_PHRASE_EVENT: true once per wake. */
export function takePendingWake(): boolean {
  const was = pendingWake;
  pendingWake = false;
  return was;
}

// ── Hands-free session ──────────────────────────────────────────────────────

export const nativeHandsFree = {
  /** Keeps the app's microphone service alive with the screen off. */
  start: () => sendNative({ type: "handsfree-start" }),
  stop: () => sendNative({ type: "handsfree-stop" }),
  /** Mirrors the FSM state into the app's notification. */
  state: (state: string) => sendNative({ type: "handsfree-state", state }),
};

// ── In front, or not ────────────────────────────────────────────────────────
// While it talks or listens behind another app, the app keeps the page counted
// as visible, or Chromium freezes it after a quiet minute (PageView.kt). The
// page still has to know it is not being looked at: reading time, animations,
// "press pause" meant for the app in front. So document.hidden says so, as it
// would have by itself.

let away = false;

function installFront(): void {
  const real = Object.getOwnPropertyDescriptor(Document.prototype, "hidden")?.get;
  const hidden = () => away || !!real?.call(document);
  Object.defineProperty(document, "hidden", { configurable: true, get: hidden });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden() ? "hidden" : "visible") });
  onNative("front", (msg) => {
    const was = hidden();
    away = msg.on === false;
    if (was !== hidden()) document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
  });
}

// ── Reading aloud ───────────────────────────────────────────────────────────

/** Between two sentences, or a book's two pages, it is still reading. */
const SPEAKING_TAIL_MS = 3_000;
let saidSpeaking = false;
let speakingTail: ReturnType<typeof setTimeout> | undefined;

/** Tells the app a voice is reading, so it goes on when the app is left. */
export function nativeSpeaking(on: boolean): void {
  if (!isNativeShell) return;
  clearTimeout(speakingTail);
  if (on === saidSpeaking) return;
  const tell = () => { saidSpeaking = on; sendNative({ type: "speaking", on }); };
  if (on) tell(); else speakingTail = setTimeout(tell, SPEAKING_TAIL_MS);
}

// ── Google sign-in ──────────────────────────────────────────────────────────
// Google refuses to sign in inside a WebView. The app opens
// public/native-signin.html in a Chrome Custom Tab, which signs in there and
// hands a NEW session back to this app only (an intent addressed to its
// package). A fresh session matters: Supabase refresh tokens are single-use,
// so sharing Chrome's own session would sign one of the two out.

export function nativeSignInWithGoogle(): void {
  sendNative({ type: "signin-google" });
}

// ── Downloads ───────────────────────────────────────────────────────────────
// A WebView ignores <a download href="blob:…"> (TTS MP3s, exports). Catch
// those saves — real clicks and the detached a.click() helpers use — read the
// blob here, and let the app write it to Downloads.

async function saveViaApp(href: string, name: string): Promise<void> {
  const blob = await (await fetch(href)).blob();
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  sendNative({ type: "save-file", name: name || "download", mime: blob.type, data });
}

function installDownloadBridge(): void {
  const isSave = (a: HTMLAnchorElement) => a.hasAttribute("download") && /^(blob|data):/.test(a.href);
  const save = (a: HTMLAnchorElement) => {
    saveViaApp(a.href, a.getAttribute("download") || "").catch((e) => console.warn("[native] save failed", e));
  };
  const click = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
    if (isSave(this)) { save(this); return; }
    return click.call(this);
  };
  document.addEventListener("click", (e) => {
    const a = (e.target as Element | null)?.closest?.("a");
    if (a instanceof HTMLAnchorElement && isSave(a)) { e.preventDefault(); save(a); }
  }, true);
}

// ── Boot ────────────────────────────────────────────────────────────────────

if (isNativeShell) {
  port!.onmessage = (event) => {
    let msg: NativeMsg | null = null;
    try { msg = JSON.parse(String(event.data)); } catch { /* not ours */ }
    if (msg && typeof msg.type === "string") dispatch(msg);
  };

  installFront();
  installNativeSpeech({ send: sendNative, on: onNative });

  onNative("info", (msg) => {
    shellInfo = { background: msg.wakeBackground === true, assistant: msg.assistant === true, updates: msg.updates === true, store: msg.store === true, version: String(msg.version ?? "").split("-")[0], barge: msg.barge === true };
    // The app remembers the setting: it may have been killed before our copy
    // was saved, or been told Stop while no page was there. Older apps, and a
    // new install, don't know it yet, so they are told ours.
    try {
      if (typeof msg.wakeOn === "boolean") localStorage.setItem(WAKE_PHRASE_KEY, String(msg.wakeOn));
      if (typeof msg.wakeBackgroundOn === "boolean") localStorage.setItem(WAKE_BACKGROUND_KEY, String(msg.wakeBackgroundOn));
    } catch { /* private mode */ }
    sendWake(false);
  });

  onNative("wake", () => {
    pendingWake = true;
    window.dispatchEvent(new Event(WAKE_PHRASE_EVENT));
  });

  onNative("program-run", (msg) => {
    pendingProgram = String(msg.program ?? "");
    window.dispatchEvent(new Event(PROGRAM_ICON_EVENT));
  });

  onNative("session", (msg) => {
    const access_token = String(msg.access_token || "");
    const refresh_token = String(msg.refresh_token || "");
    if (!access_token || !refresh_token) return;
    import("@/integrations/supabase/client").then(({ supabase }) =>
      supabase.auth.setSession({ access_token, refresh_token }),
    ).then((res) => {
      if (res?.error) throw res.error;
      if (/#\/auth/.test(window.location.hash)) window.location.hash = "#/";
    }).catch((err) => {
      console.warn("[native] sign-in hand-off failed:", err);
      import("sonner").then(({ toast }) => toast.error("Google sign-in didn't come through — try again."));
    });
  });

  // "Stop" on the app's notification while only the wake phrase was on.
  onNative("wake-disabled", () => {
    try { localStorage.setItem(WAKE_PHRASE_KEY, "false"); } catch { /* no-op */ }
  });

  installDownloadBridge();

  onNative("notice", (msg) => {
    const text = String(msg.text || "");
    if (!text) return;
    import("sonner").then(({ toast }) => (msg.error ? toast.error(text) : toast(text)));
  });

  // The app answers with "info"; until then it doesn't know this page exists.
  sendNative({ type: "hello" });
}
