import { describe, expect, it } from "vitest";
import { markdownToPlain } from "@/lib/plainText";

describe("markdownToPlain", () => {
  it("drops the marks and keeps the words", () => {
    expect(markdownToPlain("## A **bold** claim\n\nWith *some* `code` and ~~less~~ noise.")).toBe(
      "A bold claim\n\nWith some code and less noise.",
    );
  });

  it("keeps list bullets and numbers", () => {
    expect(markdownToPlain("* one\n- two\n  + nested\n1. first\n2. second")).toBe(
      "- one\n- two\n  - nested\n1. first\n2. second",
    );
  });

  it("copies a code block exactly, without the fence", () => {
    expect(markdownToPlain("Run:\n```bash\nls **/*.ts  # not bold\n```\nDone.")).toBe(
      "Run:\nls **/*.ts  # not bold\nDone.",
    );
  });

  it("keeps a link's address when it says more than the label", () => {
    expect(markdownToPlain("See [the paper](https://example.com/p) or [here](#top).")).toBe(
      "See the paper (https://example.com/p) or here.",
    );
  });

  it("leaves arithmetic and snake_case alone", () => {
    expect(markdownToPlain("2 * 3 * 4 and my_var_name stay")).toBe("2 * 3 * 4 and my_var_name stay");
  });

  it("unquotes quotes and turns rules into a gap", () => {
    expect(markdownToPlain("> quoted line\n\n---\n\nafter")).toBe("quoted line\n\nafter");
  });
});
