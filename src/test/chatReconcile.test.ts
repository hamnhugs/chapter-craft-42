import { describe, expect, it } from "vitest";
import { CHECK_LIMIT, dropMissing, idsToCheck, underneath } from "@/lib/chatReconcile";

const m = (id: string, displayOnly = false) => ({ id, displayOnly });
const ids = (x: { id: string }[]) => x.map((y) => y.id);

describe("dropMissing", () => {
  it("a clear elsewhere takes everything before it, cards and unchecked history too", () => {
    const all = [m("very-old"), m("a"), m("a-artifact-0"), m("inject-1", true), m("b"), m("unsaved"), m("c")];
    const r = dropMissing(all, ["a", "b", "c"], new Set(["c"]));
    expect(r.cleared).toBe(true); expect(ids(r.messages)).toEqual(["unsaved", "c"]);
  });
  it("one message taken back takes only itself", () => {
    const r = dropMissing([m("a"), m("b"), m("c")], ["a", "b", "c"], new Set(["a", "c"]));
    expect(r.cleared).toBe(false); expect(ids(r.messages)).toEqual(["a", "c"]);
  });
  it("changes nothing when all are there", () => {
    const all = [m("a"), m("card", true)];
    expect(dropMissing(all, ["a"], new Set(["a"])).messages).toBe(all);
  });
});

it("asks only about messages known to be saved, newest ones, oldest first", () => {
  const all = Array.from({ length: CHECK_LIMIT + 5 }, (_, i) => m(`${i}`));
  const asked = idsToCheck([...all, m("unsaved")], new Set(ids(all)));
  expect([asked.length, asked[0], asked.at(-1)]).toEqual([CHECK_LIMIT, "5", `${CHECK_LIMIT + 4}`]);
});

it("history goes under what was said while it loaded, without doubles", () => {
  expect(ids(underneath([m("a"), m("b")], [m("b"), m("c")]))).toEqual(["a", "b", "c"]);
});
