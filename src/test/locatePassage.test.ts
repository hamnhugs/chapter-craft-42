import { describe, expect, it } from "vitest";
import { locateQuote, pageSearchOrder, pdfItemsText, setPendingLocate, takePendingLocate } from "@/lib/locatePassage";

describe("locateQuote", () => {
  it("finds an exact quote", () => {
    const text = "Dogs should never eat grapes or raisins, which can cause kidney failure.";
    const at = locateQuote(text, "grapes or raisins")!;
    expect(text.slice(at.start, at.end)).toBe("grapes or raisins");
    expect(at.exact).toBe(true);
  });

  it("survives line-break hyphens, spacing and curly quotes", () => {
    const text = "Xylitol is ex-\ntremely  poi- sonous to dogs — even “sugar‑free” gum.";
    const at = locateQuote(text, 'extremely poisonous to dogs - even "sugar-free" gum')!;
    expect(at).not.toBeNull();
    expect(text.slice(at.start, at.end)).toMatch(/^ex-\ntremely.*gum$/s);
  });

  it("folds ligatures", () => {
    const text = "The ﬁrst sign is vomiting.";
    const at = locateQuote(text, "The first sign is vomiting")!;
    expect(text.slice(at.start, at.end)).toBe("The ﬁrst sign is vomiting");
  });

  it("matches head and tail when the middle differs", () => {
    const text = "Onions and garlic damage red blood cells¹ and can lead to anaemia in cats and dogs alike.";
    const quote = "Onions and garlic damage red blood cells and can lead to anemia in cats and dogs alike.";
    const at = locateQuote(text, quote)!;
    expect(at.exact).toBe(false);
    expect(text.slice(at.start, at.end)).toMatch(/^Onions.*alike$/);
  });

  it("lights the part on this page when a quote starts on the previous one", () => {
    const text = "kidney damage within hours of eating them. Macadamia nuts are next.";
    const quote = "Even a handful of grapes may cause kidney damage within hours of eating them.";
    const at = locateQuote(text, quote)!;
    expect(at).not.toBeNull();
    expect(text.slice(at.start, at.end)).toContain("within hours of eating them");
  });

  it("returns null for text that is not there", () => {
    expect(locateQuote("Chocolate contains theobromine.", "avocado contains persin")).toBeNull();
  });

  it("prefers the occurrence nearest the hint", () => {
    const text = "grapes are toxic. ... much later ... grapes are toxic.";
    const second = text.lastIndexOf("grapes");
    const at = locateQuote(text, "grapes are toxic", second)!;
    expect(at.start).toBe(second);
  });
});

describe("pageSearchOrder", () => {
  it("goes outwards from the estimate, within the book", () => {
    expect(pageSearchOrder(5, 7, 3)).toEqual([5, 6, 4, 7, 3, 2]);
    expect(pageSearchOrder(0, 3, 2)).toEqual([1, 2, 3]);
  });
});

describe("pdfItemsText", () => {
  it("joins items with spaces and line ends", () => {
    expect(pdfItemsText([{ str: "poi-", hasEOL: true }, { str: "sonous" }])).toBe("poi-\nsonous ");
  });
});

describe("pending locate", () => {
  it("is taken once, for its own book", () => {
    setPendingLocate({ bookId: "b1", page: 3, quote: "grapes or raisins" });
    expect(takePendingLocate("b2")).toBeNull();
    expect(takePendingLocate("b1")?.page).toBe(3);
    expect(takePendingLocate("b1")).toBeNull();
  });
});
