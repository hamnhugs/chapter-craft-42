import { describe, it, expect, vi, beforeEach } from "vitest";

const net = vi.hoisted(() => ({ error: null as null | { message: string }, rows: [] as any[], onChange: null as null | ((p: any) => void) }));
vi.mock("@/integrations/supabase/client", () => {
  const read: any = { select: () => read, eq: () => read, order: () => read, range: async () => ({ data: net.rows, error: null }) };
  const channel: any = { on: (_e: string, _f: unknown, cb: any) => { net.onChange = cb; return channel; }, subscribe: () => channel };
  return {
    supabase: {
      from: () => ({ ...read, upsert: async () => ({ error: net.error }), delete: () => ({ eq: async () => ({ error: null }) }) }),
      channel: () => channel, removeChannel: () => {},
      auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    },
  };
});
/** Just enough of IndexedDB for the store's put / getAll / delete. */
const later = (f?: (() => void) | null) => setTimeout(() => f?.(), 0);
const transaction = () => {
  const tx: any = { objectStore: () => ({ put() {}, delete() {}, getAll: () => { const r: any = { result: [] }; setTimeout(() => r.onsuccess?.(), 0); return r; } }) };
  later(() => tx.oncomplete?.());
  return tx;
};
const goodIDB = { open: () => { const r: any = { result: { transaction } }; setTimeout(() => r.onsuccess?.(), 0); return r; } };
vi.stubGlobal("indexedDB", goodIDB);

const { workspaceStore } = await import("@/lib/workspaceStore");
const { executeChatTool } = await import("@/lib/chatTools");
const { fileArtifact, reportSave } = await import("@/lib/workspaceSave");
const { viewToolEvents } = await import("@/lib/toolEventView");

const save = (content: string) =>
  executeChatTool("save_file", JSON.stringify({ title: "Outline", content }), { permissionsSnapshot: {}, userId: "u1", books: [], notebookName: () => "Biology" } as any) as Promise<any>;

beforeEach(() => {
  workspaceStore.removeMany(workspaceStore.getAll().map((i) => i.id));
  workspaceStore.setFilingTarget(null);
  net.error = null;
  net.rows = [];
});

describe("save_file reports what happened", () => {
  it("confirmed: ok, the place, and a card", async () => {
    workspaceStore.setFilingTarget("w1");
    const { result, event } = await save("one");
    expect(result).toMatchObject({ ok: true, filed_under: "Biology", already_saved: false });
    expect(viewToolEvents([event]).filed).toEqual([expect.objectContaining({ title: "Outline", created: true, notebookName: "Biology" })]);
  });
  it("the account refused it, this device kept it: says so", async () => {
    net.error = { message: "offline" };
    const { result, event } = await save("two");
    expect(result.ok).toBe(true);
    expect(result.note).toMatch(/this device only/);
    expect(event.filed.deviceOnly).toBe(true);
  });
  it("nothing kept it: not ok, and no card", async () => {
    net.error = { message: "offline" };
    vi.stubGlobal("indexedDB", undefined); // a browser with storage blocked
    try {
      const { result, event } = await save("three");
      expect(result.ok).toBe(false);
      expect(event.ok).toBe(false);
      expect(viewToolEvents([event])).toMatchObject({ filed: [], failures: [expect.stringMatching(/save the file/)] });
    } finally { vi.stubGlobal("indexedDB", goodIDB); }
  });
  it("a repeat names where the first one is", async () => {
    await save("four");
    const { result } = await save("four");
    expect(result).toMatchObject({ already_saved: true, filed_under: "Needs a notebook" });
  });
});

it("a drawing is filed once, however often the reply hands it over", async () => {
  const art = { title: "Cell", kind: "svg", content: "<svg/>" } as any;
  const a = await fileArtifact(art, "u1", () => null);
  const b = await fileArtifact(art, "u1", () => null);
  expect(b.itemId).toBe(a.itemId);
  expect(reportSave(workspaceStore.getAll()[0], true, "memory", null).ok).toBe(false);
});

it("a live update without the big text does not empty the file", async () => {
  workspaceStore.setUser("u1");
  const item = workspaceStore.add({ userId: "u1", kind: "text", title: "Long", content: "x".repeat(50) });
  net.onChange!({ eventType: "UPDATE", new: { id: item.id, user_id: "u1", kind: "text", title: "Long", created_at: new Date().toISOString() } });
  expect(workspaceStore.getAll().find((i) => i.id === item.id)?.content).toHaveLength(50);
  workspaceStore.setUser(null);
});
