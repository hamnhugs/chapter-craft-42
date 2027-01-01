import { describe, expect, it } from "vitest";
import { cleanShelfName, placeBooks, planShelves, readPlan, shelvesFor, sortLibrary, type Ask, type ShelfNow } from "@/lib/librarian/sort";
import { changeForNew, changeFrom, isNothing, LIBRARIAN_FROM } from "@/lib/librarian/change";
import type { BookDocument } from "@/types/library";
import type { BookFolder } from "@/lib/bookFolders";

const book = (id: string, title: string, folderIds: string[] = []): BookDocument => ({ id, title, fileName: `${title}.pdf`, fileData: "", pageCount: 100, chapters: [], addedAt: 0, folderIds });
const shelf = (id: string, name: string, sort_index = 0): BookFolder => ({ id, user_id: "u", name, sort_index, created_at: "", updated_at: "" });
const now = (id: string, name: string, own = false, books = 1): ShelfNow => ({ id, name, books, titles: [], own });

/** A model that files each book by the first word of its title. */
const byWord = (plan: { name: string; from?: string[] }[], personal: string[] = []): Ask => async (sys, user) => {
  if (sys.startsWith("You are a professional")) return JSON.stringify({ shelves: plan, personal });
  const shelves = new Map([...user.matchAll(/^(S\d+)\. ([^—\n]+)/gm)].map((m) => [m[2].trim().split(" ")[0], m[1]]));
  return JSON.stringify(Object.fromEntries([...user.matchAll(/^(\d+)\. (\w+)/gm)].map((m) => [m[1], shelves.get(m[2]) ?? "?"])));
};
const many = (word: string, n: number, on: string[] = []) => Array.from({ length: n }, (_, i) => book(`${word}${i}`, `${word} ${i}`, on));

describe("a plan of shelves", () => {
  it("refuses names that say nothing, and the same name twice", () => {
    expect(cleanShelfName("Miscellaneous")).toBe("");
    expect(cleanShelfName("“Other Books”")).toBe("");
    expect(cleanShelfName("Otherworlds")).toBe("Otherworlds");
    expect(cleanShelfName("World History")).toBe("World History");
    const p = readPlan('```json\n{"shelves":[{"name":"Money & Investing"},{"name":"money and investing"},{"name":"General"}]}\n```', [])!;
    expect(p.shelves.map((s) => s.name)).toEqual(["Money & Investing"]);
  });
  it("carries on existing shelves, each once, and leaves personal ones alone", () => {
    const p = readPlan('{"shelves":[{"name":"History","from":["E1","E2"]},{"name":"Rome","from":["E2"]},{"name":"Cooking","from":["E9","E3"]}],"personal":["E3"]}', [now("a", "Hist.", false, 2), now("b", "Old stuff", false, 9), now("c", "For Anna")])!;
    expect(p.shelves.map((s) => s.id)).toEqual(["b", null, null]);
    expect(p.personal).toEqual(["c"]);
  });
  it("says so when the model gives nothing usable", async () => {
    await expect(planShelves(many("x", 8), [], async () => "Sure! Here are some ideas.")).rejects.toThrow(/Nothing was moved/);
  });
  it("grows slowly with the library", () => {
    expect([6, 50, 100, 600, 5000].map(shelvesFor)).toEqual([2, 6, 8, 18, 18]);
  });
});

describe("placing books", () => {
  it("asks again about books the model forgot, and never invents a place", async () => {
    let calls = 0;
    const ask: Ask = async () => { calls++; return calls === 1 ? '{"1":"S1","2":"S99"}' : '{"1":"S1","2":"?"}'; };
    const home = await placeBooks([book("a", "A"), book("b", "B"), book("c", "C")], [{ id: null, name: "One", holds: "" }], ask);
    expect([...home.keys()]).toEqual(["a", "b"]);
    expect(calls).toBe(2);
  });
  it("one batch failing does not lose the rest", async () => {
    let n = 0;
    const good = byWord([]);
    const home = await placeBooks(many("Cats", 60), [{ id: null, name: "Cats", holds: "" }], async (...a) => { if (n++ === 1) throw new Error("busy"); return good(...a); });
    expect(home.size).toBe(60);
  });
  it("is an error when the model never answers", async () => {
    await expect(placeBooks(many("x", 3), [{ id: null, name: "One", holds: "" }], async () => { throw new Error("no credit"); })).rejects.toThrow("no credit");
  });
});

