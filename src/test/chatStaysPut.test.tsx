// The worm and the whole chat once slid out of sight when a reply landed.
// jsdom has no layout, so this guards the three things that stop it; the real
// picture is docs/hands-free-return/drive.mjs.
import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { NoteDate } from "@/components/NoteDate";

const panel = fs.readFileSync("src/components/ChatPanel.tsx", "utf8");

describe("Chat stays put", () => {
  it("scrolls its own transcript, never the boxes around it", () => {
    expect(panel).not.toMatch(/\.scrollIntoView\(/);
  });
  it("cannot be scrolled out of its box, even by code", () => {
    expect(panel).toMatch(/ref=\{messagesBoxRef\} className="[^"]*\boverflow-clip\b[^"]*"/);
  });
  it("holds on to whatever is positioned inside a message", () => {
    expect(panel).toMatch(/className="cc-counsel-log [^"]*\brelative\b/);
  });
  it("a date's hidden label stays with the date", () => {
    expect(renderToStaticMarkup(<NoteDate at="2026-12-28T10:00:00Z" className="block" />)).toMatch(/<time[^>]*class="relative block"/);
  });
});
