// Everything Chat writes to the account goes through here, one at a time.
//
// Saving, clearing and taking back used to be separate fire-and-forget calls,
// so they could overtake each other: a message still on its way when Chat was
// cleared arrived after the delete and came back on the next refresh, and a
// save that failed (offline, asleep, expired sign-in) was only logged, so the
// message was gone on the next refresh.
//
// Now each is an operation in one queue, in the order it happened. The queue is
// on the device before the network is tried, so closing the page loses nothing.
// A clear drops the saves waiting ahead of it and runs before the ones behind
// it. That ordering is what makes "cleared" stick: no clocks are compared, so
// a device with the wrong time cannot bring messages back.
//
// Message ids are made on the device, so sending one twice is harmless.

export interface ChatRow {
  id: string;
  user_id: string;
  role: "user" | "assistant";
  content: string;
  book_id: string | null;
  images?: unknown;
  videos?: unknown;
  splats?: unknown;
  artifacts?: unknown;
  tool_events?: unknown;
}

export type ChatOp =
  | { kind: "insert"; row: ChatRow }
  | { kind: "clear" }
  | { kind: "remove"; id: string };

export interface DbError { code?: string; message?: string; status?: number }

/** The three writes, and who is signed in. Injected so this can be tested. */
export interface ChatDb {
  insert(row: ChatRow): Promise<DbError | null>;
  clear(uid: string): Promise<DbError | null>;
  remove(id: string): Promise<DbError | null>;
  /** The signed-in user's id as the client would send it right now. */
  sessionUser(): Promise<string | null>;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

export interface OutboxOptions {
  db: ChatDb;
  store?: Store | null;
  /** A save the account refused for good. */
  onDropped?: (row: ChatRow, error: DbError) => void;
  /** Written to the account. */
  onDone?: (op: ChatOp) => void;
  retryMs?: (failures: number) => number;
}

const PREFIX = "cc-chat-outbox:";
/** Refusals (not outages) before a save is given up on. */
const MAX_REFUSALS = 4;

/** SELECT and Postgres say 42703 for a column that isn't there; PostgREST
 *  refuses an INSERT naming one itself, with PGRST204. */
export const isMissingColumn = (e: DbError | null | undefined) => e?.code === "42703" || e?.code === "PGRST204";

/** Worth trying again just as it is: nothing was wrong with the row. */
export function isOutage(e: DbError): boolean {
  const s = e.status ?? 0;
  if (s === 401 || s === 408 || s === 429 || s >= 500) return true;
  return !e.code || /^(PGRST30[0-3]|PGRST00\d|57\d\d\d|53\d\d\d|08\d\d\d)$/.test(e.code);
}

/** Postgres text cannot hold a NUL, nor JSON half an emoji: either one, from a
 *  book's text or a cut stream, made the whole message unsaveable. */
export function storable<T>(v: T): T {
  if (typeof v === "string") {
    // eslint-disable-next-line no-control-regex
    return v.replace(/\u0000/g, "")
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "\uFFFD") as T;
  }
  if (Array.isArray(v)) return v.map(storable) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, storable(x)])) as T;
  return v;
}

/** Newest columns first, so an account missing one loses only that one. */
const OPTIONAL: (keyof ChatRow)[][] = [["artifacts", "tool_events"], ["splats"], ["videos"], ["images"]];

async function insertRow(db: ChatDb, row: ChatRow): Promise<DbError | null> {
  let r: ChatRow = { ...row };
  let error = await db.insert(r);
  for (const cols of OPTIONAL) {
    if (!isMissingColumn(error)) break;
    if (!cols.some((c) => c in r)) continue;
    r = { ...r };
    for (const c of cols) delete r[c];
    error = await db.insert(r);
  }
  // The book it was said about has since been deleted.
  if (error?.code === "23503" && r.book_id) error = await db.insert({ ...r, book_id: null });
  // Already there: an earlier try got through and only its answer was lost.
  return error?.code === "23505" ? null : error;
}

export class ChatOutbox {
  private mem = new Map<string, ChatOp>();
  private refusals = new Map<string, number>();
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private running: Promise<boolean> | null = null;
  private seq = 0;
  private closed = false;

  constructor(readonly uid: string, private o: OutboxOptions) {}

  private get prefix() { return `${PREFIX}${this.uid}:`; }

