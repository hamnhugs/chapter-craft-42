// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
const render = (el: ReactElement) => {
  const container = document.createElement("div");
  root = createRoot(container);
  act(() => root!.render(el));
  return { container };
};
const cleanup = () => { act(() => root?.unmount()); root = null; };

const calls: any[] = [];
let tables: (sel: string, log: any[]) => any[] = () => [];
vi.mock("@/integrations/supabase/client", () => {
  const from = () => {
    let sel = ""; const log: any[] = [];
    const q: any = new Proxy({}, {
      get: (_t, k: string) => {
        if (k === "then") return (res: any) => { 
          calls.push({ sel, log });
          const rows = sel.includes("active_wiki") ? [{ active_wiki_id: "w1", active_wiki_ids: ["w1"] }] : tables(sel, log);
          return res({ data: log.some(([m]) => m === "maybeSingle") ? rows[0] ?? null : rows, error: null }); };
        return (...a: any[]) => { if (k === "select") sel = a[0]; else log.push([k, ...a]); return q; };
      },
    });
    return q;
  };
  return { supabase: { from, rpc: async () => ({ data: null, error: { code: "PGRST202" } }), auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) } } };
});

import {
  calendarDays, clockNote, correctedNotesFrom, dayRange, exactDate, forgetRetiredRows, friendlyDate, localDay, resolveNoteDates, sortByEntered,
} from "@/lib/noteDates";
import { NoteDate } from "@/components/NoteDate";
import { executeChatTool } from "@/lib/chatTools";

const zone = process.env.TZ;
beforeEach(() => { process.env.TZ = "America/New_York"; forgetRetiredRows(); calls.length = 0; });
afterEach(() => { process.env.TZ = zone; vi.useRealTimers(); cleanup(); });
const say = (v: any, now: Date, long = false) => friendlyDate(v, { now, long, locale: "en-US" }).replace(/\u202f/g, " ");

describe("friendlyDate", () => {
  const now = new Date(2026, 11, 28, 17, 0);
  it("words each age", () => {
    expect(say(new Date(2026, 11, 28, 15, 42), now)).toBe("Today 3:42 PM");
    expect(say(new Date(2026, 11, 27, 9, 5), now)).toBe("Yesterday");
    expect(say(new Date(2026, 11, 27, 9, 5), now, true)).toBe("Yesterday 9:05 AM");
    expect(say(new Date(2026, 11, 21, 9, 5), now)).toBe("Dec 21");
    expect(say(new Date(2025, 11, 21, 9, 5), now)).toBe("Dec 21, 2025");
  });
  it("goes by the date, not by elapsed hours, around midnight and New Year", () => {
    expect(say(new Date(2026, 11, 27, 23, 59), new Date(2026, 11, 28, 0, 1))).toBe("Yesterday");
    expect(say(new Date(2026, 11, 28, 0, 0), new Date(2026, 11, 28, 23, 59))).toBe("Today 12:00 AM");
    expect(say(new Date(2026, 11, 31, 23, 0), new Date(2027, 0, 1, 1, 0))).toBe("Yesterday");
    expect(say(new Date(2026, 11, 30, 23, 0), new Date(2027, 0, 1, 1, 0))).toBe("Dec 30, 2026");
  });
  it("counts days across a clock change", () => {
    // New York: forward Mar 8 2026 (23 h), back Nov 1 2026 (25 h).
    expect(calendarDays(new Date(2026, 2, 7, 23, 30), new Date(2026, 2, 9, 0, 15))).toBe(2);
    expect(calendarDays(new Date(2026, 9, 31, 0, 15), new Date(2026, 10, 1, 23, 45))).toBe(1);
    expect(dayRange("2026-11-01", "2026-11-01")).toEqual({ start: "2026-11-01T04:00:00.000Z", end: "2026-11-02T05:00:00.000Z" });
  });
  it("says nothing rather than something false", () => {
    for (const v of [null, undefined, "", "nonsense", 0]) { expect(say(v, now)).toBe(""); expect(exactDate(v as any)).toBe(""); }
  });
});

