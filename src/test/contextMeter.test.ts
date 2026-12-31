import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ rows: [] as Array<{ id: string; role: string; created_at: string }>, asked: 0 }));
vi.mock("@/integrations/supabase/client", () => {
  const query = () => {
    let rows = [...db.rows], head = false, max = Infinity;
    const q: any = {
      select: (_: string, o?: any) => { head = !!o?.head; return q; },
      eq: () => q, in: () => q, order: () => q,
      lte: (_: string, v: string) => { rows = rows.filter((r) => r.created_at <= v); return q; },
      gt: (_: string, v: string) => { rows = rows.filter((r) => r.created_at > v); return q; },
      limit: (n: number) => { max = n; return q; },
      then: (ok: any) => { rows = rows.slice(0, max); if (!head) db.asked += rows.length; return Promise.resolve({ data: head ? null : rows, count: rows.length, error: null }).then(ok); },
    };
    return q;
  };
  return { supabase: { from: query } };
});
import { activeNow, addMessage, chatStats, spent } from "@/lib/chatStats";
import { charsOf, contextMeter, meterParts, meterView } from "@/lib/contextMeter";

const T = Date.parse("2026-12-25T10:00:00Z"), MIN = 60_000;
const row = (id: string, role: string, min: number) => ({ id, role, created_at: new Date(T + min * MIN).toISOString() });
const sizes = { total: 4000, books: 2000, rules: 1000, pinned: 0, notes: 0, summary: 0, chat: 1000, lookups: 0, wholeMessages: 3, summarised: 0 };

beforeEach(async () => { localStorage.clear(); await chatStats.load(null); db.rows = []; db.asked = 0; });

describe("messages and time", () => {
  it("counts short gaps, not the night in between", () => {
    let s = { sent: 0, replies: 0, activeMs: 0, firstAt: 0, lastAt: 0 };
    for (const [role, min] of [["user", 0], ["assistant", 1], ["user", 5], ["user", 600], ["assistant", 602]] as const) s = addMessage(s, role, T + min * MIN);
    expect(s).toMatchObject({ sent: 3, replies: 2, activeMs: 7 * MIN });
    expect(activeNow(s, T + 605 * MIN)).toBe(10 * MIN);
    expect(activeNow(s, T + 900 * MIN)).toBe(7 * MIN);
    expect([spent(20_000), spent(42 * MIN), spent(60 * MIN), spent(252 * MIN)]).toEqual(["under a minute", "42 min", "1 h", "4 h 12 min"]);
  });

  it("reads the whole conversation once, then only what is new, and counts no message twice", async () => {
    db.rows = Array.from({ length: 2300 }, (_, i) => row(`m${i}`, i % 2 ? "assistant" : "user", i));
    await chatStats.load("u1");
    expect(chatStats.get()).toMatchObject({ sent: 1150, replies: 1150, activeMs: 2299 * MIN });
    chatStats.note("m2299", "assistant", T); // the echo of a row already read
    chatStats.note("new", "user", T + 2300 * MIN);
    expect(chatStats.get()!.sent).toBe(1151);
    chatStats.drop("new");
    expect(chatStats.get()!.sent).toBe(1150);
    await chatStats.load(null);
    db.asked = 0;
    db.rows.push(row("later", "user", 2301));
    await chatStats.load("u1");
    expect(db.asked).toBe(1);
    expect(chatStats.get()!.sent).toBe(1151);
  });

  it("starts over when the chat was cleared on another device", async () => {
    db.rows = [row("a", "user", 0), row("b", "assistant", 1)];
    await chatStats.load("u2"); await chatStats.load(null);
    db.rows = [row("c", "user", 90)];
    await chatStats.load("u2");
    expect(chatStats.get()).toMatchObject({ sent: 1, replies: 0, activeMs: 0 });
  });
});

describe("room left", () => {
  it("estimates, then uses the provider's count, and remembers it per person", () => {
    contextMeter.sending("u1", "m", sizes);
    expect(contextMeter.get()).toMatchObject({ tokens: 1000, exact: false });
    contextMeter.measured(1200);
    expect(contextMeter.get()).toMatchObject({ tokens: 1200, exact: true });
    expect(meterParts(contextMeter.get()!)[0]).toEqual({ label: "Books", tokens: 600 });
    contextMeter.setUser("u2"); expect(contextMeter.get()).toBeNull();
    contextMeter.setUser("u1"); expect(contextMeter.get()!.tokens).toBe(1200);
    contextMeter.clear("u1"); expect(contextMeter.get()).toBeNull();
  });

  it("drains, changes level, and says nothing it does not know", () => {
    const r = (tokens: number) => ({ model: "m", tokens, exact: true, sizes, at: 0 });
    expect(meterView(r(1000), 10_000)).toMatchObject({ left: 0.9, level: "roomy" });
    expect(meterView(r(6500), 10_000).level).toBe("filling");
    expect(meterView(r(20_000), 10_000)).toMatchObject({ left: 0, level: "nearly-full" });
    expect(meterView(r(1000), 0).left).toBeNull();
    expect(meterView(null, 10_000).left).toBeNull();
  });

  it("a picture does not count as its file size", () => {
    expect(charsOf([{ content: [{ type: "text", text: "hi" }, { type: "image_url", image_url: { url: "x".repeat(1e6) } }] }])).toBe(6002);
  });
});
