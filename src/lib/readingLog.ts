/**
 * The reading log: for every book, whether it has been opened, how long it has
 * been read, and when last. Nothing here knows about notebooks.
 *
 * Device first. Every number is written to localStorage as it happens, so it
 * survives a killed tab, works offline, and works before the database table
 * exists. When the table is there (migration 20261225120000), this device's
 * days are uploaded and the other devices' totals are read back.
 *
 * Why there is no sync conflict to resolve: a device only writes its own rows,
 * and writes whole-day totals, not increments. Sending one twice is harmless,
 * and a book's real total is the sum over devices.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Credit } from "@/lib/readingClock";

export interface DayRecord {
  opens: number;
  readMs: number;
  listenMs: number;
  page?: number;
  firstAt?: number;
  lastAt?: number;
  chatAt?: number;
  /** Opened before the app counted: a saved page or a highlight says so. */
  before?: boolean;
  /** Local revision, and the revision the server has. */
  rev: number;
  sent?: number;
}

export interface LogData {
  v: 1;
  device: string;
  /** When counting began on this device. */
  since: number;
  /** Highlights have been read once as evidence of earlier reading. */
  seeded?: boolean;
  books: Record<string, Record<string, DayRecord>>;
  keeps: Record<string, { until: number; sent?: boolean }>;
}

export interface BookActivity {
  opens: number;
  readMs: number;
  listenMs: number;
  /** Reading + listening in the last seven days. */
  weekMs: number;
  lastPage: number;
  firstOpenedAt: number | null;
  lastOpenedAt: number | null;
  /** Last message sent to Chat with this book loaded. */
  lastChatAt: number | null;
  openedBefore: boolean;
}

export const NO_ACTIVITY: BookActivity = Object.freeze({
  opens: 0, readMs: 0, listenMs: 0, weekMs: 0, lastPage: 0,
  firstOpenedAt: null, lastOpenedAt: null, lastChatAt: null, openedBefore: false,
});

const DAY = 86_400_000;
/** Coming back to the same book sooner than this is the same sitting. */
export const SITTING_GAP_MS = 30 * 60_000;
const PULL_EVERY_MS = 5 * 60_000;
const PUSH_EVERY_MS = 2 * 60_000;
const PAGE_ROWS = 1000;
const PAGE_KEY = "cc_reader_page_";
const keyFor = (userId: string | null) => `cc_reading_log_${userId ?? "anon"}`;

