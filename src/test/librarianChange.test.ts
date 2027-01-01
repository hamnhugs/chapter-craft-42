import { beforeEach, describe, expect, it, vi } from "vitest";

// A small stand-in for the three tables the librarian writes to.
type Row = Record<string, unknown>;
const db = vi.hoisted(() => ({ t: {} as Record<string, Record<string, unknown>[]>, failOn: "" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (name: string) => {
      const tests: ((r: Row) => boolean)[] = [];
      let op: "select" | "insert" | "upsert" | "update" | "delete" = "select", body: unknown, lo = 0, hi = Infinity;
      const q: Record<string, unknown> = {
        select: () => q, order: () => q,
        eq: (k: string, v: unknown) => { if (k !== "user_id") tests.push((r) => r[k] === v); return q; },
        in: (k: string, v: unknown[]) => { tests.push((r) => v.includes(r[k])); return q; },
        range: (a: number, b: number) => { lo = a; hi = b; return q; },
        insert: (b: unknown) => { op = "insert"; body = b; return q; },
        upsert: (b: unknown) => { op = "upsert"; body = b; return q; },
        update: (b: unknown) => { op = "update"; body = b; return q; },
        delete: () => { op = "delete"; return q; },
        then: (ok: (v: unknown) => void) => {
          if (db.failOn === `${op} ${name}`) { db.failOn = ""; return ok({ data: null, error: new Error("network") }); }
          const rows = (db.t[name] ??= []), hit = (r: Row) => tests.every((f) => f(r));
          if (op === "insert" || op === "upsert") for (const r of body as Row[]) { if (name !== "book_shelf_members" || !rows.some((x) => x.book_id === r.book_id && x.folder_id === r.folder_id)) rows.push({ ...r }); }
          if (op === "update") rows.filter(hit).forEach((r) => Object.assign(r, body));
          if (op === "delete") {
            const out = rows.filter(hit);
            db.t[name] = rows.filter((r) => !hit(r));
            if (name === "book_folders") db.t.book_shelf_members = db.t.book_shelf_members.filter((m) => !out.some((s) => s.id === m.folder_id));
          }
          return ok({ data: op === "select" ? rows.filter(hit).slice(lo, hi + 1) : [], error: null });
        },
      };
      return q;
    },
  },
}));
import { changeFrom, HANDS_OFF, make, ShelvesChanged, takeBack, type Change } from "@/lib/librarian/change";

const on = (s: string) => db.t.book_shelf_members.filter((m) => m.folder_id === s).map((m) => m.book_id).sort();
const names = () => db.t.book_folders.map((f) => f.name).sort();
// "t" is in the Trash: the app does not know it stands on shelf b.
const change: Change = {
  create: [{ id: "n", name: "Maps", index: 1001 }],
  set: [{ id: "a", name: "Cats", index: 1000, was: { name: "Cat books", index: 0 } }],
  retire: [{ id: "b", heir: "a" }],
  add: [["2", "a"], ["3", "n"]],
  remove: [["2", "b"], ["3", "a"]],
};
beforeEach(() => {
  db.failOn = "";
  db.t = {
    books: ["1", "2", "3", "t"].map((id) => ({ id })),
    book_folders: [{ id: "a", name: "Cat books", sort_index: 0 }, { id: "b", name: "kitties", sort_index: 0, summary: "About cats" }],
    book_shelf_members: [["1", "a"], ["3", "a"], ["2", "b"], ["t", "b"]].map(([book_id, folder_id]) => ({ book_id, folder_id })),
  };
});

describe("the librarian's hands", () => {
  it("makes the change, books in the Trash included", async () => {
    await make("u", change, ["a", "b"]);
    expect(names()).toEqual(["Cats", "Maps"]);
    expect(on("a")).toEqual(["1", "2", "t"]);
    expect(on("n")).toEqual(["3"]);
  });
  it("puts everything back as it was", async () => {
    await takeBack("u", await make("u", change, ["a", "b"]));
    expect(names()).toEqual(["Cat books", "kitties"]);
    expect([on("a"), on("b")]).toEqual([["1", "3"], ["2", "t"]]);
    const b = db.t.book_folders.find((f) => f.id === "b")!;
    expect([b.summary, b.sort_index]).toEqual(["About cats", HANDS_OFF]);
  });
  it("undo leaves alone what the reader did since", async () => {
    const done = await make("u", change, ["a", "b"]);
    db.t.book_folders.find((f) => f.id === "a")!.name = "Felines";
    db.t.book_shelf_members.push({ book_id: "1", folder_id: "n" });
    db.t.books = db.t.books.filter((b) => b.id !== "2");
    await takeBack("u", done);
    expect(names()).toEqual(["Felines", "Maps", "kitties"]);
    expect(on("n")).toEqual(["1"]);
    expect(on("b")).toEqual(["t"]);
  });
  it.each(["insert book_folders", "upsert book_shelf_members", "update book_folders", "delete book_shelf_members", "delete book_folders"])("failing at %s changes nothing", async (at) => {
    db.failOn = at;
    await expect(make("u", change, ["a", "b"])).rejects.toThrow("network");
    expect(names()).toEqual(["Cat books", "kitties"]);
    expect([on("a"), on("b")]).toEqual([["1", "3"], ["2", "t"]]);
    expect(db.t.book_folders.every((f) => f.sort_index === 0)).toBe(true);
  });
  it("keeps off when another device has changed the shelves", async () => {
    await expect(make("u", change, ["a"])).rejects.toThrow(ShelvesChanged);
    expect(names()).toEqual(["Cat books", "kitties"]);
  });
});

describe("what the reader does meanwhile", () => {
  it("undo leaves a book on a shelf it already stood on", async () => {
    db.t.book_shelf_members.push({ book_id: "t", folder_id: "a" });
    const done = await make("u", change, ["a", "b"]);
    await takeBack("u", done);
    expect([on("a"), on("b")]).toEqual([["1", "3", "t"], ["2", "t"]]);
  });
  it("a shelf renamed in the last moment keeps the reader's name", async () => {
    db.t.book_folders[0].name = "My cats";
    const done = await make("u", change, ["a", "b"]);
    expect(names()).toEqual(["Maps", "My cats"]);
    await takeBack("u", done);
    expect(names()).toEqual(["My cats", "kitties"]);
  });
  it("a book deleted for good does not spoil the rest", async () => {
    db.t.books = db.t.books.filter((b) => b.id !== "3");
    expect((await make("u", change, ["a", "b"])).add).toEqual([["2", "a"], ["t", "a"]]);
  });
  it("hands over the way back before it touches anything", async () => {
    let then = "";
    await make("u", change, ["a", "b"], () => { then = names().join(); });
    expect(then).toBe("Cat books,kitties");
  });
  it("a shelf deleted while it was thinking does not come back", () => {
    const c = changeFrom({ shelves: [{ id: "gone", name: "Cats", holds: "" }], home: new Map([["1", 0]]), personal: [], unsure: [] } as never, [], [], new Set(), new Set());
    expect(c.create).toEqual([]);
  });
});
