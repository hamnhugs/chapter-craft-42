// Questions that were missed, and the day each one comes back.
//
// Kept on the device first, so it works offline and before the table exists
// (migration 20261231140000), then copied to the account. One row per
// question; the newer copy wins.

import { supabase } from "@/integrations/supabase/client";

export interface RecallQuestion {
  id: string;
  book_id: string;
  chapter: string;
  page: number;
  question: string;
  answer: string;
  /** The book's own words the answer rests on. */
  quote: string | null;
  /** Local day it is due, YYYY-MM-DD. Null once it is known. */
  due_on: string | null;
  /** Right answers in a row since the last miss. */
  streak: number;
  updated_at: string;
}
type Kept = RecallQuestion & { sent?: boolean };

/** Missed: tomorrow. Then after 3 days, then 10, and it is known. */
const GAPS = [1, 3, 10];
const KEEP = 300;

const day = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function dayFrom(now: Date, days: number): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  return day(d);
}

export function schedule<T extends { streak: number }>(q: T, right: boolean, now = new Date()): T & { due_on: string | null; updated_at: string } {
  const streak = right ? q.streak + 1 : 0;
  return { ...q, streak, due_on: streak < GAPS.length ? dayFrom(now, GAPS[streak]) : null, updated_at: now.toISOString() };
}

export class RecallStore {
  private user: string | null = null;
  private rows: Kept[] = [];
  private subs = new Set<() => void>();
  private version = 0;

  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  getVersion = () => this.version;
  private key = () => `cc_recall_${this.user ?? "anon"}`;
  private changed() {
    // The known ones are the first to go when there are too many.
    if (this.rows.length > KEEP) this.rows = [...this.rows].sort((a, b) => Number(!!b.due_on) - Number(!!a.due_on) || b.updated_at.localeCompare(a.updated_at)).slice(0, KEEP);
    try { localStorage.setItem(this.key(), JSON.stringify(this.rows)); } catch { /* this visit only */ }
    this.version++;
    for (const cb of [...this.subs]) cb();
  }

  init(user: string | null) {
    if (this.user === user && this.version) return;
    this.user = user;
    try { this.rows = JSON.parse(localStorage.getItem(this.key()) || "[]") as Kept[]; } catch { this.rows = []; }
    if (!Array.isArray(this.rows)) this.rows = [];
    this.changed();
    if (user) void this.sync();
  }

  /** Due today or before, oldest first. */
  due(bookId?: string | null, now = new Date()): RecallQuestion[] {
    const today = day(now);
    return this.rows.filter((r) => r.due_on && r.due_on <= today && (!bookId || r.book_id === bookId)).sort((a, b) => a.due_on!.localeCompare(b.due_on!));
  }

  save(q: RecallQuestion) {
    this.rows = [...this.rows.filter((r) => r.id !== q.id), { ...q, sent: false }];
    this.changed();
    void this.sync();
  }

  async sync(): Promise<void> {
    const user = this.user;
    if (!user) return;
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- not in the generated types yet
      const table = () => supabase.from("recall_questions" as never) as any;
      const { data, error } = await table().select("id, book_id, chapter, page, question, answer, quote, due_on, streak, updated_at").eq("user_id", user).limit(KEEP);
      if (error || this.user !== user) return; // not there yet, or offline
      const mine = new Map(this.rows.map((r) => [r.id, r]));
      for (const r of (data ?? []) as RecallQuestion[]) {
        const here = mine.get(r.id);
        if (!here || Date.parse(r.updated_at) > Date.parse(here.updated_at)) mine.set(r.id, { ...r, sent: true });
      }
      this.rows = [...mine.values()];
      const send = this.rows.filter((r) => !r.sent);
      if (send.length) {
        const { error: failed } = await table().upsert(send.map(({ sent: _sent, ...r }) => ({ ...r, user_id: user })), { onConflict: "id" });
        if (!failed && this.user === user) {
          const gone = new Map(send.map((r) => [r.id, r.updated_at]));
          this.rows = this.rows.map((r) => (gone.get(r.id) === r.updated_at ? { ...r, sent: true } : r));
        }
      }
      this.changed();
    } catch { /* offline: next time */ }
  }
}

export const recallStore = new RecallStore();
