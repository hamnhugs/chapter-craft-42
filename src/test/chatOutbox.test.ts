import { afterEach, describe, expect, it, vi } from "vitest";
import { ChatOutbox, isMissingColumn, storable, type ChatDb, type ChatRow, type DbError } from "@/lib/chatOutbox";

const UID = "u1";
const row = (id: string, more: Partial<ChatRow> = {}): ChatRow => ({ id, user_id: UID, role: "user", content: id, book_id: null, ...more });

function memoryStore() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), key: (i: number) => [...m.keys()][i] ?? null, get length() { return m.size; } };
}
/** An account in memory. `next` is what the following write is refused with. */
function account() {
  const a = {
    rows: [] as ChatRow[], user: UID as string | null, refuse: null as null | ((r?: ChatRow) => DbError | null), hold: null as null | Promise<void>,
    db: {
      insert: async (r) => { await a.hold; const e = a.refuse?.(r); if (e) return e; if (a.rows.some((x) => x.id === r.id)) return { code: "23505" }; a.rows.push(r); return null; },
      clear: async () => { const e = a.refuse?.(); if (e) return e; a.rows = []; return null; },
      remove: async (id) => { a.rows = a.rows.filter((r) => r.id !== id); return null; },
      sessionUser: async () => a.user,
    } as ChatDb,
  };
  return a;
}
const box = (a: ReturnType<typeof account>, store = memoryStore(), more = {}) => new ChatOutbox(UID, { db: a.db, store, retryMs: () => 1e9, ...more });
const ids = (a: ReturnType<typeof account>) => a.rows.map((r) => r.id);

afterEach(() => vi.restoreAllMocks());

describe("clearing", () => {
  it("wins over a save that was already on its way", async () => {
    const a = account(), b = box(a);
    let go!: () => void; a.hold = new Promise<void>((r) => { go = r; });
    b.insert(row("before"));
    const cleared = b.clear(); go();
    expect(await cleared).toBe(true);
    expect(ids(a)).toEqual([]);
  });
  it("does not take what was said after it", async () => {
    const a = account(), b = box(a);
    a.refuse = () => ({ message: "offline" });
    b.insert(row("old")); expect(await b.clear()).toBe(false); b.insert(row("new"));
    expect(b.clearPending()).toBe(true);
    a.rows = [row("older")]; a.refuse = null; await b.flush();
    expect(ids(a)).toEqual(["new"]);
  });
  it("is finished after the page was closed", async () => {
    const a = account(), store = memoryStore(); a.rows = [row("x")]; a.refuse = () => ({ status: 503 });
    const first = box(a, store); await first.clear(); first.close();
    a.refuse = null; const second = box(a, store);
    expect(second.clearPending()).toBe(true);
    await second.flush(); expect(ids(a)).toEqual([]);
  });
  it("is not believed when nobody was signed in: that deletes nothing and reports no error", async () => {
    const a = account(), b = box(a); a.user = null;
    expect(await b.clear()).toBe(false); expect(b.clearPending()).toBe(true);
  });
});

describe("saving", () => {
  it("keeps order, and a message whose answer was lost is not doubled", async () => {
    const a = account(), b = box(a); a.rows = [row("1")];
    b.insert(row("1")); b.insert(row("2")); b.insert(row("3")); await b.flush();
    expect(ids(a)).toEqual(["1", "2", "3"]); expect(b.empty).toBe(true);
  });
  it("saves without a column the account is missing, on either error code", async () => {
    expect([isMissingColumn({ code: "42703" }), isMissingColumn({ code: "PGRST204" })]).toEqual([true, true]);
    const a = account(), b = box(a);
    a.refuse = (r) => (r && "tool_events" in r ? { code: "PGRST204", status: 400 } : null);
    b.insert(row("1", { tool_events: [1], images: [2] })); await b.flush();
    expect(a.rows[0]).toEqual(row("1", { images: [2] }));
  });
  it("saves without the book when the book is gone", async () => {
    const a = account(), b = box(a); a.refuse = (r) => (r?.book_id ? { code: "23503", status: 409 } : null);
    b.insert(row("1", { book_id: "b" })); await b.flush(); expect(a.rows[0].book_id).toBeNull();
  });
  it("gives up on one the account keeps refusing, says so, and goes on", async () => {
    const a = account(), dropped = vi.fn(), b = box(a, memoryStore(), { onDropped: dropped });
    a.refuse = (r) => (r?.id === "bad" ? { code: "22P02", status: 400 } : null);
    b.insert(row("bad")); b.insert(row("good"));
    for (let i = 0; i < 5; i++) await b.flush();
    expect(dropped).toHaveBeenCalledOnce(); expect(ids(a)).toEqual(["good"]);
  });
  it("cleans text the database cannot hold, and leaves emoji alone", () => {
    expect(storable({ a: ["x\u0000y", "\ud83d", "😀"] })).toEqual({ a: ["xy", "\ufffd", "😀"] });
  });
  it("takes back a message that is still on its way", async () => {
    const a = account(), b = box(a);
    let go!: () => void; a.hold = new Promise<void>((r) => { go = r; });
    b.insert(row("1")); b.remove("1"); go(); await b.flush(); expect(ids(a)).toEqual([]);
  });
  it("works with storage full or blocked, for this session", async () => {
    const a = account(), b = box(a, { ...memoryStore(), setItem: () => { throw new Error("full"); } } as any);
    b.insert(row("1")); await b.flush(); expect(ids(a)).toEqual(["1"]);
  });
});