describe("sorting a library", () => {
  it("folds a shelf of one into the others", async () => {
    const ask: Ask = async (sys, user, n) => {
      // Asked about the lone dog among the shelves that stay, it goes with the cats.
      if (!sys.startsWith("You are a prof") && !/S\d+\. Dogs/.test(user)) return JSON.stringify(Object.fromEntries([...user.matchAll(/^(\d+)\. /gm)].map((m) => [m[1], `S${[...user.matchAll(/^S\d+\. (\w+)/gm)].findIndex((s) => s[1] === "Cats") + 1}`])));
      return byWord([{ name: "Cats" }, { name: "Maps" }, { name: "Dogs" }])(sys, user, n);
    };
    const out = await sortLibrary([...many("Cats", 6), ...many("Maps", 5), ...many("Dogs", 1)], [], ask);
    expect(out.shelves.map((s) => s.name)).toEqual(["Cats", "Maps"]);
    expect(out.home.get("Dogs0")).toBe(0);
    expect(out.unsure).toEqual([]);
  });
  it("divides a shelf that holds too much", async () => {
    let plans = 0;
    const books = [...many("Red", 20), ...many("Blue", 20), ...many("Maps", 6)];
    const ask: Ask = async (sys, user, n) => {
      if (sys.startsWith("You are a prof")) return JSON.stringify({ shelves: plans++ ? [{ name: "Red" }, { name: "Blue" }] : [{ name: "Colours" }, { name: "Maps" }] });
      if (user.includes("Colours")) { const at = (w: string) => `S${[...user.matchAll(/^S\d+\. (\w+)/gm)].findIndex((s) => s[1] === w) + 1}`; return JSON.stringify(Object.fromEntries([...user.matchAll(/^(\d+)\. (\w+)/gm)].map((m) => [m[1], at(m[2] === "Maps" ? "Maps" : "Colours")]))); }
      return byWord([])(sys, user, n);
    };
    const out = await sortLibrary(books, [], ask);
    expect(out.shelves.map((s) => s.name).sort()).toEqual(["Blue", "Maps", "Red"]);
    for (const b of books) expect(out.shelves[out.home.get(b.id)!].name).toBe(b.title.split(" ")[0]);
  });
});

describe("what changes", () => {
  const shelves = [shelf("a", "Cat books"), shelf("b", "kitties"), shelf("c", "For Anna"), shelf("d", "My maps")];
  const books = [...many("Cats", 3, ["a"]), book("k", "Cats k", ["b", "c"]), book("h", "Cats h", ["d"]), ...many("Maps", 3)];
  it("merges, renames and retires, but not what the reader did", async () => {
    const out = await sortLibrary(books.filter((b) => b.id !== "h"), [now("a", "Cat books", false, 3), now("b", "kitties"), now("c", "For Anna"), now("d", "My maps", true)], byWord([{ name: "Cats", from: ["E1", "E2"] }, { name: "Maps" }], ["E3"]));
    let n = 0;
    const c = changeFrom(out, books, shelves, new Set(["d"]), new Set(["h"]), () => `new${n++}`);
    expect(c.retire).toEqual([{ id: "b", heir: "a" }]);
    expect(c.set.map((s) => [s.id, s.name, s.was.name])).toEqual([["a", "Cats", "Cat books"]]);
    expect(c.create.map((s) => s.name)).toEqual(["Maps"]);
    expect(c.add).toContainEqual(["k", "a"]);
    expect(c.remove).toEqual([["k", "b"]]);
    expect([...c.add, ...c.remove].some(([b]) => b === "h")).toBe(false);
  });
  it("is nothing the second time", async () => {
    const tidy = [...many("Cats", 3, ["a"]), ...many("Maps", 3, ["b"])];
    const rows = [shelf("a", "Cats", LIBRARIAN_FROM), shelf("b", "Maps", LIBRARIAN_FROM + 1)];
    const out = await sortLibrary(tidy, [now("a", "Cats"), now("b", "Maps")], byWord([{ name: "Cats", from: ["E1"] }, { name: "Maps", from: ["E2"] }]));
    expect(isNothing(changeFrom(out, tidy, rows, new Set(), new Set()))).toBe(true);
  });
  it("makes a new shelf only for three books or more", () => {
    const c = changeForNew(new Map([["x", "a"]]), [{ name: "Birds", books: ["1", "2", "3"] }, { name: "Fish", books: ["4"] }], [shelf("a", "Cats", 1004)], 20, () => "n");
    expect(c.create).toEqual([{ id: "n", name: "Birds", index: 1005 }]);
    expect(c.add).toHaveLength(4);
  });
});
