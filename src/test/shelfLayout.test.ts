import { describe, expect, it } from "vitest";
import { coast, landOn, layoutShelf, rowsFor, springEasing, springStep, type ShelfBook } from "@/lib/shelfLayout";

const books = (n: number): ShelfBook[] => Array.from({ length: n }, (_, i) => ({ id: `b${i}`, pages: 80 + ((i * 137) % 900), seed: i * 7919 }));
const widthOf = (row: { w: number; face: boolean }[]) => row.reduce((n, b) => n + b.w + (b.face ? 7 : 2), 0);

describe("standing books on a bookcase", () => {
  it("shows every cover when they all fit", () => {
    const rows = layoutShelf(books(3), 400, 2, 110);
    expect(rows.flat().map((b) => b.face)).toEqual([true, true, true]);
    expect(rows.map((r) => r.length)).toEqual([2, 1]);
    expect(layoutShelf(books(8), 400, 3, 110).map((r) => r.length)).toEqual([3, 3, 2]);
  });
  it("turns books side-on to fit them all, and never drops one that could fit", () => {
    const flat = layoutShelf(books(16), 380, 2, 110).flat();
    expect(new Set(flat.map((b) => b.id)).size).toBe(16);
    expect(flat.some((b) => b.face)).toBe(true);
    expect(flat.some((b) => !b.face)).toBe(true);
  });
  it("never runs off the end of a plank, at any size", () => {
    for (const n of [1, 2, 5, 9, 20, 300]) for (const w of [180, 240, 420]) for (const r of [1, 2, 3]) {
      const rows = layoutShelf(books(n), w, r, 104);
      expect(rows).toHaveLength(r);
      for (const row of rows) expect(widthOf(row)).toBeLessThanOrEqual(w + 7);
      const ids = rows.flat().map((b) => b.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
  it("has nothing to say about an empty shelf or one not measured yet", () => {
    expect(layoutShelf([], 300, 2, 100)).toEqual([[], []]);
    expect(layoutShelf(books(3), 0, 2, 100).flat()).toEqual([]);
  });
  it("gives a short window one plank and a tall one three", () => {
    expect([90, 250, 420, 900].map(rowsFor)).toEqual([1, 2, 3, 3]);
  });
});

describe("motion", () => {
  it("settles on the mark, even when frames are dropped", () => {
    for (const dt of [1 / 120, 1 / 60, 0.3]) {
      let s = { x: 0, v: 2000 };
      for (let i = 0; i < 400; i++) s = springStep(s.x, s.v, 300, { response: 0.4, damping: 0.85 }, dt);
      expect(s.x).toBeCloseTo(300, 1);
    }
  });
  it("draws an easing that starts at 0, passes 1 a little, and ends at 1", () => {
    const pts = springEasing(0.72).slice(7, -1).split(", ").map(Number);
    expect(pts[0]).toBe(0);
    expect(pts.at(-1)).toBe(1);
    expect(Math.max(...pts)).toBeGreaterThan(1.01);
    expect(Math.max(...pts)).toBeLessThan(1.1);
  });
  it("a throw skips shelves, a flick moves one, a nudge returns", () => {
    expect(coast(1000)).toBeCloseTo(249, 0);
    expect(landOn(310, 2600, 300, 1, 9)).toBe(3);
    expect(landOn(320, 320, 300, 1, 9)).toBe(2);
    expect(landOn(330, 40, 300, 1, 9)).toBe(1);
    expect(landOn(-50, -4000, 300, 0, 9)).toBe(0);
  });
});
