import { supabase } from "@/integrations/supabase/client";
import type { Done } from "./change";

// What the librarian remembers about one reader: whether it may work, what the
// reader did by hand (which it never touches), and how to undo the last tidy.
// Kept on the device and, where the table exists (migration
// 20270102120000_library_librarian), on the account. The newest copy wins.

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
  at: number;
}
const EMPTY: Memory = { on: true, started: null, own: [], hands: [], personal: [], undo: null, last: null, log: [], at: 0 };
const keyFor = (uid: string) => `cc_librarian:${uid}`;
const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

function read(v: unknown): Memory {
  const o = (v && typeof v === "object" ? v : {}) as Partial<Memory>;
  return {
    ...EMPTY, ...o,
    on: o.on !== false, own: strings(o.own), hands: strings(o.hands), personal: strings(o.personal),
    undo: o.undo && Array.isArray(o.undo.add) && Array.isArray(o.undo.rows) ? o.undo : null,
    log: Array.isArray(o.log) ? o.log.slice(0, 30) : [],
    at: Number(o.at) || 0,
  };
}

class LibrarianMemory {
  private uid: string | null = null;
  private data: Memory = EMPTY;
  private listeners = new Set<() => void>();
  private account = true;
  private timer = 0;
  /** Settles once the account's copy has been looked at. */
  ready: Promise<void> = Promise.resolve();

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  get = () => this.data;

  init(uid: string | null) {
    if (uid === this.uid) return;
    window.clearTimeout(this.timer);
    this.uid = uid;
    this.account = true;
    this.data = uid ? this.load() : EMPTY;
    this.emit();
    this.ready = uid ? this.pull() : Promise.resolve();
  }
  private emit() { this.listeners.forEach((f) => f()); }
  private load(): Memory { try { return read(JSON.parse(localStorage.getItem(keyFor(this.uid!)) || "null")); } catch { return EMPTY; } }
  private keep() { try { localStorage.setItem(keyFor(this.uid!), JSON.stringify(this.data)); } catch { /* full or private: this visit only */ } }

  change(patch: Partial<Memory> | ((m: Memory) => Partial<Memory>)) {
    if (!this.uid) return;
    // Another tab may have written since.
    const stored = this.load();
    if (stored.at > this.data.at) this.data = stored;
    this.data = { ...this.data, ...(typeof patch === "function" ? patch(this.data) : patch), at: Date.now() };
    this.keep();
    this.emit();
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => void this.push(), 800);
  }
  note(text: string, books?: string[]) { this.change((m) => ({ log: [{ at: new Date().toISOString(), text, books }, ...m.log].slice(0, 30) })); }
  /** The reader moved a book, or made or named a shelf. */
  byHand(o: { book?: string; shelf?: string }) {
    const { hands, own } = this.data;
    if (o.book && !hands.includes(o.book)) this.change({ hands: [...hands, o.book] });
    if (o.shelf && !own.includes(o.shelf)) this.change({ own: [...own, o.shelf] });
  }

  async pull(): Promise<void> {
    const uid = this.uid;
    if (!uid || !this.account) return;
    try {
      const { data, error } = await (supabase.from("library_librarian" as never) as any).select("state").eq("user_id", uid).maybeSingle(); // eslint-disable-line @typescript-eslint/no-explicit-any
      if (uid !== this.uid) return;
      if (error) { if (["42P01", "PGRST205"].includes(error.code)) this.account = false; return; }
      const theirs = data ? read(data.state) : null;
      if (theirs && theirs.at > this.data.at) { this.data = theirs; this.keep(); this.emit(); }
      else if (this.data.at > (theirs?.at ?? 0)) void this.push();
    } catch { /* offline: the device's copy stands */ }
  }
  private async push() {
    const uid = this.uid;
    if (!uid || !this.account) return;
    try { await (supabase.from("library_librarian" as never) as any).upsert({ user_id: uid, state: this.data, updated_at: new Date().toISOString() }, { onConflict: "user_id" }); } catch { /* sent with the next change */ } // eslint-disable-line @typescript-eslint/no-explicit-any
  }
}
export const memory = new LibrarianMemory();
