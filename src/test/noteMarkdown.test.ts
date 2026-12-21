import { describe, it, expect } from "vitest";
import { applyNoteEdits, lazyRewriteReason, repairNoteMarkdown, noteOutline, noteFeatures } from "@/lib/noteMarkdown";

describe("applyNoteEdits", () => {
  const note = "# Plan\n\n| Day | Task |\n|---|---|\n| Mon | Read ch. 1 |\n| Tue | Read ch. 2 |\n";

  it("replaces an exact, unique match", () => {
    const r = applyNoteEdits(note, [{ old_str: "| Tue | Read ch. 2 |", new_str: "| Tue | Read ch. 2 |\n| Wed | Read ch. 3 |" }]);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.content).toContain("| Wed | Read ch. 3 |");
  });

  it("refuses an ambiguous match and changes nothing", () => {
    const r = applyNoteEdits(note, [{ old_str: "Read ch.", new_str: "Skim ch." }]);
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.error).toMatch(/matches 2 places/);
  });

  it("refuses a missing match", () => {
    const r = applyNoteEdits(note, [{ old_str: "Fri", new_str: "Sat" }]);
    expect(r.ok).toBe(false);
  });

  it("is all or none across several edits", () => {
    const r = applyNoteEdits(note, [{ old_str: "# Plan", new_str: "# Week plan" }, { old_str: "nope", new_str: "x" }]);
    expect(r.ok).toBe(false);
  });

  it("treats $ in new_str literally", () => {
    const r = applyNoteEdits("price: X", [{ old_str: "X", new_str: "$$5$&" }]);
    expect(r.ok && r.content).toBe("price: $$5$&");
  });
});

describe("lazyRewriteReason", () => {
  const long = "A long note. ".repeat(80);
  it("refuses a placeholder", () => {
    expect(lazyRewriteReason(long, "# Title\n\n(rest of the note unchanged)")).toMatch(/placeholder/);
  });
  it("refuses a big shrink of a long note", () => {
    expect(lazyRewriteReason(long, "short")).toMatch(/refused/);
  });
  it("allows a full rewrite of similar length", () => {
    expect(lazyRewriteReason(long, long.replace("A long", "One long"))).toBeNull();
  });
  it("allows shrinking a short note", () => {
    expect(lazyRewriteReason("tiny note text", "tiny")).toBeNull();
  });
});

describe("repairNoteMarkdown", () => {
  it("adds blank lines around a table glued to a paragraph", () => {
    const { text, fixes } = repairNoteMarkdown("Here:\n| a | b |\n|---|---|\n| 1 | 2 |\nAfter.");
    expect(text).toBe("Here:\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nAfter.");
    expect(fixes).toContain("blank line before a table");
  });

  it("pads a short row and folds an extra cell", () => {
    const { text } = repairNoteMarkdown("| a | b | c |\n|---|---|---|\n| 1 | 2 |\n| 1 | 2 | 3 | 4 |");
    const rows = text.split("\n");
    expect(rows[2].split("|").length).toBe(5);
    expect(rows[3]).toContain("\\|");
  });

  it("closes an unclosed code fence", () => {
    const { text, fixes } = repairNoteMarkdown("```py\nprint(1)");
    expect(text.endsWith("```")).toBe(true);
    expect(fixes).toContain("a code block that was never closed");
  });

  it("leaves pipes inside code alone", () => {
    const src = "```sh\na | b\n```";
    expect(repairNoteMarkdown(src).text).toBe(src);
  });

  it("leaves clean markdown untouched", () => {
    const src = "# T\n\n> [!TIP]\n> Read daily.\n\n- [ ] one\n- [x] two\n";
    const r = repairNoteMarkdown(src);
    expect(r.text).toBe(src);
    expect(r.fixes).toEqual([]);
  });
});

describe("noteOutline / noteFeatures", () => {
  it("lists headings outside code", () => {
    expect(noteOutline("# A\n```\n# not\n```\n## B")).toEqual(["A", "  B"]);
  });
  it("spots math and mermaid", () => {
    expect(noteFeatures("Energy $E=mc^2$ here").math).toBe(true);
    expect(noteFeatures("It costs $5 and $10").math).toBe(false);
    expect(noteFeatures("```mermaid\nflowchart LR\n```").mermaid).toBe(true);
  });
});

import { fallbackHook } from "@/lib/notesIndex";
describe("fallbackHook on rich notes", () => {
  it("reads a table note as words", () => {
    const h = fallbackHook("| Book | Pages |\n|---|---|\n| Dune | 412 |");
    expect(h).not.toMatch(/\||---/);
    expect(h).toContain("Dune");
  });
  it("drops callout markers, code and task boxes", () => {
    const h = fallbackHook("> [!TIP]\n> Read before bed.\n\n```py\nx=1\n```\n- [ ] buy book");
    expect(h).not.toMatch(/\[!|```|\[ \]/);
    expect(h).toContain("Read before bed.");
  });
});

describe("fallbackHook skips a diagram", () => {
  it("reads past a mermaid block", () => {
    expect(fallbackHook("```mermaid\nflowchart LR\n  A --> B\n```\n\nThe Stoic test, step by step.")).toBe("The Stoic test, step by step.");
  });
});

import { saveNoteSnapshot, noteSnapshotFor, clearNoteSnapshot } from "@/lib/noteMarkdown";
describe("note undo snapshots", () => {
  it("offers undo only while the note reads as Chat left it", () => {
    saveNoteSnapshot("n1", "old text", "new text");
    expect(noteSnapshotFor("n1", "new text")?.before).toBe("old text");
    expect(noteSnapshotFor("n1", "new text, then edited by hand")).toBeNull();
    clearNoteSnapshot("n1");
    expect(noteSnapshotFor("n1", "new text")).toBeNull();
  });
  it("keeps nothing for a no-op change", () => {
    saveNoteSnapshot("n2", "same", "same");
    expect(noteSnapshotFor("n2", "same")).toBeNull();
  });
});
