import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { executeCalendarTool, daysOf } from "@/lib/calendarTool";
import { EQUILIBRIUM_ORIGINS, setLink } from "@/lib/equilibriumLink";
import { bodyPxFor, restFromDrag, sidePxFor, stepRest, surfaceSide, widgetSurface } from "@/lib/widgetSurface";
import { agenda, bookOf, dayCounts, nextUp, peekLine, sayMinutes, sayTime, toDay, weekCard } from "@/plugins/calendar/calendarData";
import { calendarSummary } from "@/plugins/calendar/CalendarCard";
import { WIDGET_PLUGIN_IDS, WIDGET_PLUGINS, getWidgetPlugin } from "@/plugins/registry";
import { CHAT_TOOL_DEFINITIONS } from "@/lib/chatTools";

// Plugin widgets in Chat (docs/chat-widgets.md): cards in the transcript are
// records, one live view shows the truth, and the bar that slides it has stops.
// These pin what would hurt if it drifted: where the bar lands, what a card
// keeps, what goes over the wire for a book, and that the chat tool's list of
// widgets is the registry's.

const LINK = { url: EQUILIBRIUM_ORIGINS[0] as string, key: "eq_testkey12345" };
type Call = { method: string; path: string; body: any };
let calls: Call[] = [];
let answers: Record<string, unknown> = {};

beforeEach(() => {
  calls = [];
  answers = {};
  localStorage.clear();
  widgetSurface.reset();
  vi.stubGlobal("fetch", async (url: string, init: any = {}) => {
    const path = String(url).replace(`${LINK.url}/api/v1`, "");
    const method = init.method || "GET";
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined });
    const json = answers[`${method} ${path.split("?")[0]}`] ?? { health: 70, label: "Steady" };
    return new Response(JSON.stringify(json), { status: 200, headers: { "content-type": "application/json" } });
  });
  setLink(LINK);
});
afterEach(() => {
  vi.unstubAllGlobals();
  setLink(null);
});

const DUNE = { app: "bookworm", kind: "book", id: "book-1", label: "Dune" };
const task = (id: string, title: string, extra: Record<string, unknown> = {}) => ({ id, title, status: "pending", running: false, estimated_minutes: 30, block_id: "b1", date: "2026-12-03", priority: "medium", ...extra });
const block = (id: string, title: string, start: number, end: number, tasks: unknown[] = [], extra: Record<string, unknown> = {}) => ({ id, title, kind: "work", start, end, skipped: false, moved: false, tasks, ...extra });
const DAY = {
  date: "2026-12-03", weekday: "Thursday",
  blocks: [block("b2", "Bedtime reading", 21 * 60 + 30, 22 * 60, [task("t2", "Read Dune", { link: DUNE })]), block("b1", "Deep work", 14 * 60, 15 * 60 + 30, [task("t1", "Write chapter", { status: "done" })])],
  loose_tasks: [task("t3", "Call the bank", { block_id: null })],
};

describe("the bar's stops", () => {
  it("steps one stop at a time and stays inside the three", () => {
    expect(stepRest("peek", 1)).toBe("half");
    expect(stepRest("half", 1)).toBe("full");
    expect(stepRest("full", 1)).toBe("full");
    expect(stepRest("peek", -1)).toBe("peek");
  });

  it("a dragged bar always lands on a stop, by where it was let go", () => {
    expect(restFromDrag(20, 500, "half")).toBe("peek");
    expect(restFromDrag(250, 500, "peek")).toBe("half");
    expect(restFromDrag(460, 500, "half")).toBe("full");
    // Dragged all the way down from full: it is put away to one line, not half.
    expect(restFromDrag(0, 500, "full", -3)).toBe("peek");
  });

  it("a short flick carries it to the next stop", () => {
    expect(restFromDrag(260, 500, "half", 1.2)).toBe("full");
    expect(restFromDrag(240, 500, "half", -1.2)).toBe("peek");
    expect(restFromDrag(250, 500, "half", 0.1)).toBe("half");
  });

  it("half leaves the chat some room, and full takes all of it", () => {
    expect(bodyPxFor("peek", 400)).toBe(0);
    expect(bodyPxFor("full", 400)).toBe(400);
    for (const room of [240, 300, 400, 700]) {
      const half = bodyPxFor("half", room);
      expect(half).toBeGreaterThan(0);
      expect(room - half).toBeGreaterThanOrEqual(90);
    }
  });

  it("sits beside the chat on a laptop and above the composer on a phone or half-tile", () => {
    expect(surfaceSide(956, false)).toBe(true);
    expect(surfaceSide(476, false)).toBe(false);
    expect(surfaceSide(390, false)).toBe(false);
    // The Workspace column is already beside the chat: no third column at 956.
    expect(surfaceSide(956, true)).toBe(false);
    // And the chat keeps at least 420px beside it.
    expect(956 - sidePxFor("full", 956)).toBeGreaterThanOrEqual(420);
  });

  it("opens to half, keeps a larger size, and never reloads covering the chat", () => {
    widgetSurface.open("calendar");
    expect(widgetSurface.get()).toEqual({ plugin: "calendar", rest: "half" });
    widgetSurface.setRest("full");
    widgetSurface.open("calendar");
    expect(widgetSurface.get().rest).toBe("full");
    expect(JSON.parse(localStorage.getItem("cc.widget.surface") || "{}").rest).toBe("full");
    widgetSurface.close();
    expect(widgetSurface.get().plugin).toBeNull();
  });
});

