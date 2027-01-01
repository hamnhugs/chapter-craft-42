import { supabase } from "@/integrations/supabase/client";
import type { Done } from "./change";

// What the librarian remembers about one reader: whether it may work, what the
// reader did by hand (which it never touches), and how to undo the last tidy.
// Kept on the device and, where the table exists (migration
// 20270102120000_library_librarian), on the account. Copies are merged, never
// swapped: what was done by hand on any device counts on all of them, the
// switch follows whoever touched it last, and the last tidy whoever did it.

export interface Note { at: string; text: string; books?: string[] }
export interface Memory {
  on: boolean;
  /** When it first arranged the library. */
  started: string | null;
  /** Shelves the reader made or named. */
  own: string[];
  /** Books the reader moved. */
  hands: string[];
  /** Shelves about a person, a project, a time. */
  personal: string[];
  undo: Done | null;
  last: { at: string; books: number; shelves: number; before: number } | null;
  log: Note[];
  /** Tidies begun without being asked; after a few it waits to be asked. */
  tries: number;
  at: number;
  /** When `on` last changed, and when started/undo/last did. */
  onAt: number;
  jobAt: number;
}
const EMPTY: Memory = { on: true, started: null, own: [], hands: [], personal: [], undo: null, last: null, log: [], tries: 0, at: 0, onAt: 0, jobAt: 0 };
const keyFor = (uid: string) => `cc_librarian:${uid}`;
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function read(v: unknown): Memory {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Memory>;
  return {
    ...EMPTY, ...o,
    on: o.on !== false, own: strings(o.own), hands: strings(o.hands), personal: strings(o.personal),
    undo: o.undo && Array.isArray(o.undo.add) && Array.isArray(o.undo.rows) ? o.undo : null,
    log: Array.isArray(o.log) ? o.log.slice(0, 30) : [],
    tries: Number(o.tries) || 0, at: Number(o.at) || 0, onAt: Number(o.onAt) || 0, jobAt: Number(o.jobAt) || 0,
  };
}
const union = (a: string[], b: string[]) => [...new Set([...a, ...b])];
export function merge(a: Memory, b: Memory): Memory {
  const job = b.jobAt > a.jobAt ? b : a;
  return {
    on: (b.onAt > a.onAt ? b : a).on, onAt: Math.max(a.onAt, b.onAt),
    started: job.started, undo: job.undo, last: job.last, jobAt: job.jobAt,
    own: union(a.own, b.own), hands: union(a.hands, b.hands), personal: union(a.personal, b.personal),
    log: (b.at > a.at ? b : a).log, tries: Math.max(a.tries, b.tries), at: Math.max(a.at, b.at),
  };
}
/** Enough to tell two copies apart. */
const mark = (m: Memory) => [m.at, m.onAt, m.jobAt, m.tries, m.own.length, m.hands.length, m.personal.length].join();

class LibrarianMemory {
  private uid: string | null = null;
  private data: Memory = EMPTY;
  private listeners = new Set<() => void>();
  private account = true;
  private timer = 0;
  /** The account's copy has been read, or there is no table for it. */
  private settled = false;
  private ready: Promise<void> = Promise.resolve();

  constructor() {
    // Another tab of this browser changed it.
    if (typeof window !== "undefined") window.addEventListener("storage", (e) => { if (this.uid && e.key === keyFor(this.uid)) { this.data = merge(this.data, this.load()); this.emit(); } });
  }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.data;

  init(uid: string | null) {
    if (uid === this.uid) return;
    window.clearTimeout(this.timer);
    this.uid = uid;
    this.account = true;
    this.settled = false;
    this.data = uid ? this.load() : EMPTY;
    this.emit();
    this.ready = uid ? this.sync() : Promise.resolve();
  }
  /** Is everything the reader did by hand, on every device, known here?
   *  Nothing may be moved before it is. */
  async known(uid: string): Promise<boolean> {
    await this.ready;
    if (!this.settled) await this.sync();
    return this.settled && uid === this.uid;
  }
  private emit() { this.listeners.forEach((f) => f()); }
  private load(): Memory { try { return read(JSON.parse(localStorage.getItem(keyFor(this.uid!)) || "null")); } catch { return EMPTY; } }
  private keep() { try { localStorage.setItem(keyFor(this.uid!), JSON.stringify(this.data)); } catch { /* full or private: this visit only */ } }

  /** `uid`: only while this reader is still the one signed in. */
  change(patch: Partial<Memory> | ((m: Memory) => Partial<Memory>), uid = this.uid) {
    if (!this.uid || uid !== this.uid) return;
    const was = merge(this.data, this.load()); // another tab may have written since
    const p = typeof patch === "function" ? patch(was) : patch;
    const at = Date.now();
    this.data = { ...was, ...p, at, onAt: "on" in p ? at : was.onAt, jobAt: "undo" in p || "last" in p || "started" in p ? at : was.jobAt };
    this.keep();
    this.emit();
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.sync(), 800);
  }
  note(text: string, books?: string[], uid = this.uid) { this.change((m) => ({ log: [{ at: new Date().toISOString(), text, books }, ...m.log].slice(0, 30) }), uid); }
  /** The reader moved a book, or made or named a shelf. */
  byHand(o: { book?: string; shelf?: string }) {
    if ((o.book && !this.data.hands.includes(o.book)) || (o.shelf && !this.data.own.includes(o.shelf))) {
      this.change((m) => ({ hands: union(m.hands, o.book ? [o.book] : []), own: union(m.own, o.shelf ? [o.shelf] : []) }));
    }
  }

  /** Bring this copy and the account's together. */
  async sync(): Promise<void> {
    const uid = this.uid;
    if (!uid || !this.account) return;
    const table = () => supabase.from("library_librarian" as never) as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    try {
      const { data, error } = await table().select("state").eq("user_id", uid).maybeSingle();
      if (uid !== this.uid) return;
      if (error) {
        // No such table, or not ours to read: this device's copy is all there is.
        if (["42P01", "42501", "PGRST205"].includes(error.code)) { this.account = false; this.settled = true; }
        return;
      }
      const theirs = data ? read(data.state) : EMPTY;
      const both = merge(this.data, theirs);
      if (mark(both) !== mark(this.data)) { this.data = both; this.keep(); this.emit(); }
      this.settled = true;
      if (mark(both) !== mark(theirs)) await table().upsert({ user_id: uid, state: both, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
    } catch { /* offline: sent with the next change */ }
  }
}
export const memory = new LibrarianMemory();
