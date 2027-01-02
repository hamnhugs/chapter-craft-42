// Faster phone control: several sure steps per model round, and a saved
// routine that no longer fits handed to the AI, which then fixes the routine.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setPhoneStandIn } from "@/lib/phone/phoneLink";
import { programRunner } from "@/lib/phone/programRunner";
import { programStore } from "@/lib/phone/programs";
import { screenAgent, type AgentBrain } from "@/lib/phone/screenAgent";
import { autoMode } from "@/lib/phone/screenGrant";
import { fitting, readLook, setHandsOn, type ScreenFind } from "@/lib/phone/screenLink";

type Spot = { k?: string; t?: string; d?: string; id?: string; to?: string };
type Page = { app: string; pkg: string; els: Spot[] };
let pages: Record<string, Page> = {};
let here = "home", stamp = 1, field = "";
let did: Record<string, unknown>[] = [];
const els = (p: Page) => p.els.map((e, i) => ({ i, k: e.k ?? "button", t: e.k === "field" && field ? field : e.t, d: e.d, id: e.id, s: [], b: [0, i * 50, 1000, 40] }));
const look = (changed: boolean) => ({ stamp: `s${stamp}`, app: pages[here].app, pkg: pages[here].pkg, w: 1080, h: 2400, keyboard: false, changed, els: els(pages[here]) });
const phone = async (f: Record<string, unknown>) => {
  const op = f.action === "screen" ? String(f.op) : String(f.action);
  if (op !== "line") did.push({ ...f, op });
  if (f.action === "open_app") { const to = Object.keys(pages).find((k) => pages[k].app.toLowerCase() === String(f.app).toLowerCase()); if (!to) return { ok: false, code: "not_found", error: "Not on this phone." }; here = to; stamp++; return { ok: true, name: pages[to].app, shown: "opened" }; }
  if (op === "begin" || op === "end") return { ok: true };
  if (ownLooks > 0 && (op === "look" || op === "tap")) { ownLooks--; return { ok: false, code: "own", error: "BookWorm itself is on the screen." }; }
  if (op === "look") return { ok: true, ...look(false) };
  if (op === "tap") {
    const find = f.find as ScreenFind | undefined;
    const i = find ? (() => { const hits = fitting(find, readLook({ ok: true, ...look(false) })!); return hits.length === 1 ? hits[0].i : -1; })() : Number(f.i);
    if (i < 0 || !pages[here].els[i]) return { ok: false, code: "not_found", error: "It is not there.", ...look(false) };
    const to = pages[here].els[i].to;
    if (to) { here = to; stamp++; }
    return { ok: true, did: "tap", ...look(!!to) };
  }
  if (op === "type") { field = String(f.text); stamp++; return { ok: true, ...look(true) }; }
  if (op === "key") { if (f.key === "enter" && here === "search") { here = "results"; } stamp++; return { ok: true, ...look(true) }; }
  return { ok: true };
};
let ownLooks = 0; // looks during which Bookworm is still in front
let calls = 0;
const n = (p: string, name: string) => Number(p.match(new RegExp(`\\[(\\d+)\\] "${name}`))?.[1] ?? -1);
function model(...moves: Array<(p: string) => Record<string, unknown>>) {
  let i = 0;
  const brain: AgentBrain = {
    ready: () => true, sees: () => false,
    next: async ({ messages }) => { calls++; const p = String((messages[1] as { content: string }).content); return { args: moves[Math.min(i++, moves.length - 1)](p), text: "" }; },
  };
  screenAgent.setBrain(brain);
}
const settle = (ms = 8_000) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear(); programStore.reload(); programRunner.reset(); screenAgent.reset(); autoMode.stop();
  did = []; ownLooks = 0; here = "home"; stamp = 1; field = ""; calls = 0;
  pages = {
    home: { app: "One UI Home", pkg: "launcher", els: [{ t: "Clock", k: "item" }] },
    tube: { app: "Tube", pkg: "com.tube", els: [{ t: "Home" }, { d: "Search", id: "search_button", to: "search" }] },
    search: { app: "Tube", pkg: "com.tube", els: [{ k: "field", t: "Search Tube", id: "query" }] },
    results: { app: "Tube", pkg: "com.tube", els: [{ k: "text", t: "Results for cats" }, { t: "Cat video" }] },
  };
  setPhoneStandIn(["open_app", "screen"], phone as never); setHandsOn(true);
});
afterEach(() => { screenAgent.reset(); screenAgent.setBrain(null); programRunner.reset(); setHandsOn(false); setPhoneStandIn([], null); vi.useRealTimers(); });