  /** Shared with this browser's other tabs: one key per operation, so two tabs
   *  writing at once cannot overwrite each other's. */
  private entries(): Array<[string, ChatOp]> {
    const all = new Map(this.mem);
    try {
      const s = this.o.store;
      for (let i = 0; s && i < s.length; i++) {
        const k = s.key(i);
        if (!k?.startsWith(this.prefix)) continue;
        try { all.set(k, JSON.parse(s.getItem(k)!)); } catch { /* unreadable: skipped */ }
      }
    } catch { /* storage blocked */ }
    return [...all].sort(([a], [b]) => (a < b ? -1 : 1));
  }

  private add(op: ChatOp) {
    this.seq = Math.max(this.seq + 1, Date.now() * 1000);
    const key = `${this.prefix}${String(this.seq).padStart(17, "0")}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      if (!this.o.store) throw new Error("no storage");
      this.o.store.setItem(key, JSON.stringify(op));
    } catch { this.mem.set(key, op); /* full or blocked: this session only */ }
  }

  private drop(key: string) {
    this.mem.delete(key);
    this.refusals.delete(key);
    try { this.o.store?.removeItem(key); } catch { /* ignore */ }
  }

  insert(row: ChatRow) { this.add({ kind: "insert", row: storable(row) }); void this.flush(); }

  /** True once the account is empty, false when that is still to come. */
  clear(): Promise<boolean> {
    for (const [k] of this.entries()) this.drop(k);
    this.add({ kind: "clear" });
    return this.flush();
  }

  remove(id: string) {
    for (const [k, op] of this.entries()) if (op.kind === "insert" && op.row.id === id) this.drop(k);
    // Asked for even so: that save may be on its way.
    this.add({ kind: "remove", id });
    void this.flush();
  }

  /** A clear the account has not carried out: whatever it still holds is stale. */
  clearPending(): boolean { return this.entries().some(([, op]) => op.kind === "clear"); }
  pendingRows(): ChatRow[] { return this.entries().flatMap(([, op]) => (op.kind === "insert" ? [op.row] : [])); }
  get empty() { return this.entries().length === 0; }

  /** Send everything waiting. True when nothing is left. */
  async flush(): Promise<boolean> {
    // Whoever is already running may have looked before this was added.
    while (this.running) await this.running;
    if (this.closed) return false;
    if (this.empty) return true;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const p = this.locked(() => this.drain()).catch(() => false);
    this.running = p;
    const ok = await p;
    if (this.running === p) this.running = null;
    if (ok) this.failures = 0;
    else if (!this.closed && !this.timer) {
      const wait = (this.o.retryMs ?? ((n) => Math.min(60_000, 1000 * 2 ** n)))(this.failures++);
      this.timer = setTimeout(() => { this.timer = null; void this.flush(); }, wait);
    }
    return ok;
  }

  /** One tab at a time, where the browser can arrange it. */
  private locked(run: () => Promise<boolean>): Promise<boolean> {
    const locks = typeof navigator !== "undefined" ? navigator.locks : undefined;
    return locks ? (locks.request(`${PREFIX}${this.uid}`, run) as Promise<boolean>) : run();
  }

  private async drain(): Promise<boolean> {
    for (;;) {
      if (this.closed) return false;
      const next = this.entries()[0];
      if (!next) return true;
      const [key, op] = next;
      // Without a sign-in the client quietly sends as nobody, and a delete that
      // matches no rows "succeeds". Wait for the sign-in instead.
      if ((await this.o.db.sessionUser()) !== this.uid) return false;
      const error = op.kind === "insert" ? await insertRow(this.o.db, op.row)
        : op.kind === "clear" ? await this.o.db.clear(this.uid)
        : await this.o.db.remove(op.id);
      if (error) {
        if (op.kind === "clear" || isOutage(error)) return false;
        const n = (this.refusals.get(key) ?? 0) + 1;
        this.refusals.set(key, n);
        if (n < MAX_REFUSALS) return false;
        this.drop(key);
        if (op.kind === "insert") this.o.onDropped?.(op.row, error);
        continue;
      }
      if ((await this.o.db.sessionUser()) !== this.uid) return false;
      this.drop(key);
      this.o.onDone?.(op);
    }
  }

  close() { this.closed = true; if (this.timer) clearTimeout(this.timer); }
}
