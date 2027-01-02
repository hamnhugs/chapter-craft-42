// Two small copies of the conversation on this device, so it never looks gone.
//
//   The copy: what was on screen last, shown at once when the app opens. The
//   account's own answer replaces it a moment later. Before this, Chat opened
//   on its empty "Ask anything" page until the history had downloaded, and
//   stayed there for as long as the connection was bad.
//
//   The draft: the reply being written right now. A phone that shuts the app
//   in the background, or a refresh, used to take a half-finished answer with
//   it. Found again on the next open, it is saved like any other reply.
//
// Kept in this browser only, for the person signed in; gone when they clear
// Chat or sign out.

const COPY = "cc-chat-copy:";
const DRAFT = "cc-chat-draft:";
const TAB = "cc-chat-tab";
const COPY_MESSAGES = 60;
const COPY_CHARS = 300_000;
/** A draft another tab stopped touching this long ago has lost its tab. */
const ABANDONED_MS = 30_000;
/** Older than this, it belongs to a conversation long moved on from. */
const STALE_MS = 24 * 3_600_000;

interface Msg { id?: string; role: string; content: string; displayOnly?: boolean; images?: unknown; fromCopy?: boolean }
export interface KeptMessage { id: string; role: "user" | "assistant"; content: string; images?: unknown }
export interface Draft { id: string; text: string; bookId: string | null; /** The question it answers. */ after: string; at: number; tab: string }

const store = (): Storage | null => { try { return localStorage; } catch { return null; } };
const put = (k: string, v: unknown) => { try { store()?.setItem(k, JSON.stringify(v)); } catch { try { store()?.removeItem(k); } catch { /* blocked */ } } };
const get = (k: string): unknown => { try { return JSON.parse(store()?.getItem(k) ?? "null"); } catch { return null; } };
const del = (k: string) => { try { store()?.removeItem(k); } catch { /* blocked */ } };
const keys = (prefix: string): string[] => {
  const s = store(), out: string[] = [];
  try { for (let i = 0; s && i < s.length; i++) { const k = s.key(i); if (k?.startsWith(prefix)) out.push(k); } } catch { /* blocked */ }
  return out;
};

/** This tab, also after it is refreshed. */
function tabId(): string {
  try {
    const had = sessionStorage.getItem(TAB);
    if (had) return had;
    const id = Math.random().toString(36).slice(2);
    sessionStorage.setItem(TAB, id);
    return id;
  } catch { return "-"; }
}

/** The newest messages worth showing before the account answers. */
export function toKeep(messages: readonly Msg[]): KeptMessage[] {
  const out: KeptMessage[] = [];
  let room = COPY_CHARS;
  for (let i = messages.length - 1; i >= 0 && out.length < COPY_MESSAGES; i--) {
    const m = messages[i];
    if (!m.id || m.displayOnly || !m.content || m.content.startsWith("❌") || (m.role !== "user" && m.role !== "assistant")) continue;
    room -= m.content.length;
    if (room < 0) break;
    out.push({ id: m.id, role: m.role, content: m.content, ...(Array.isArray(m.images) && m.images.length ? { images: m.images } : {}) });
  }
  return out.reverse();
}

export const chatCopy = {
  save(uid: string, messages: readonly Msg[]) {
    const kept = toKeep(messages);
    if (kept.length) put(COPY + uid, kept); else del(COPY + uid);
  },
  read(uid: string): KeptMessage[] {
    const v = get(COPY + uid);
    return Array.isArray(v) ? v.filter((m) => m && typeof m.id === "string" && typeof m.content === "string" && (m.role === "user" || m.role === "assistant")) : [];
  },
  forget(uid: string) { del(COPY + uid); for (const k of keys(`${DRAFT}${uid}:`)) del(k); },
  /** Signing out: nobody's words stay behind on this device. */
  forgetAll() { for (const k of [...keys(COPY), ...keys(DRAFT)]) del(k); },
};

export const replyDraft = {
  note(uid: string, d: { id: string; text: string; bookId: string | null; after: string }) {
    if (d.text.trim()) put(`${DRAFT}${uid}:${d.id}`, { ...d, at: Date.now(), tab: tabId() });
  },
  done(uid: string, id: string) { del(`${DRAFT}${uid}:${id}`); },
  /** Replies nobody is writing any more. They stay until `done`. */
  left(uid: string, now = Date.now()): Draft[] {
    const out: Draft[] = [];
    for (const k of keys(`${DRAFT}${uid}:`)) {
      const d = get(k) as Draft | null;
      if (!d || typeof d.text !== "string" || typeof d.id !== "string") { del(k); continue; }
      if (d.tab !== tabId() && now - d.at < ABANDONED_MS) continue; // another tab is still at it
      if (now - d.at < STALE_MS) out.push(d); else del(k);
    }
    return out.sort((a, b) => a.at - b.at);
  },
};

/** Said where an answer broke off, so it doesn't pass for the whole of it. */
export const CUT_OFF = "*The answer was cut off here.*";
export const cutOff = (text: string): string => (text.includes(CUT_OFF) ? text : `${text.trimEnd()}\n\n${CUT_OFF}`);
