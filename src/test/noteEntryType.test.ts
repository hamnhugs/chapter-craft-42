import { describe, it, expect } from "vitest";
import { normalizeEntryType, NOTE_ENTRY_TYPES } from "@/lib/noteMarkdown";

describe("normalizeEntryType", () => {
  it("keeps kinds the database accepts", () => {
    for (const t of NOTE_ENTRY_TYPES) expect(normalizeEntryType(t)).toBe(t);
    expect(normalizeEntryType("Concept")).toBe("concept");
  });
  it("maps the kinds the old tool description suggested", () => {
    expect(normalizeEntryType("person")).toBe("entity");
    expect(normalizeEntryType("place")).toBe("entity");
    expect(normalizeEntryType("event")).toBe("fact");
  });
  it("maps the label that failed on the phone", () => {
    expect(normalizeEntryType("Document Pointer")).toBe("fact");
    expect(normalizeEntryType("document_pointer")).toBe("fact");
  });
  it("falls back to fact", () => {
    expect(normalizeEntryType(undefined)).toBe("fact");
    expect(normalizeEntryType("")).toBe("fact");
    expect(normalizeEntryType("wibble")).toBe("fact");
    expect(normalizeEntryType("high oxalate list")).toBe("summary");
  });
  it("never passes tool or program through a plain save", () => {
    expect(normalizeEntryType("tool")).toBe("fact");
    expect(normalizeEntryType("program")).toBe("fact");
  });
});
