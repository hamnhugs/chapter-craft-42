// How many messages you have sent in this conversation, and how long you have
// spent in it.
//
// Chat is one conversation that goes on until it is cleared, and the screen
// only loads its newest part, so both are worked out from every message's time
// in the account. The answer is kept on the device and only newer messages are
// asked for next time.
//
// "Time" is time spent talking: gaps between messages count when they are
// short. Coming back the next morning does not add a night.

import { useEffect, useState, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";

/** Longer than this between messages means you were away. Long enough to
 *  listen to a full reply and think about it. */
export const AWAY_MS = 10 * 60_000;
const PAGE = 1000;
const MAX_PAGES = 30;

export interface Stats { sent: number; replies: number; activeMs: number; firstAt: number; lastAt: number }
const EMPTY: Stats = { sent: 0, replies: 0, activeMs: 0, firstAt: 0, lastAt: 0 };

/** One more message, in time order. */
export function addMessage(s: Stats, role: string, at: number): Stats {
  const gap = s.lastAt ? at - s.lastAt : 0;
  return {
    sent: s.sent + (role === "user" ? 1 : 0),
    replies: s.replies + (role === "assistant" ? 1 : 0),
    activeMs: s.activeMs + (gap > 0 && gap <= AWAY_MS ? gap : 0),
    firstAt: s.firstAt || at,
    lastAt: Math.max(s.lastAt, at),
  };
}

/** Time spent, counting the minutes since the last message while you are here. */
export function activeNow(s: Stats, now: number): number {
  const since = now - s.lastAt;
  return s.activeMs + (s.lastAt && since > 0 && since <= AWAY_MS ? since : 0);
}

export function spent(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "under a minute";
  const h = Math.floor(min / 60);
  return h ? `${h} h${min % 60 ? ` ${min % 60} min` : ""}` : `${min} min`;
}

const keyFor = (uid: string) => `cc-chat-stats:${uid}`;
interface Saved extends Stats { cursor: string }

let stats: Stats | null = null;
let loadedFor: string | null | undefined;
let run = 0;
/** Counted already, or arrived while the account was still being read. */
let seen = new Set<string>();
let waiting: Array<{ id: string; role: string; at: number }> | null = null;
const listeners = new Set<() => void>();
const set = (s: Stats | null) => { stats = s; listeners.forEach((l) => l()); };

async function fromAccount(uid: string): Promise<{ s: Stats; ids: string[] } | null> {
  let saved: Saved | null = null;
  try { saved = JSON.parse(localStorage.getItem(keyFor(uid)) || "null"); } catch { /* start over */ }
  const table = () => supabase.from("chat_messages");
  if (saved?.cursor) {
    // Cleared or trimmed from another device: what was counted is no longer there.
    const { count, error } = await table().select("id", { count: "exact", head: true })
      .eq("user_id", uid).in("role", ["user", "assistant"]).lte("created_at", saved.cursor);
    if (error) return null;
    if (count !== saved.sent + saved.replies) saved = null;
  }
  let s: Stats = saved ? { sent: saved.sent, replies: saved.replies, activeMs: saved.activeMs, firstAt: saved.firstAt, lastAt: saved.lastAt } : EMPTY;
  let cursor = saved?.cursor ?? "";
  const ids: string[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    let q = table().select("id, role, created_at").eq("user_id", uid).in("role", ["user", "assistant"])
      .order("created_at", { ascending: true }).limit(PAGE);
    if (cursor) q = q.gt("created_at", cursor);
    const { data, error } = await q;
    if (error) return null;
    for (const m of data ?? []) {
      s = addMessage(s, m.role, Date.parse(m.created_at));
      cursor = m.created_at;
      ids.push(m.id);
    }
    if (!data || data.length < PAGE) break;
  }
  try { localStorage.setItem(keyFor(uid), JSON.stringify({ ...s, cursor } satisfies Saved)); } catch { /* full: counted again next time */ }
  return { s, ids };
}

export const chatStats = {
  async load(uid: string | null): Promise<void> {
    if (uid === loadedFor) return;
    loadedFor = uid;
    const mine = ++run;
    seen = new Set();
    if (!uid) { waiting = null; set(EMPTY); return; }
    set(null);
    waiting = [];
    const got = await fromAccount(uid).catch(() => null);
    if (mine !== run) return;
    const late = waiting ?? [];
    waiting = null;
    // The account did not answer: no number rather than a wrong one.
    if (!got) { loadedFor = undefined; return; }
    seen = new Set(got.ids);
    set(got.s);
    for (const m of late) this.note(m.id, m.role, m.at);
  },
  note(id: string, role: string, at: number) {
    if (waiting) { waiting.push({ id, role, at }); return; }
    if (!stats || seen.has(id)) return;
    seen.add(id);
    set(addMessage(stats, role, at));
  },
  /** A message taken back before it was answered. */
  drop(id: string) {
    if (waiting) { waiting = waiting.filter((m) => m.id !== id); return; }
    if (stats && seen.has(id)) set({ ...stats, sent: Math.max(0, stats.sent - 1) });
  },
  clear() {
    run++;
    waiting = null;
    seen = new Set();
    if (loadedFor) try { localStorage.removeItem(keyFor(loadedFor)); } catch { /* ignore */ }
    set(EMPTY);
  },
  get: () => stats,
  subscribe(l: () => void) { listeners.add(l); return () => { listeners.delete(l); }; },
};

/** The counts, with the time brought up to date every few seconds. */
export function useChatStats(): { stats: Stats; activeMs: number } | null {
  const s = useSyncExternalStore(chatStats.subscribe, chatStats.get, () => null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!s?.lastAt || Date.now() - s.lastAt > AWAY_MS) return;
    const t = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 10_000);
    return () => clearInterval(t);
  }, [s]);
  return s ? { stats: s, activeMs: activeNow(s, now) } : null;
}
