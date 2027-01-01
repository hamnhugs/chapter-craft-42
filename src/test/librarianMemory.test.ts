import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ row: null as null | { state: Record<string, unknown> }, error: null as null | { code: string }, writes: 0 }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({
    select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: db.row, error: db.error }) }) }),
    upsert: async (r: { state: Record<string, unknown> }) => { db.writes++; db.row = JSON.parse(JSON.stringify(r)); return { error: null }; },
  }) },
}));
import { memory } from "@/lib/librarian/memory";

beforeEach(() => { memory.init(null); localStorage.clear(); db.row = null; db.error = null; db.writes = 0; });

describe("what the librarian remembers", () => {
  it("joins what was done by hand on two devices", async () => {
    db.row = { state: { on: false, onAt: 5, at: 5, hands: ["a"], own: ["s"] } };
    memory.init("u");
    memory.byHand({ book: "b" }); // before the account has answered
    expect(await memory.known("u")).toBe(true);
    await memory.sync();
    expect(memory.get()).toMatchObject({ on: false, own: ["s"] });
    expect([...memory.get().hands].sort()).toEqual(["a", "b"]);
    expect([...(db.row!.state.hands as string[])].sort()).toEqual(["a", "b"]);
    expect(db.row!.state.on).toBe(false);
  });
  it("does not act on half an answer", async () => {
    db.error = { code: "08006" };
    memory.init("u");
    expect(await memory.known("u")).toBe(false);
    db.error = null;
    expect(await memory.known("u")).toBe(true);
  });
  it("works without the table, and never writes in a loop", async () => {
    db.error = { code: "PGRST205" };
    memory.init("u");
    expect(await memory.known("u")).toBe(true);
    memory.init(null); db.error = null; db.row = { state: { hands: ["a"], at: 3 } };
    memory.init("u"); await memory.known("u");
    await memory.sync(); await memory.sync();
    expect(db.writes).toBe(0);
  });
  it("keeps a late answer away from the next reader", async () => {
    memory.init("u"); memory.init("v");
    memory.change({ on: false }, "u");
    expect(memory.get().on).toBe(true);
    expect(await memory.known("u")).toBe(false);
  });
  it("sees what another tab wrote before adding to it", () => {
    memory.init("u");
    localStorage.setItem("cc_librarian:u", JSON.stringify({ hands: ["other"], at: 1 }));
    memory.byHand({ book: "mine" });
    expect(memory.get().hands).toEqual(["other", "mine"]);
  });
});