describe("resolveNoteDates", () => {
  const old = { id: "v1", superseded_by: "v2", created_at: "2026-10-01T10:00:00Z", valid_to: "2026-12-01T10:00:00Z" };
  it("a corrected note keeps the day it was first entered", () => {
    expect(resolveNoteDates({ id: "v2", created_at: "2026-12-01T10:00:00Z" }, [old]))
      .toEqual({ entered: "2026-10-01T10:00:00.000Z", corrected: "2026-12-01T10:00:00.000Z" });
  });
  it("follows several corrections, and survives a loop", () => {
    const rows = [old, { id: "v2", superseded_by: "v3", created_at: "2026-12-01T10:00:00Z", valid_to: "2026-12-05T10:00:00Z" }];
    expect(resolveNoteDates({ id: "v3", created_at: "2026-12-05T10:00:00Z" }, rows).entered).toBe("2026-10-01T10:00:00.000Z");
  });
  it("a note that merely won a clash was not corrected and keeps its own date", () => {
    expect(resolveNoteDates({ id: "v2", created_at: "2026-11-01T10:00:00Z" }, [old]))
      .toEqual({ entered: "2026-11-01T10:00:00.000Z", corrected: null });
  });
  it("finds notes entered in a range but corrected later", () => {
    expect(correctedNotesFrom({ start: "2026-10-01T00:00:00Z", end: "2026-10-02T00:00:00Z" }, [old])).toEqual(["v2"]);
  });
  it("sorts both ways, undated last", () => {
    const d = new Map([["a", { entered: "2026-01-01T00:00:00Z", corrected: null }], ["b", { entered: "2026-02-01T00:00:00Z", corrected: null }]]);
    const n = [{ id: "x" }, { id: "a" }, { id: "b" }];
    expect(sortByEntered(n, d, "newest").map((e) => e.id)).toEqual(["b", "a", "x"]);
    expect(sortByEntered(n, d, "oldest").map((e) => e.id)).toEqual(["a", "b", "x"]);
  });
});

describe("NoteDate", () => {
  it("stops saying Today once the day has turned", () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 28, 23, 50) });
    const { container } = render(<NoteDate at={new Date(2026, 11, 28, 15, 42).toISOString()} />);
    expect(container.textContent).toContain("Today");
    act(() => { vi.advanceTimersByTime(11 * 60_000); });
    expect(container.textContent).not.toContain("Today");
    expect(container.textContent).toContain("Yesterday");
  });
  it("gives the exact moment on hover, to screen readers and on tap", () => {
    const at = new Date(2025, 5, 3, 9, 5).toISOString();
    const { container } = render(<NoteDate at={at} tap />);
    const t = container.querySelector("time")!;
    expect(t.getAttribute("datetime")).toBe(at);
    expect(t.title).toBe(exactDate(at));
    expect(t.querySelector(".sr-only")!.textContent).toBe(`Added ${exactDate(at)}`);
    act(() => container.querySelector("button")!.click());
    expect(t.querySelector("[aria-hidden]")!.textContent).toBe(exactDate(at));
  });
  it("draws nothing without a date", () => {
    expect(render(<NoteDate at={null} />).container.innerHTML).toBe("");
  });
});

describe("Chat knows when", () => {
  const run = async (args: object) =>
    ((await executeChatTool("search_wiki", JSON.stringify(args), { permissionsSnapshot: {}, userId: "u1", books: [] } as any)) as any).result;
  it("is told the user's date, time and zone", () => {
    expect(clockNote(new Date(2026, 11, 28, 17, 12))).toContain("Monday 2026-12-28 17:12 for the user");
  });
  it("opens a note with the day it was saved", async () => {
    tables = (sel) => sel.includes("superseded_by, created_at") ? []
      : [{ id: "11111111-1111-4111-8111-111111111111", title: "T", content: "C", entry_type: "fact", created_at: "2026-12-27T20:42:00Z" }];
    expect((await run({ entry_id: "11111111-1111-4111-8111-111111111111" })).entry.saved_at).toBe("Sunday 2026-12-27 15:42");
  });
  it("lists a day's notes, including one corrected since", async () => {
    tables = (sel, log) => {
      if (sel.includes("superseded_by, created_at")) return [{ id: "v1", superseded_by: "v2", created_at: "2026-12-27T15:00:00Z", valid_to: "2026-12-28T15:00:00Z" }];
      const rows = [{ id: "n1", title: "Kelp", content: "", created_at: "2026-12-27T20:42:00Z" }, { id: "v2", title: "Tides", content: "", created_at: "2026-12-28T15:00:00Z" }];
      const ids = log.find(([k, c]: any) => k === "in" && c === "id")?.[2];
      return ids ? rows.filter((r) => ids.includes(r.id)) : log.some(([k]: any) => k === "gte") ? rows.slice(0, 1) : [];
    };
    const r = await run({ saved_from: "2026-12-27", saved_to: "2026-12-27" });
    expect(r.entries.map((e: any) => [e.id, e.saved_at, e.corrected_at])).toEqual([
      ["n1", "Sunday 2026-12-27 15:42", undefined],
      ["v2", "Sunday 2026-12-27 10:00", "Monday 2026-12-28 10:00"],
    ]);
    const asked = calls.find((c) => c.log.some(([k]: any) => k === "gte"))!.log;
    expect(asked).toContainEqual(["gte", "created_at", "2026-12-27T05:00:00.000Z"]);
    expect(asked).toContainEqual(["lt", "created_at", "2026-12-28T05:00:00.000Z"]);
  });
  it("refuses a day it can't read", async () => {
    expect((await run({ saved_from: "2026-02-30" })).error).toContain("YYYY-MM-DD");
    expect(localDay(new Date(2026, 1, 3))).toBe("2026-02-03");
  });
});