describe("the calendar as cards", () => {
  it("says times the way people do", () => {
    expect(sayTime(540)).toBe("9am");
    expect(sayTime(870)).toBe("2:30pm");
    expect(sayTime(0)).toBe("12am");
    expect(sayTime(12 * 60)).toBe("12pm");
    expect(sayMinutes(95)).toBe("1 h 35 min");
  });

  it("lists a day earliest first with loose tasks last, and reads a book off a task", () => {
    const d = toDay(DAY);
    expect(agenda(d).map((r) => r.title)).toEqual(["Deep work", "Bedtime reading", "Any time"]);
    expect(d.blocks[0].tasks[0].book).toEqual({ id: "book-1", title: "Dune" });
    expect(bookOf({ app: "other", kind: "book", id: "x", label: "y" })).toBeNull();
    expect(dayCounts(d)).toEqual({ items: 3, done: 1 });
  });

  it("the bar's line is what is on now, else what is next", () => {
    const d = toDay(DAY);
    expect(peekLine(d, 14 * 60 + 5)).toBe("Now: Deep work, until 3:30pm");
    expect(peekLine(d, 21 * 60)).toBe("Next: Bedtime reading at 9:30pm, in 30 min");
    expect(nextUp(d, 23 * 60)).toBeNull();
    expect(peekLine(d, 23 * 60)).toBe("2 left today, no more blocks");
  });

  it("a week card keeps counts and the next few things, not the whole week", () => {
    const w = weekCard([toDay(DAY)], "2026-11-30", "2026-12-03", 16 * 60);
    expect(w.days).toEqual([{ date: "2026-12-03", weekday: "Thursday", items: 3, done: 1 }]);
    // Deep work is over by 4pm; only what is still ahead is "next".
    expect(w.next.map((n) => n.title)).toEqual(["Bedtime reading"]);
  });

  it("every card has a one-line summary", () => {
    expect(calendarSummary({ plugin: "calendar", kind: "day", at: 0, data: { day: toDay(DAY), today: "2026-12-03", now: 0 } })).toBe("Today: 2 blocks");
    expect(calendarSummary({ plugin: "calendar", kind: "change", at: 0, data: { verb: "added", what: "block", title: "Bedtime reading", when: "9:30pm–10pm", count: 7 } })).toBe("Added: Bedtime reading (7 days), 9:30pm–10pm");
  });
});

