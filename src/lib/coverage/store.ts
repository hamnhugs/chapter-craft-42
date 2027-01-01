// The record each book keeps of its own pages.
//
// Device first, like the reading log: localStorage as it happens, then one row
// per book per device in `book_coverage` when that table exists (migration
// 20270101120000). A device writes only its own row, so two can never undo each
// other; the record shown is all of them together (marks.merge).
import { supabase } from "@/integrations/supabase/client";
import { clear, coverageOf, dwell, mark, merge, noMarks, obey, readMarks, type Coverage, type Layer, type Marks } from "@/lib/coverage/marks";
import type { Range } from "@/lib/coverage/ranges";
import { readingLog, type BookActivity } from "@/lib/readingLog";
import { savedPageOf } from "@/hooks/useReaderPrefs";
import type { BookDocument } from "@/types/library";

interface Mine { m: Marks; rev: number; sent?: number }
interface Data { v: 1; books: Record<string, Mine> }

const keyFor = (uid: string | null) => `cc_coverage_${uid ?? "anon"}`;
const PUSH_EVERY_MS = 60_000;
const PULL_EVERY_MS = 5 * 60_000;
const ROWS = 500;
/** Time it takes to read a page at an ordinary pace, for the estimate below. */
const PAGE_MS = 60_000;

/** Books read before pages were recorded: as many pages as the time spent can
 *  account for, ending at the page they were left on. Never more. */
export function estimateBefore(a: Pick<BookActivity, "readMs" | "listenMs">, page: number): Range[] {
  const n = Math.min(page, Math.floor((a.readMs + a.listenMs) / PAGE_MS));
  return page > 1 && n > 0 ? [[page - n + 1, page]] : [];
}

class CoverageStore {
  private uid: string | null = null;
  private data: Data = { v: 1, books: {} };
  private started = false;
  private remote = new Map<string, Marks[]>();
  private merged = new Map<string, Marks>();
  private subs = new Set<() => void>();
  private version = 0;
  private known: ReadonlySet<string> = new Set();
  private pushedAt = 0;
  private pulledAt = 0;
  private busy: Promise<void> | null = null;
  storage: "unknown" | "account" | "device" = "unknown";

  subscribe = (cb: () => void) => { this.subs.add(cb); return () => { this.subs.delete(cb); }; };
  getVersion = () => this.version;
  private emit() { this.version++; this.merged.clear(); for (const cb of [...this.subs]) cb(); }

  init(uid: string | null) {
    if (this.started && uid === this.uid) return;
    this.started = true;
    this.uid = uid;
    this.data = this.load() ?? { v: 1, books: {} };
    this.remote.clear();
    this.pushedAt = this.pulledAt = 0;
    this.storage = "unknown";
    this.emit();
  }

  setBooks(ids: readonly string[]) { this.known = new Set(ids); }

  private load(): Data | null {
    try {
      const d = JSON.parse(localStorage.getItem(keyFor(this.uid)) || "null");
      if (d?.v !== 1 || !d.books || typeof d.books !== "object") return null;
      const books: Record<string, Mine> = {};
      for (const [id, b] of Object.entries(d.books as Record<string, Mine>)) books[id] = { m: readMarks(b?.m), rev: Number(b?.rev) || 1, sent: b?.sent };
      return { v: 1, books };
    } catch { return null; }
  }

  /** Read-modify-write: another tab may have written since. */
  private change(id: string, fn: (m: Marks) => Marks) {
    this.data = this.load() ?? this.data;
    const had = this.data.books[id];
    const before = had?.m ?? { ...noMarks(), before: this.estimate(id) };
    const next = fn(before);
    if (next === before) return;
    this.data.books[id] = { m: next, rev: (had?.rev ?? 0) + 1, sent: had?.sent };
    try { localStorage.setItem(keyFor(this.uid), JSON.stringify(this.data)); } catch { /* full or blocked: this visit only */ }
    this.emit();
  }

  private estimate(id: string): Range[] {
    if (this.remote.get(id)?.length) return [];
    const a = readingLog.get(id);
    return estimateBefore(a, savedPageOf(id) || a.lastPage);
  }