export function dayKey(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const max = (a: number | null | undefined, b: number | null | undefined): number | null => {
  if (!a) return b || null;
  return b ? Math.max(a, b) : a;
};
const min = (a: number | null | undefined, b: number | null | undefined): number | null => {
  if (!a) return b || null;
  return b ? Math.min(a, b) : a;
};

/** Add two devices' (or two days') numbers for the same book. */
export function mergeActivity(a: BookActivity, b: BookActivity): BookActivity {
  const bNewer = (b.lastOpenedAt ?? 0) > (a.lastOpenedAt ?? 0);
  return {
    opens: a.opens + b.opens,
    readMs: a.readMs + b.readMs,
    listenMs: a.listenMs + b.listenMs,
    weekMs: a.weekMs + b.weekMs,
    lastPage: bNewer ? b.lastPage || a.lastPage : a.lastPage || b.lastPage,
    firstOpenedAt: min(a.firstOpenedAt, b.firstOpenedAt),
    lastOpenedAt: max(a.lastOpenedAt, b.lastOpenedAt),
    lastChatAt: max(a.lastChatAt, b.lastChatAt),
    openedBefore: a.openedBefore || b.openedBefore,
  };
}

export function activityOfDays(days: Record<string, DayRecord>, now: number): BookActivity {
  const weekStart = dayKey(now - 6 * DAY);
  let out: BookActivity = NO_ACTIVITY;
  for (const [day, r] of Object.entries(days)) {
    out = mergeActivity(out, {
      opens: r.opens, readMs: r.readMs, listenMs: r.listenMs,
      weekMs: day >= weekStart ? r.readMs + r.listenMs : 0,
      lastPage: r.page ?? 0,
      firstOpenedAt: r.firstAt ?? null, lastOpenedAt: r.lastAt ?? null, lastChatAt: r.chatAt ?? null,
      openedBefore: !!r.before,
    });
  }
  return out;
}

function newDevice(): string {
  try { return crypto.randomUUID(); } catch { return `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`; }
}

function isMissing(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  return error.code === "42P01" || error.code === "PGRST205" || /schema cache|does not exist/i.test(error.message || "");
}

export type LogStorage = "unknown" | "account" | "device";

export class ReadingLog {
  private userId: string | null = null;
  private data: LogData | null = null;
  /** Other devices' totals, per book. */
  private remote = new Map<string, BookActivity>();
  private remoteKeeps = new Map<string, number>();
  private listeners = new Set<() => void>();
  private snapshot: ReadonlyMap<string, BookActivity> | null = null;
  private known: ReadonlySet<string> = new Set();
  private pulledAt = 0;
  private pushedAt = 0;
  private busy: Promise<void> | null = null;
  /** "device": the table isn't there yet, so the numbers stay on this device. */
  storage: LogStorage = "unknown";

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };

  private emit() {
    this.snapshot = null;
    for (const fn of this.listeners) fn();
  }

  /** Point the log at a user. Safe to call on every render path. */
  init(userId: string | null, now = Date.now()) {
    if (this.data && this.userId === userId) return;
    this.userId = userId;
    this.remote.clear();
    this.remoteKeeps.clear();
    this.pulledAt = this.pushedAt = 0;
    this.storage = "unknown";
    this.data = this.read();
    if (!this.data) {
      this.data = { v: 1, device: newDevice(), since: now, books: {}, keeps: {} };
      this.adoptSavedPages(now);
      this.write();
    }
    this.emit();
  }

  private read(): LogData | null {
    try {
      const d = JSON.parse(localStorage.getItem(keyFor(this.userId)) || "null") as LogData | null;
      return d && d.v === 1 && d.device && d.books ? { ...d, keeps: d.keeps ?? {} } : null;
    } catch { return null; }
  }

  private write() {
    try { localStorage.setItem(keyFor(this.userId), JSON.stringify(this.data)); } catch { /* full or blocked: this session only */ }
  }

  /** The reader has always remembered the last page per book. A saved page is
   *  proof the book was opened, though not when or for how long. */
  private adoptSavedPages(now: number) {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key?.startsWith(PAGE_KEY)) continue;
        const page = Number(localStorage.getItem(key));
        this.record(key.slice(PAGE_KEY.length), now, (r) => { r.before = true; if (page >= 1) r.page = page; });
      }
    } catch { /* storage blocked */ }
  }

  private record(bookId: string, now: number, change: (r: DayRecord) => void) {
    const days = (this.data!.books[bookId] ??= {});
    const r = (days[dayKey(now)] ??= { opens: 0, readMs: 0, listenMs: 0, rev: 0 });
    change(r);
    r.rev++;
  }

  /** Read-modify-write against storage, so a second tab's minutes survive. */
  private change(fn: () => void) {
    if (!this.data) this.init(this.userId);
    this.data = this.read() ?? this.data;
    fn();
    this.write();
    this.emit();
  }

  /** The book is on screen in the reader. */
  opened(bookId: string, now = Date.now()) {
    this.change(() => {
      const last = activityOfDays(this.data!.books[bookId] ?? {}, now);
      const sameSitting = last.opens > 0 && now - (last.lastOpenedAt ?? 0) < SITTING_GAP_MS;
      this.record(bookId, now, (r) => {
        if (!sameSitting) r.opens++;
        r.firstAt ??= now;
        r.lastAt = now;
      });
    });
  }

  /** Time spent, as measured by ReadingClock. */
  spent(bookId: string, credit: Credit, page: number | null, now = Date.now()) {
    if (credit.readMs + credit.listenMs <= 0) return;
    this.change(() => this.record(bookId, now, (r) => {
      r.readMs = Math.min(DAY, r.readMs + credit.readMs);
      r.listenMs = Math.min(DAY, r.listenMs + credit.listenMs);
      r.firstAt ??= now;
      r.lastAt = now;
      if (page && page >= 1) r.page = page;
    }));
  }

  /** A message went to Chat with these books loaded. */
  usedInChat(bookIds: readonly string[], now = Date.now()) {
    if (bookIds.length === 0) return;
    this.change(() => { for (const id of bookIds) this.record(id, now, (r) => { r.chatAt = now; }); });
  }

  keep(bookId: string, until: number) {
    this.change(() => { this.data!.keeps[bookId] = { until }; });
    void this.sync({ force: true });
  }

  keptUntil(bookId: string): number {
    return Math.max(this.data?.keeps[bookId]?.until ?? 0, this.remoteKeeps.get(bookId) ?? 0);
  }

  /** This device's name in the account's per-device rows. */
  device(): string {
    if (!this.data) this.init(this.userId);
    return this.data!.device;
  }

  /** When counting began here; time before this is unknown, not zero. */
  since(): number {
    return this.data?.since ?? Date.now();
  }

  getSnapshot = (): ReadonlyMap<string, BookActivity> => {
    if (!this.snapshot) {
      const now = Date.now();
      const out = new Map(this.remote);
      for (const [id, days] of Object.entries(this.data?.books ?? {})) {
        const mine = activityOfDays(days, now);
        const theirs = out.get(id);
        out.set(id, theirs ? mergeActivity(mine, theirs) : mine);
      }
      this.snapshot = out;
    }
    return this.snapshot;
  };

  get(bookId: string): BookActivity {
    return this.getSnapshot().get(bookId) ?? NO_ACTIVITY;
  }

  /** The books that exist: only these may be uploaded (a purged book's row
   *  would be refused and take its whole batch with it). */
  setBooks(ids: readonly string[]) {
    this.known = new Set(ids);
  }

  /** Another tab wrote the log. */
  onStorage = (e: StorageEvent) => {
    if (e.key !== keyFor(this.userId)) return;
    this.data = this.read() ?? this.data;
    this.emit();
  };

  /** Upload what is new here, then read the other devices. Never throws: the
   *  local copy is the record, and the next sync resends whatever is missing. */
  async sync(opts: { force?: boolean } = {}): Promise<void> {
    if (!this.userId || !this.data || this.known.size === 0 || this.storage === "device") return;
    if (this.busy) return this.busy;
    const now = Date.now();
    const push = opts.force || now - this.pushedAt > PUSH_EVERY_MS;
    const pull = now - this.pulledAt > PULL_EVERY_MS;
    if (!push && !pull) return;
    const user = this.userId;
    this.busy = (async () => {
      try {
        if (pull) await this.pull(user);
        if (user === this.userId && !this.data!.seeded) await this.seedFromHighlights(user);
        if (user === this.userId && this.storage !== "device") await this.push(user);
      } catch { /* offline: try again later */ } finally { this.busy = null; }
    })();
    return this.busy;
  }

  private async pull(user: string) {
    const rows: any[] = [];
    for (let from = 0; ; from += PAGE_ROWS) {
      const { data, error } = await (supabase.from("book_activity_totals" as any) as any)
        .select("*").order("book_id").order("device_id").range(from, from + PAGE_ROWS - 1);
      if (error) {
        if (isMissing(error) && user === this.userId) this.storage = "device";
        return;
      }
      rows.push(...(data ?? []));
      if ((data ?? []).length < PAGE_ROWS) break;
    }
    const keeps = await (supabase.from("book_keeps" as any) as any).select("book_id, keep_until").limit(PAGE_ROWS);
    if (user !== this.userId) return;
    this.storage = "account";
    this.pulledAt = Date.now();
    this.remote.clear();
    const at = (v: string | null) => (v ? Date.parse(v) : null);
    for (const r of rows) {
      if (r.device_id === this.data!.device) continue; // this device's own copy is newer
      const a: BookActivity = {
        opens: r.opens, readMs: r.read_seconds * 1000, listenMs: r.listen_seconds * 1000, weekMs: r.week_seconds * 1000,
        lastPage: r.last_page ?? 0, firstOpenedAt: at(r.first_opened_at), lastOpenedAt: at(r.last_opened_at),
        lastChatAt: at(r.last_chat_at), openedBefore: !!r.before_tracking,
      };
      const have = this.remote.get(r.book_id);
      this.remote.set(r.book_id, have ? mergeActivity(have, a) : a);
    }
    if (!keeps.error) this.remoteKeeps = new Map((keeps.data ?? []).map((k: any) => [k.book_id, Date.parse(k.keep_until)]));
    this.emit();
  }

  /** Once per device: a highlight carries a real date, so it dates reading
   *  that happened before the app counted. */
  private async seedFromHighlights(user: string) {
    const { data, error } = await (supabase.from("book_highlights" as any) as any)
      .select("book_id, created_at").order("created_at", { ascending: false }).limit(PAGE_ROWS);
    if (user !== this.userId || (error && !isMissing(error))) return;
    this.change(() => {
      const done = new Set<string>();
      for (const h of (data ?? []) as { book_id: string; created_at: string }[]) {
        if (done.has(h.book_id)) continue; // newest first
        done.add(h.book_id);
        const t = Date.parse(h.created_at);
        if (t < this.data!.since) this.record(h.book_id, t, (r) => { r.before = true; r.lastAt = Math.max(r.lastAt ?? 0, t); });
      }
      this.data!.seeded = true;
    });
  }

  private async push(user: string) {
    const rows: Record<string, unknown>[] = [];
    const sent: { id: string; day: string; rev: number }[] = [];
    const iso = (t?: number) => (t ? new Date(t).toISOString() : null);
    for (const [id, days] of Object.entries(this.data!.books)) {
      if (!this.known.has(id)) continue;
      for (const [day, r] of Object.entries(days)) {
        if (r.sent === r.rev) continue;
        sent.push({ id, day, rev: r.rev });
        rows.push({
          user_id: user, book_id: id, device_id: this.data!.device, day,
          opens: r.opens, read_seconds: Math.round(r.readMs / 1000), listen_seconds: Math.round(r.listenMs / 1000),
          last_page: r.page ?? null, first_opened_at: iso(r.firstAt), last_opened_at: iso(r.lastAt), last_chat_at: iso(r.chatAt),
          before_tracking: !!r.before, updated_at: new Date().toISOString(),
        });
      }
    }
    for (let i = 0; i < rows.length; i += 200) {
      const { error } = await (supabase.from("book_activity" as any) as any)
        .upsert(rows.slice(i, i + 200), { onConflict: "user_id,book_id,device_id,day" });
      if (user !== this.userId) return;
      if (error) { if (isMissing(error)) this.storage = "device"; return; }
      this.change(() => {
        for (const s of sent.slice(i, i + 200)) {
          const r = this.data!.books[s.id]?.[s.day];
          if (r) r.sent = s.rev;
        }
      });
    }
    this.pushedAt = Date.now();
    const keeps = Object.entries(this.data!.keeps).filter(([id, k]) => !k.sent && this.known.has(id));
    if (keeps.length === 0) return;
    const { error } = await (supabase.from("book_keeps" as any) as any).upsert(
      keeps.map(([id, k]) => ({ user_id: user, book_id: id, keep_until: new Date(k.until).toISOString() })),
      { onConflict: "user_id,book_id" },
    );
    if (!error && user === this.userId) this.change(() => { for (const [id, k] of keeps) { const now = this.data!.keeps[id]; if (now?.until === k.until) now.sent = true; } });
  }
}

export const readingLog = new ReadingLog();