describe("the calendar tool leaves cards and plans reading", () => {
  const books = { resolveBook: (ref: unknown) => (ref === "book-1" ? { id: "book-1", title: "Dune" } : { error: "No book with that id." }) };

  it("'today' leaves a day card: a record of the day as it was read", async () => {
    answers["GET /today"] = { ...DAY, today: "2026-12-03", time_now: "14:05" };
    const out = await executeCalendarTool({ action: "today" }, {});
    expect(out.event.widget?.plugin).toBe("calendar");
    expect(out.event.widget?.kind).toBe("day");
    expect((out.event.widget?.data as any).now).toBe(14 * 60 + 5);
    expect(widgetSurface.get().plugin).toBeNull(); // a day fits a card; nothing opens
  });

  it("'week' opens the live view, since a week does not fit a card", async () => {
    answers["GET /calendar"] = { week: "2026-11-30", days: [DAY] };
    answers["GET /today"] = { ...DAY, today: "2026-12-03", time_now: "09:00" };
    const out = await executeCalendarTool({ action: "week" }, {});
    expect(out.event.widget?.kind).toBe("week");
    expect(widgetSurface.get()).toEqual({ plugin: "calendar", rest: "half" });
    expect((out.result as any).on_screen).toContain("open");
  });

  it("a task for a book carries the book over the wire and back onto its receipt", async () => {
    answers["POST /tasks"] = task("t9", "Read Dune", { link: DUNE });
    const out = await executeCalendarTool({ action: "add_task", title: "Read Dune", book_id: "book-1" }, {}, books);
    expect(calls.find((c) => c.method === "POST")?.body.link).toEqual(DUNE);
    expect((out.result as any).task.book).toEqual({ id: "book-1", title: "Dune" });
    expect(out.event.widget?.kind).toBe("change");
    expect((out.event.widget?.data as any).book).toEqual({ id: "book-1", title: "Dune" });
  });

  it("a book that cannot be found stops the call before anything is sent", async () => {
    const out = await executeCalendarTool({ action: "add_task", title: "Read", book_id: "nope" }, {}, books);
    expect(out.event.ok).toBe(false);
    expect(calls.filter((c) => c.method === "POST")).toHaveLength(0);
  });

  it("'every day' is one ask and makes the block on all seven days", async () => {
    answers["POST /blocks"] = { id: "b9", day: "monday", start: 1290, end: 1320, start_time: "21:30", end_time: "22:00", title: "Bedtime reading", kind: "ritual", category: 4, mantra: null, weekly_tasks: [{ title: "Read Dune", estimated_minutes: 30, priority: "medium", link: DUNE }] };
    const out = await executeCalendarTool(
      { action: "add_block", title: "Bedtime reading", day: "every day", start: "21:30", end: "22:00", kind: "ritual", weekly_tasks: [{ title: "Read Dune", minutes: 30, book_id: "book-1" }] },
      {},
      books,
    );
    const posts = calls.filter((c) => c.method === "POST" && c.path === "/blocks");
    expect(posts.map((c) => c.body.day)).toEqual(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);
    expect(posts[0].body.weekly_tasks[0].link).toEqual(DUNE);
    expect((out.result as any).blocks).toHaveLength(7);
    expect((out.event.widget?.data as any).count).toBe(7);
    expect((out.event.widget?.data as any).when).toBe("9:30pm–10pm");
  });

  it("reads the ways people name several days", () => {
    expect(daysOf("weekdays")).toHaveLength(5);
    expect(daysOf("weekends")).toEqual(["saturday", "sunday"]);
    expect(daysOf("Monday, Wednesday and Friday")).toEqual(["monday", "wednesday", "friday"]);
    expect(daysOf("tuesday")).toEqual(["tuesday"]);
  });

  it("a refused change leaves no card", async () => {
    answers["POST /tasks"] = { error: "nope" };
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ error: "That block is on Mondays." }), { status: 400 }));
    const out = await executeCalendarTool({ action: "add_task", title: "x" }, {});
    expect(out.event.ok).toBe(false);
    expect(out.event.widget).toBeUndefined();
  });
});

describe("the plugin registry", () => {
  it("the chat tool's list of widgets is the registry's", () => {
    expect([...WIDGET_PLUGIN_IDS]).toEqual(WIDGET_PLUGINS.map((p) => p.id).filter((id) => id !== "phone")); // the phone is cards only;
    const def = CHAT_TOOL_DEFINITIONS.find((d: any) => d.function.name === "open_view") as any;
    expect(def.function.parameters.properties.widget.enum).toEqual([...WIDGET_PLUGIN_IDS, "none"]);
    expect(def.function.parameters.properties.view.enum).toContain("widget");
  });

  it("a plugin says what is missing when it cannot be used", () => {
    const cal = getWidgetPlugin("calendar")!;
    expect(cal.unavailable()).toBeNull();
    setLink(null);
    expect(cal.unavailable()).toContain("Settings → Account → Equilibrium");
    expect(getWidgetPlugin("nothing")).toBeNull();
  });
});
