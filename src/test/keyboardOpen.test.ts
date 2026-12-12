import { describe, it, expect } from "vitest";
import { isKeyboardOpen, isTextEntry, KEYBOARD_MIN_PX } from "@/lib/keyboardOpen";

const base = { textFocused: true, touchPrimary: true, layoutHeight: 350, baselineHeight: 350 };

describe("isKeyboardOpen", () => {
  it("is closed when nothing changed", () => {
    expect(isKeyboardOpen(base)).toBe(false);
  });
  it("opens when the page shrinks by a keyboard's height (resizes-content)", () => {
    expect(isKeyboardOpen({ ...base, layoutHeight: 350 - KEYBOARD_MIN_PX })).toBe(true);
  });
  it("opens when only the visual viewport shrinks (Safari path)", () => {
    expect(isKeyboardOpen({ ...base, visualHeight: 150 })).toBe(true);
  });
  it("scales the cut-off down for a split-screen third", () => {
    const third = { ...base, layoutHeight: 260, baselineHeight: 260 };
    expect(isKeyboardOpen({ ...third, layoutHeight: 143 })).toBe(true);
    expect(isKeyboardOpen({ ...third, layoutHeight: 204 })).toBe(false);
  });
  it("ignores a toolbar sliding away", () => {
    expect(isKeyboardOpen({ ...base, layoutHeight: 294 })).toBe(false);
  });
  it("needs a focused text field", () => {
    expect(isKeyboardOpen({ ...base, textFocused: false, layoutHeight: 150 })).toBe(false);
  });
  it("never fires for mouse windows", () => {
    expect(isKeyboardOpen({ ...base, touchPrimary: false, layoutHeight: 150 })).toBe(false);
  });
  it("distrusts zero heights", () => {
    expect(isKeyboardOpen({ ...base, layoutHeight: 0 })).toBe(false);
    expect(isKeyboardOpen({ ...base, baselineHeight: 0, layoutHeight: 100 })).toBe(false);
  });
});

describe("isTextEntry", () => {
  const el = (html: string) => {
    const d = document.createElement("div");
    d.innerHTML = html;
    return d.firstElementChild;
  };
  it("counts textareas and text-like inputs", () => {
    expect(isTextEntry(el("<textarea></textarea>"))).toBe(true);
    expect(isTextEntry(el("<input>"))).toBe(true);
    expect(isTextEntry(el('<input type="search">'))).toBe(true);
  });
  it("skips buttons, checkboxes and null", () => {
    expect(isTextEntry(el('<input type="checkbox">'))).toBe(false);
    expect(isTextEntry(el("<button></button>"))).toBe(false);
    expect(isTextEntry(null)).toBe(false);
  });
});
