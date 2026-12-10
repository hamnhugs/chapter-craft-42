import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { COVERED_ACTIONS, COVERED_TOOL, COVERED_TOOL_DEFINITIONS, executeCoveredTool } from "@/lib/coveredTool";
import { COVERED_ORIGINS, checkCovered, getCoveredLink, parseCoveredCode, setCoveredLink } from "@/lib/coveredLink";
import { computeToolGates, availableToolNames, COVERED_TOOL_NAME, type ToolGateInput } from "@/lib/toolAvailability";
import { CHAT_TOOL_DEFINITIONS } from "@/lib/chatTools";
import { BRANCH_PERMISSIONS } from "@/lib/toolPermissions";

// The chat reads and changes Covered through ONE verb that turns an action
// into one call to Covered's API. These pin what would hurt if it drifted:
// how a link code is read, what goes over the wire, that Covered's own words
// come back untouched, what stops a write, and that the verb is on the roster
// only while a wall is linked.

const KEY = "cv_" + "aB3".repeat(13) + "x"; // cv_ + 40 letters and digits
const SITE = "http://localhost:4190";
const LINK = { url: SITE, key: KEY };
type Call = { method: string; path: string; body: any; auth: string | null };
let calls: Call[] = [];
let answers: Record<string, { status?: number; json: unknown }> = {};

function answer(key: string, json: unknown, status = 200) {
  answers[key] = { status, json };
}