  /** Everything known about a book, from every device. */
  marks(id: string): Marks {
    const have = this.merged.get(id);
    if (have) return have;
    const mine = this.data.books[id]?.m, theirs = this.remote.get(id) ?? [];
    const m = mine || theirs.length ? merge([...(mine ? [mine] : []), ...theirs]) : { ...noMarks(), before: this.estimate(id) };
    this.merged.set(id, m);
    return m;
  }

  of(book: Pick<BookDocument, "id" | "pageCount" | "chapters">): Coverage {
    return coverageOf(book.pageCount, book.chapters, this.marks(book.id));
  }

  /** Time a page was on screen with someone there. */
  seen(id: string, page: number, ms: number, words: number | null, now = Date.now()) { this.change(id, (m) => dwell(m, page, ms, words, now)); }
  add(id: string, layer: Layer, pages: Range[], now = Date.now()) { if (pages.length) this.change(id, (m) => mark(m, layer, pages, now)); }
  /** "I haven't read that." */
  forget(id: string, pages: Range[], now = Date.now()) {
    const clears = (this.remote.get(id) ?? []).flatMap((r) => r.clears);
    this.change(id, (m) => clear(obey(m, clears), pages, now));
  }

  onStorage = (e: StorageEvent) => {
    if (e.key !== keyFor(this.uid)) return;
    this.data = this.load() ?? this.data;
    this.emit();
  };

  /** Never throws: this device's copy is the record, and the next sync
   *  resends whatever is missing. */
  async sync(force = false): Promise<void> {
    if (!this.uid || !this.known.size || this.storage === "device") return;
    if (this.busy) return this.busy;
    const now = Date.now(), uid = this.uid;
    const pull = now - this.pulledAt > PULL_EVERY_MS, push = force || now - this.pushedAt > PUSH_EVERY_MS;
    if (!pull && !push) return;
    this.busy = (async () => {
      try {
        if (pull) await this.pull(uid);
        if (uid === this.uid && this.storage === "account") await this.push(uid);
      } catch { /* offline */ } finally { this.busy = null; }
    })();
    return this.busy;
  }

  private async pull(uid: string) {
    const rows: { book_id: string; device_id: string; marks: unknown }[] = [];
    for (let from = 0; ; from += ROWS) {
      const { data, error } = await (supabase.from("book_coverage" as any) as any)
        .select("book_id, device_id, marks").order("book_id").order("device_id").range(from, from + ROWS - 1);
      if (uid !== this.uid) return;
      if (error) {
        if (error.code === "42P01" || error.code === "PGRST205" || /schema cache|does not exist/i.test(error.message || "")) this.storage = "device";
        return;
      }
      rows.push(...(data ?? []));
      if ((data ?? []).length < ROWS) break;
    }
    this.storage = "account";
    this.pulledAt = Date.now();
    this.remote.clear();
    const me = readingLog.device();
    for (const r of rows) if (r.device_id !== me) this.remote.set(r.book_id, [...(this.remote.get(r.book_id) ?? []), readMarks(r.marks)]);
    this.emit();
  }

  private async push(uid: string) {
    const due = Object.entries(this.data.books).filter(([id, b]) => b.sent !== b.rev && this.known.has(id));
    for (let i = 0; i < due.length; i += 50) {
      const batch = due.slice(i, i + 50);
      const { error } = await (supabase.from("book_coverage" as any) as any).upsert(
        batch.map(([id, b]) => ({ user_id: uid, book_id: id, device_id: readingLog.device(), marks: b.m, updated_at: new Date().toISOString() })),
        { onConflict: "user_id,book_id,device_id" },
      );
      if (error || uid !== this.uid) return;
      this.data = this.load() ?? this.data;
      for (const [id, b] of batch) if (this.data.books[id]) this.data.books[id].sent = b.rev;
      try { localStorage.setItem(keyFor(this.uid), JSON.stringify(this.data)); } catch { /* sent again next time */ }
    }
    this.pushedAt = Date.now();
  }
}

export const coverage = new CoverageStore();
