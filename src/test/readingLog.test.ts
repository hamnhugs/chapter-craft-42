import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  missing: false,
  totals: [] as any[],
  upserts: [] as { table: string; rows: any[] }[],
}));
vi.mock("@/integrations/supabase/client", () => {
  const from = (table: string) => {
    const answer = () => db.missing
      ? { data: null, error: { code: "PGRST205", message: "not in the schema cache" } }
      : { data: table === "book_activity_totals" ? db.totals : [], error: null };
    const q: any = { then: (ok: any, no: any) => Promise.resolve(answer()).then(ok, no) };
    for (const m of ["select", "order", "limit", "range", "eq"]) q[m] = () => q;
    q.upsert = async (rows: any[]) => { if (db.missing) return answer(); db.upserts.push({ table, rows }); return { error: null }; };
    return q;
  };
  return { supabase: { from, auth: { getUser: async () => ({ data: { user: null } }) } } };
});

import { IDLE_MS, ReadingClock } from "@/lib/readingClock";
import { ReadingLog, dayKey, readingLog } from "@/lib/readingLog";
import { bookUse, idleLabel, loadAsk, notNow, shouldAsk, worthAsking } from "@/lib/bookUse";
import { executeChatTool } from "@/lib/chatTools";

const MIN = 60_000;
const DAY = 86_400_000;
const T = new Date(2026, 11, 25, 12).getTime();

/** Step a clock every 15 s for `ms`, the way the hook does. */
function run(c: ReadingClock, from: number, ms: number) {
  let readMs = 0, listenMs = 0;
  for (let t = from + 15_000; t <= from + ms; t += 15_000) { const x = c.step(t); readMs += x.readMs; listenMs += x.listenMs; }
  return { readMs, listenMs };
}

beforeEach(() => { localStorage.clear(); db.missing = false; db.totals = []; db.upserts = []; });

describe("ReadingClock", () => {
  it("stops counting a page left open", () => {
    expect(run(new ReadingClock(T, true), T, 60 * MIN)).toEqual({ readMs: IDLE_MS, listenMs: 0 });
  });
  it("counts on while the reader keeps touching the page", () => {
    const c = new ReadingClock(T, true);
    let read = 0;
    for (let i = 0; i < 10; i++) { read += run(c, T + i * 2 * MIN, 2 * MIN).readMs; read += c.activity(T + (i + 1) * 2 * MIN).readMs; }
    expect(read).toBe(20 * MIN);
  });
  it("counts nothing while hidden, and listening even then", () => {
    const c = new ReadingClock(T, true);
    c.setVisible(T, false);
    expect(run(c, T, 5 * MIN)).toEqual({ readMs: 0, listenMs: 0 });
    c.setListening(T + 5 * MIN, true);
    expect(run(c, T + 5 * MIN, 10 * MIN)).toEqual({ readMs: 0, listenMs: 10 * MIN });
  });
  it("does not credit a machine that was asleep, or a clock set back", () => {
    const c = new ReadingClock(T, true);
    c.setListening(T, true);
    expect(c.step(T + 8 * 60 * MIN).listenMs).toBeLessThanOrEqual(90_000);
    expect(c.step(T).listenMs).toBe(0);
  });
});

describe("ReadingLog", () => {
  it("counts sittings, not glances back at the same book", () => {
    const log = new ReadingLog();
    log.init(null, T);
    log.opened("b", T);
    log.opened("b", T + 5 * MIN);
    log.opened("b", T + 3 * 60 * MIN);
    log.spent("b", { readMs: 90_000, listenMs: 30_000 }, 12, T + 3 * 60 * MIN);
    expect(log.get("b")).toMatchObject({ opens: 2, readMs: 90_000, listenMs: 30_000, lastPage: 12, firstOpenedAt: T });
  });
  it("survives a reload and keeps a second tab's minutes", () => {
    const a = new ReadingLog(); a.init(null, T);
    const b = new ReadingLog(); b.init(null, T);
    a.spent("x", { readMs: MIN, listenMs: 0 }, 1, T);
    b.spent("x", { readMs: MIN, listenMs: 0 }, 2, T);
    const c = new ReadingLog(); c.init(null, T);
    expect(c.get("x").readMs).toBe(2 * MIN);
  });
  it("takes a saved page as proof a book was opened, without inventing time", () => {
    localStorage.setItem("cc_reader_page_old", "40");
    const log = new ReadingLog(); log.init(null, T);
    expect(log.get("old")).toMatchObject({ openedBefore: true, opens: 0, readMs: 0, lastPage: 40, lastOpenedAt: null });
  });
  it("uploads whole-day totals once, only for books that exist, and adds other devices", async () => {
    const log = new ReadingLog(); log.init("u", T);
    log.opened("mine", T);
    log.spent("mine", { readMs: 5 * MIN, listenMs: 0 }, 3, T);
    log.opened("purged", T);
    log.setBooks(["mine"]);
    const other = { user_id: "u", book_id: "mine", device_id: "phone", opens: 4, read_seconds: 600, listen_seconds: 60, week_seconds: 0, last_page: 30, first_opened_at: new Date(T - 9 * DAY).toISOString(), last_opened_at: new Date(T - DAY).toISOString(), last_chat_at: null, before_tracking: false };
    const device = JSON.parse(localStorage.getItem("cc_reading_log_u")!).device;
    // This device's own rows come back too and must not be counted twice.
    db.totals = [other, { ...other, device_id: device, opens: 1, read_seconds: 300 }];
    await log.sync({ force: true });
    expect(log.storage).toBe("account");
    expect(db.upserts).toHaveLength(1);
    expect(db.upserts[0].rows).toHaveLength(1);
    expect(db.upserts[0].rows[0]).toMatchObject({ book_id: "mine", day: dayKey(T), opens: 1, read_seconds: 300, last_page: 3 });
    expect(log.get("mine")).toMatchObject({ opens: 5, readMs: 15 * MIN, listenMs: MIN, lastPage: 3 });
    await log.sync({ force: true });
    expect(db.upserts).toHaveLength(1);
  });
  it("keeps working on the device when the table is not there", async () => {
    db.missing = true;
    const log = new ReadingLog(); log.init("u", T);
    log.setBooks(["b"]);
    log.opened("b", T);
    await log.sync({ force: true });
    expect(log.storage).toBe("device");
    expect(log.get("b").opens).toBe(1);
  });
});