beforeEach(() => {
  calls = [];
  answers = {};
  localStorage.clear();
  vi.stubGlobal("fetch", async (url: string, init: any = {}) => {
    const path = String(url).replace(`${SITE}/api/v1`, "");
    const method = init.method || "GET";
    calls.push({ method, path, body: init.body ? JSON.parse(init.body) : undefined, auth: init.headers?.authorization ?? null });
    const a = answers[`${method} ${path}`] ?? answers[`${method} ${path.split("?")[0]}`] ?? { json: {} };
    return new Response(JSON.stringify(a.json), { status: a.status ?? 200, headers: { "content-type": "application/json" } });
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  setCoveredLink(null);
});

const COVER = { id: "c9", name: "Netflix", need: "Something to watch", need_id: "n9", kind: "subscription", status: "in_use", price: 15.49, every: "month", due: "2027-01-03", next_due: "2027-01-03", a_month: 15.49, paid_by: "Manny", missing: [] };

describe("a Covered link code", () => {
  it("gives the site to call and the key", () => {
    expect(parseCoveredCode(`  ${SITE}/settings#join=${KEY}\n`)).toEqual({ ok: true, link: LINK });
  });
  it("a bare key is turned down, and says the whole code is needed", () => {
    const r = parseCoveredCode(KEY);
    expect(r.ok).toBe(false);
    expect((r as any).why).toContain("whole link code");
  });
  it("junk, a short key, and a key that is not in the join part are turned down", () => {
    for (const junk of ["", "hello", "eqw1.abc", `${SITE}/settings#join=cv_tooshort`, `${SITE}/settings#join=${KEY}extra`, `${SITE}/settings?k=${KEY}`, `javascript:alert(1)#join=${KEY}`]) {
      expect(parseCoveredCode(junk).ok, junk).toBe(false);
    }
  });
  it("a code for an address this app cannot call is turned down when pasted, by name", () => {
    const r = parseCoveredCode(`https://somewhere-else.example/settings#join=${KEY}`);
    expect(r.ok).toBe(false);
    expect((r as any).why).toContain("somewhere-else.example");
    for (const origin of COVERED_ORIGINS) expect(parseCoveredCode(`${origin}/settings#join=${KEY}`)).toEqual({ ok: true, link: { url: origin, key: KEY } });
  });
  it("a code copied from Lovable's preview address is read as the published site", () => {
    expect(parseCoveredCode(`https://preview--code-harbor-workspace.lovable.app/settings#join=${KEY}`)).toEqual({
      ok: true,
      link: { url: "https://code-harbor-workspace.lovable.app", key: KEY },
    });
  });
  it("every address a link may point at is in the production connect-src", () => {
    const config = readFileSync("vite.config.ts", "utf8");
    for (const origin of COVERED_ORIGINS) expect(config, origin).toContain(`"${origin}"`);
  });
  it("is kept on this device, and a stored record that is not a link is ignored", () => {
    setCoveredLink(LINK);
    expect(getCoveredLink()).toEqual(LINK);
    localStorage.setItem("cc.covered.link", JSON.stringify({ url: "https://somewhere-else.example", key: KEY }));
    expect(getCoveredLink()).toBeNull();
    setCoveredLink(null);
    expect(localStorage.getItem("cc.covered.link")).toBeNull();
  });
  it("is checked by reading the wall, before it is stored", async () => {
    answer("GET /wall", { a_month: 219.99 });
    expect(await checkCovered(LINK)).toBeNull();
    expect(calls[0]).toMatchObject({ method: "GET", path: "/wall", auth: `Bearer ${KEY}` });
    expect(getCoveredLink()).toBeNull();
    answer("GET /wall", { error: "Unknown wall key." }, 401);
    expect(await checkCovered(LINK)).toContain("did not accept");
  });
});

describe("the covered tool", () => {
  it("is one registered chat tool whose enum lists every action it runs", () => {
    const def = CHAT_TOOL_DEFINITIONS.find((d: any) => d.function.name === COVERED_TOOL) as any;
    expect(def).toBeTruthy();
    expect(def).toBe(COVERED_TOOL_DEFINITIONS[0]);
    expect(def.function.parameters.properties.action.enum).toEqual([...COVERED_ACTIONS]);
    expect(COVERED_TOOL_NAME).toBe(COVERED_TOOL);
  });

  it("with Covered not linked it says how to link it and calls nothing", async () => {
    const out = await executeCoveredTool({ action: "wall" }, {});
    expect(out.event.ok).toBe(false);
    expect((out.result as any).error).toContain("Settings → Account → Covered");
    expect((out.result as any).retriable).toBe(false);
    expect(calls).toEqual([]);
  });

  it("'wall' sends the linked key and hands back Covered's answer as it is", async () => {
    setCoveredLink(LINK);
    const WALL = { today: "2026-12-10", a_month: 219.99, before_payday: { payday: "2026-12-23", amount: 185 }, to_fix: [], parts: [], people: [], payday: null };
    answer("GET /wall", WALL);
    const out = await executeCoveredTool({ action: "wall" }, {});
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ method: "GET", path: "/wall", body: undefined, auth: `Bearer ${KEY}` });
    expect(out.result).toMatchObject(WALL);
    expect(out.event).toMatchObject({ ok: true, summary: "Covered: $219.99 a month" });
  });

  // Each action is exactly one call. The table is the contract with docs/api.md in Covered.
  const CASES: Array<[string, any, string, string, any]> = [
    ["due", { action: "due" }, "GET", "/due", undefined],
    ["due, with days", { action: "due", days: 14 }, "GET", "/due?days=14", undefined],
    ["spending", { action: "spending" }, "GET", "/spending", undefined],
    ["spending, a month", { action: "spending", month: "2026-11" }, "GET", "/spending?month=2026-11", undefined],
    ["add_need", { action: "add_need", title: " Something to watch ", part: "Home & life" }, "POST", "/needs", { title: "Something to watch", part: "Home & life" }],
    ["update_need", { action: "update_need", need: "Something to watch", title: "TV", note: "" }, "PATCH", "/needs/Something%20to%20watch", { title: "TV", note: "" }],
    ["delete_need", { action: "delete_need", need: "n9" }, "DELETE", "/needs/n9", undefined],
    [
      "add_cover",
      { action: "add_cover", need: "Something to watch", name: "Netflix", price: 15.49, every: "month", due: "2027-01-03", paid_by: "Manny" },
      "POST", "/covers",
      { need: "Something to watch", name: "Netflix", price: 15.49, every: "month", due: "2027-01-03", paid_by: "Manny" },
    ],
    ["update_cover", { action: "update_cover", cover: "Claude Max", price: "120", paid_by: null }, "PATCH", "/covers/Claude%20Max", { price: 120, paid_by: null }],
    ["update_cover, clearing a price", { action: "update_cover", cover: "c1", price: null, due: "none" }, "PATCH", "/covers/c1", { price: null, due: null }],
    ["update_cover, moved to another need", { action: "update_cover", cover: "Krea", need: "Pictures" }, "PATCH", "/covers/Krea", { need: "Pictures" }],
    ["stop_cover", { action: "stop_cover", cover: "Krea", price: 5 }, "PATCH", "/covers/Krea", { status: "stopped" }],
    ["delete_cover", { action: "delete_cover", cover: "Krea" }, "DELETE", "/covers/Krea", undefined],
    ["add_spending", { action: "add_spending", title: "Cables", amount: 12 }, "POST", "/expenses", { title: "Cables", amount: 12 }],
    ["add_spending, with the rest", { action: "add_spending", title: "Cables", amount: 12, date: "yesterday", part: "Voice & sound", paid_by: "Rosa" }, "POST", "/expenses", { title: "Cables", amount: 12, date: "yesterday", part: "Voice & sound", paid_by: "Rosa" }],
    ["update_spending", { action: "update_spending", spending: "Cables", amount: 14.5 }, "PATCH", "/expenses/Cables", { amount: 14.5 }],
    ["delete_spending", { action: "delete_spending", spending: "e3" }, "DELETE", "/expenses/e3", undefined],
    ["add_person", { action: "add_person", name: "Rosa" }, "POST", "/people", { name: "Rosa" }],
    ["set_payday, every two weeks", { action: "set_payday", first: "2026-12-09", every: "14" }, "PUT", "/payday", { first: "2026-12-09", every: 14 }],
    ["set_payday, monthly", { action: "set_payday", first: "2026-12-01", every: "month" }, "PUT", "/payday", { first: "2026-12-01", every: "month" }],
  ];
  for (const [label, args, method, path, body] of CASES) {
    it(`${label} is one ${method} ${path}`, async () => {
      setCoveredLink(LINK);
      const out = await executeCoveredTool(args, {});
      expect(calls).toHaveLength(1);
      expect(calls[0]).toEqual({ method, path, body, auth: `Bearer ${KEY}` });
      expect(out.event.ok).toBe(true);
    });
  }
  it("the table above covers every action but 'wall'", () => {
    const covered = new Set(CASES.map(([, a]) => a.action));
    expect([...COVERED_ACTIONS].filter((a) => a !== "wall" && !covered.has(a))).toEqual([]);
  });

  it("a change hands back what Covered made, and says so in a line", async () => {
    setCoveredLink(LINK);
    answer("POST /covers", COVER, 201);
    const out = await executeCoveredTool({ action: "add_cover", need: "Something to watch", name: "Netflix", price: 15.49 }, {});
    expect(out.result).toEqual({ ok: true, cover: COVER });
    expect(out.event.summary).toBe('New cover "Netflix"');
    answer("DELETE /needs/n9", { deleted: "Something to watch", and_its_covers: ["Netflix"] });
    const gone = await executeCoveredTool({ action: "delete_need", need: "n9" }, {});
    expect(gone.result).toEqual({ ok: true, answer: { deleted: "Something to watch", and_its_covers: ["Netflix"] } });
    expect(gone.event.summary).toBe('Deleted need "Something to watch" and 1 cover');
  });

  it("deleting does not ask first: told to, it is done in one call", async () => {
    setCoveredLink(LINK);
    answer("DELETE /covers/Krea", { deleted: "Krea" });
    const out = await executeCoveredTool({ action: "delete_cover", cover: "Krea" }, {});
    expect(calls).toHaveLength(1);
    expect(out.event).toMatchObject({ ok: true, summary: 'Deleted cover "Krea"' });
    expect(COVERED_TOOL_DEFINITIONS[0].function.parameters.properties).not.toHaveProperty("confirm");
  });

  it("what an action cannot do without is asked for before anything is sent", async () => {
    setCoveredLink(LINK);
    for (const args of [
      { action: "add_need" }, { action: "update_need", title: "x" }, { action: "update_need", need: "n1" }, { action: "delete_need" },
      { action: "add_cover", name: "Netflix" }, { action: "add_cover", need: "TV" }, { action: "update_cover", cover: "c1" }, { action: "stop_cover" }, { action: "delete_cover" },
      { action: "add_spending", title: "Cables" }, { action: "add_spending", amount: 12 }, { action: "update_spending", spending: "e1" }, { action: "delete_spending" },
      { action: "add_person" }, { action: "set_payday" }, { action: "pay_everything" },
    ]) {
      const out = await executeCoveredTool(args, {});
      expect(out.event.ok, JSON.stringify(args)).toBe(false);
    }
    expect(calls).toEqual([]);
  });

  it("with 'Change your Covered wall' off it still looks but changes nothing", async () => {
    expect(Object.keys(BRANCH_PERMISSIONS)).toContain("change_covered");
    setCoveredLink(LINK);
    const off = { change_covered: false };
    for (const action of ["wall", "due", "spending"]) expect((await executeCoveredTool({ action }, off)).event.ok, action).toBe(true);
    const n = calls.length;
    for (const action of COVERED_ACTIONS.filter((a) => !["wall", "due", "spending"].includes(a))) {
      const out = await executeCoveredTool({ action, need: "n1", cover: "c1", spending: "e1", title: "x", name: "x", amount: 1, first: "2026-12-09" }, off);
      expect(out.event.ok, action).toBe(false);
      expect((out.result as any).retriable, action).toBe(false);
    }
    expect(calls.length).toBe(n);
  });

  it("passes Covered's own words back, and marks what the model can fix", async () => {
    setCoveredLink(LINK);
    answer("PATCH /covers/max", { error: 'More than one cover fits "max": Claude Max, HBO Max. Say which.' }, 400);
    const two = await executeCoveredTool({ action: "update_cover", cover: "max", price: 20 }, {});
    expect(two.result).toEqual({ error: 'More than one cover fits "max": Claude Max, HBO Max. Say which.', retriable: true });
    answer("DELETE /covers/zzzz", { error: 'No cover called "zzzz".' }, 404);
    const none = await executeCoveredTool({ action: "delete_cover", cover: "zzzz" }, {});
    expect(none.result).toEqual({ error: 'No cover called "zzzz".', retriable: true });
    answer("GET /wall", { error: "Sharing is not switched on for this site yet (no database)." }, 503);
    const down = await executeCoveredTool({ action: "wall" }, {});
    expect(down.result).toEqual({ error: "Sharing is not switched on for this site yet (no database).", retriable: false });
    answer("GET /wall", { error: "Unknown wall key." }, 401);
    const bad = await executeCoveredTool({ action: "wall" }, {});
    expect((bad.result as any).error).toContain("Unknown wall key.");
    expect((bad.result as any).error).toContain("Settings → Account → Covered");
    expect((bad.result as any).retriable).toBe(false);
  });

  it("a Covered that cannot be reached is said plainly, not thrown", async () => {
    setCoveredLink(LINK);
    vi.stubGlobal("fetch", async () => {
      throw new TypeError("Failed to fetch");
    });
    const out = await executeCoveredTool({ action: "wall" }, {});
    expect(out.result).toEqual({ error: "Could not reach Covered.", retriable: false });
  });
});

