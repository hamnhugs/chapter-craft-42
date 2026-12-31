import { describe, it, expect } from "vitest";
import { sourceOffset, spokenPages } from "@/lib/spokenPages";
import { buildReadChunks, tokenizeWords } from "@/lib/readAlong";

const say = (s: string) => spokenPages(s).text;

describe("page numbers as people say them", () => {
  it.each([
    ["See P.1 for more", "See page 1 for more"], ["See p. 1.", "See page 1."], ["(p.23)", "(page 23)"], ["pg. 4 and pg 5", "page 4 and page 5"],
    ["pp. 29–31", "pages 29 to 31"], ["pp. 101-3", "pages 101 to 103"], ["p. 3-5", "pages 3 to 5"], ["pp. 3 and 5", "pages 3 and 5"],
    ["Page 3–5", "Page 3 to 5"], ["p. xii", "page 12"], ["pp. iv–ix", "pages 4 to 9"], ["Chapter 2, p. 40, p. 41", "Chapter 2, page 40, page 41"],
  ])("%s → %s", (a, b) => expect(say(a)).toBe(b));

  it.each(["the p53 gene", "p. 0.05", "p < 0.05", "at 5 p.m. 3 people", "Philip. 3 more", "page 12", "stop. 1 more", "p. mix", "p. civil", "John P. Smith", "page 3-c"])(
    "left alone: %s", (s) => expect(say(s)).toBe(s));

  it("leads back to the place on the page", () => {
    const src = "On pp. 29–31 frogs sing, p. 40 too.";
    const { text, edits } = spokenPages(src);
    for (const w of ["On", "29", "31", "frogs", "sing", "40", "too"]) expect(sourceOffset(edits, text.indexOf(w))).toBe(src.indexOf(w));
    expect(sourceOffset(edits, text.indexOf("pages"))).toBe(src.indexOf("pp."));
  });

  it("the reader never parts p. from its number, and offsets still hold", () => {
    const src = "The whole long argument about the frogs is set out on p. 23 and it goes on for quite some time after that.";
    const chunks = buildReadChunks(src, tokenizeWords(src));
    expect(chunks.map((c) => c.text).join(" ")).toContain("on page 23 and");
    for (let max = 20; max < 90; max++) for (const c of buildReadChunks(src, tokenizeWords(src), 0, max, max)) expect(c.text).not.toMatch(/\bp\.$/);
    const c = chunks.find((x) => x.text.includes("page 23"))!;
    expect(c.offset + sourceOffset(c.edits!, c.text.indexOf("goes"))).toBe(src.indexOf("goes"));
  });
});
