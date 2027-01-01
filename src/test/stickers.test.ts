import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { STICKERS, stickerFile } from "@/lib/expression/stickers";

describe("stickerFile", () => {
  it("finds a plain emoji", () => expect(stickerFile("🔥")).toBe("/stickers/1f525.json"));
  it("does not mind the colour mark, or its absence", () => {
    expect(stickerFile("\u2764\ufe0f")).toBe("/stickers/2764.json");
    expect(stickerFile("\u2764")).toBe("/stickers/2764.json");
  });
  it("gives every skin tone the one drawing", () => {
    for (const tone of ["\u{1f3fb}", "\u{1f3fd}", "\u{1f3ff}"]) expect(stickerFile("👍" + tone)).toBe("/stickers/1f44d.json");
  });
  it("keeps joined emoji whole", () => {
    expect(stickerFile("❤️‍🔥")).toBe("/stickers/2764_200d_1f525.json");
    expect(stickerFile("😮‍💨")).toBe("/stickers/1f62e_200d_1f4a8.json");
  });
  it("says null for what has no drawing", () => {
    for (const s of ["🧾", "", "hello", "👩‍🚀", "../secret"]) expect(stickerFile(s)).toBeNull();
  });
  it("lists exactly the files that are there", () => {
    expect(readdirSync("public/stickers").filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort()).toEqual([...STICKERS].sort());
  });
});