describe("several sure steps in one answer", () => {
  it("does the steps in `then` with no model round between them", async () => {
    model(
      () => ({ do: "open_app", app: "Tube" }),
      (p) => ({ do: "tap", n: n(p, "Search"), then: [{ do: "type", text: "cats" }, { do: "key", key: "enter" }] }),
      () => ({ do: "done", text: "It shows results for cats." }),
    );
    screenAgent.start({ id: "t", said: "search for cats on tube", mode: "ask" });
    await settle();
    expect(here).toBe("results");
    expect(field).toBe("cats");
    expect(calls).toBe(3); // open, tap + type + enter, done
    expect(screenAgent.get()?.phase).toBe("done");
  });

  it("drops the rest when what a step names is gone from the screen", async () => {
    model(
      () => ({ do: "open_app", app: "Tube" }),
      (p) => ({ do: "tap", n: n(p, "Search"), then: [{ do: "tap", n: n(p, "Home") }] }),
      () => ({ do: "done", text: "Search is open." }),
    );
    screenAgent.start({ id: "t", said: "open search on tube", mode: "ask" });
    await settle();
    expect(here).toBe("search"); // "Home" is not on the search screen: not tapped
    expect(did.filter((d) => d.op === "tap")).toHaveLength(1);
    expect(calls).toBe(3);
  });
});

describe("a saved routine that no longer fits", () => {
  it("is handed to the AI, which finishes it and updates the routine", async () => {
    programStore.save({ id: "p1", name: "cat videos", savedAt: 0, steps: [
      { act: "open_app", fields: { app: "Tube" } },
      { act: "tap", fields: { find: { text: "Search videos" } } }, // the app has renamed it "Search" since
      { act: "type", fields: { text: "cats" } },
      { act: "press", fields: { key: "enter" } },
    ] });
    model(
      (p) => ({ do: "tap", n: n(p, "Search"), then: [{ do: "type", text: "cats" }, { do: "key", key: "enter" }] }),
      () => ({ do: "done", text: "Results for cats are showing." }),
    );
    programRunner.run(programStore.byId("p1")!);
    await settle(30_000);
    expect(here).toBe("results");
    expect(programRunner.get()?.phase).toBe("failed");
    expect(screenAgent.get()?.phase).toBe("done");
    expect(screenAgent.get()?.report).toMatch(/updated the saved routine/);
    const fixed = programStore.byId("p1")!;
    expect(fixed.steps[0]).toEqual({ act: "open_app", fields: { app: "Tube" } });
    expect(fixed.steps[1]).toMatchObject({ act: "tap", fields: { find: { desc: "Search" } } });
    expect(fixed.steps).toHaveLength(4);
    // And it plays back by itself now.
    here = "home"; field = ""; calls = 0;
    programRunner.run(fixed);
    await settle();
    expect(here).toBe("results");
    expect(calls).toBe(0);
  });

  it("can be switched off", async () => {
    localStorage.setItem("bw_program_repair", "0");
    programStore.save({ id: "p2", name: "x", savedAt: 0, steps: [{ act: "open_app", fields: { app: "Tube" } }, { act: "tap", fields: { find: { text: "Gone" } } }] });
    programRunner.run(programStore.byId("p2")!);
    await settle(10_000);
    expect(screenAgent.get()).toBeNull();
  });

  it("says on the run which task is fixing it", async () => {
    programStore.save({ id: "p3", name: "y", savedAt: 0, steps: [{ act: "open_app", fields: { app: "Tube" } }, { act: "tap", fields: { find: { text: "Gone" } } }] });
    model(() => ({ do: "give_up", text: "It is not there." }));
    programRunner.run(programStore.byId("p3")!);
    await settle(10_000);
    expect(programRunner.get()?.fixing).toBe(screenAgent.get()?.task.id);
  });
});

describe("a routine that opens an app", () => {
  const steps = [{ act: "open_app" as const, fields: { app: "Tube" } }, { act: "tap" as const, fields: { find: { desc: "Search" } } }];

  it("waits for the app to take Bookworm's place before the first tap", async () => {
    programStore.save({ id: "w1", name: "w", savedAt: 0, steps });
    ownLooks = 5;
    programRunner.run(programStore.byId("w1")!);
    await settle();
    expect(programRunner.get()?.phase).toBe("done");
    expect(did.filter((d) => d.op === "tap")).toHaveLength(1); // looked, not tapped again and again
    expect(here).toBe("search");
  });

  it("still stops, and says why, when the app never comes", async () => {
    programStore.save({ id: "w2", name: "w", savedAt: 0, steps });
    ownLooks = 1_000;
    programRunner.run(programStore.byId("w2")!);
    await settle(15_000);
    expect(programRunner.get()?.phase).toBe("failed");
    expect(programRunner.get()?.problems.join()).toMatch(/BookWorm itself/);
  });
});