describe("the covered tool is offered only while Covered is linked", () => {
  const base: ToolGateInput = {
    toolNames: [COVERED_TOOL, "list_wikis"], leanMode: "full", permissions: {},
    forgeOptIn: false, runOptIn: false, foundryReady: false,
    forgeProgramOptIn: false, runProgramOptIn: false, programReady: false,
    providerSupportsTools: true, imageTurnDisablesTools: false,
  };
  it("not linked: withheld, with the control that links it", () => {
    const gates = computeToolGates(base);
    expect(availableToolNames(gates)).toEqual(["list_wikis"]);
    expect(gates.get(COVERED_TOOL)).toMatchObject({ code: "off_covered_unlinked", fixTarget: "settings_account" });
    expect(gates.get(COVERED_TOOL)!.fix).toContain("Settings → Account → Covered");
  });
  it("a linked calendar does not offer it; a linked Covered does", () => {
    expect(availableToolNames(computeToolGates({ ...base, calendarLinked: true }))).toEqual(["list_wikis"]);
    expect(availableToolNames(computeToolGates({ ...base, coveredLinked: true }))).toContain(COVERED_TOOL);
  });
  it("linked: switching 'Change your Covered wall' off does not remove it", () => {
    const gates = computeToolGates({ ...base, coveredLinked: true, permissions: { change_covered: false } });
    expect(availableToolNames(gates)).toContain(COVERED_TOOL);
  });
});