describe("bookUse and asking", () => {
  const a = { opens: 0, readMs: 0, listenMs: 0, weekMs: 0, lastPage: 0, firstOpenedAt: null, lastOpenedAt: null, lastChatAt: null, openedBefore: false };
  const at = (over: object, addedAt = T - 200 * DAY, since = T - DAY) => bookUse({ ...a, ...over }, { addedAt, since, now: T });
  it("tells unopened, in use and quiet apart", () => {
    expect(at({})).toMatchObject({ state: "unopened", idleDays: 200 });
    expect(at({ opens: 1, lastOpenedAt: T - 3 * DAY })).toMatchObject({ state: "active", idleDays: 3 });
    expect(idleLabel(at({ opens: 1, lastOpenedAt: T - 130 * DAY }))).toBe("4mo ago");
    expect(at({ opens: 1, lastOpenedAt: T - 130 * DAY }).state).toBe("quiet");
  });
  it("never calls a book unused on a date it does not know", () => {
    const u = at({ openedBefore: true });
    expect(u).toMatchObject({ state: "active", undated: true, idleDays: 1 });
    expect(worthAsking(u)).toBe(false);
  });
  it("Chat use keeps a book off the list", () => {
    expect(worthAsking(at({ opens: 1, lastOpenedAt: T - 200 * DAY, lastChatAt: T - DAY }))).toBe(false);
  });
  it("waits longer after each Not now", () => {
    let s = loadAsk(null);
    expect(shouldAsk(s, 2, T)).toBe(false);
    expect(shouldAsk(s, 3, T)).toBe(true);
    const waits: number[] = [];
    for (let i = 0; i < 4; i++) { s = notNow(s, T); waits.push((s.next! - T) / DAY); }
    expect(waits).toEqual([14, 30, 90, 90]);
    expect(shouldAsk({ off: true }, 50, T)).toBe(false);
  });
});

describe("library_activity in Chat, with no notebook", () => {
  it("answers which of four books were opened and for how long", async () => {
    const now = Date.now();
    readingLog.init(null, now);
    readingLog.opened("b1", now);
    readingLog.spent("b1", { readMs: 65 * MIN, listenMs: 0 }, 20, now);
    const books = [1, 2, 3, 4].map((n) => ({ id: `b${n}`, title: `Book ${n}`, fileName: "x.pdf", fileData: "", pageCount: 100, chapters: [], addedAt: now - 50 * DAY, folderIds: [] }));
    const deps = { books, activeBookId: null, setActiveBookId: () => {}, addChapter: async () => {}, updateChapter: () => {}, removeChapter: () => {}, permissionsSnapshot: {} } as any;
    const { result, event } = await executeChatTool("library_activity", JSON.stringify({ books: ["Book 1", "b2", "b3", "b4", "Nope"] }), deps) as any;
    expect(event.ok).toBe(true);
    expect(result.counts).toMatchObject({ books: 4, opened: 1, unopened: 3 });
    expect(result.books[0]).toMatchObject({ title: "Book 1", opened: true, times_opened: 1, time_reading: "1h 5m", page: 20 });
    expect(result.not_found).toHaveLength(1);
    const unused = await executeChatTool("library_activity", JSON.stringify({ show: "unused" }), deps) as any;
    expect(unused.result.books.map((b: any) => b.id)).toEqual(["b2", "b3", "b4"]);
  });
});
