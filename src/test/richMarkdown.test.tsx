import React from "react";
import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { RichMarkdown, ChatMarkdown } from "@/components/rich/RichMarkdown";
import { toggleTaskAtLine } from "@/lib/richMarkdownPlugins";

const html = (md: string, chat = false) =>
  renderToStaticMarkup(chat ? <ChatMarkdown>{md}</ChatMarkdown> : <RichMarkdown>{md}</RichMarkdown>);

describe("RichMarkdown", () => {
  it("draws a callout with its label and drops the marker", () => {
    const out = html("> [!WARNING]\n> Hot pan.");
    expect(out).toContain('data-callout="warning"');
    expect(out).toContain("Warning");
    expect(out).toContain("Hot pan.");
    expect(out).not.toContain("[!WARNING]");
  });

  it("keeps a custom callout title and maps Obsidian names", () => {
    const out = html("> [!danger] Do not eat\n> Raw kidney beans.");
    expect(out).toContain('data-callout="caution"');
    expect(out).toContain("Do not eat");
  });

  it("leaves prices as text but treats $x$ as math", () => {
    expect(html("It costs $5 and $10.")).toContain("$5 and $10");
    expect(html("Energy $E=mc^2$ here")).not.toContain("$E=mc^2$");
  });

  it("renders task boxes, read-only without a handler", () => {
    const out = html("- [x] done\n- [ ] todo");
    expect((out.match(/type="checkbox"/g) || []).length).toBe(2);
    expect(out).toContain("disabled");
  });

  it("shows raw HTML as text and blocks web images", () => {
    const out = html('<script>alert(1)</script>\n\nSee ![t](https://evil.example/x.png)');
    expect(out).not.toContain("<script>");
    expect(out).toContain("external image blocked");
  });

  it("gives code a header with Copy and a focusable scroller", () => {
    const out = html("```py\nprint(1)\n```");
    expect(out).toContain("Copy");
    expect(out).toContain('tabindex="0"');
  });
});

describe("streaming in Chat", () => {
  it("waits for a diagram's closing fence before drawing it", () => {
    const open = html("Here:\n\n```mermaid\nflowchart LR\n  A --> B", true);
    expect(open).toContain("drawing when the reply finishes");
    const closed = html("Here:\n\n```mermaid\nflowchart LR\n  A --> B\n```", true);
    expect(closed).not.toContain("drawing when the reply finishes");
    expect(closed).toContain("Drawing diagram");
  });

  it("shows display math as source until $$ closes", () => {
    const open = html("$$\nx^2 + ", true);
    expect(open).toContain("cc-math-src");
  });
});

describe("toggleTaskAtLine", () => {
  it("flips the box on that line only", () => {
    const md = "# Plan\n\n- [ ] one\n- [x] two";
    expect(toggleTaskAtLine(md, 3)).toBe("# Plan\n\n- [x] one\n- [x] two");
    expect(toggleTaskAtLine(md, 4)).toBe("# Plan\n\n- [ ] one\n- [ ] two");
    expect(toggleTaskAtLine(md, 1)).toBeNull();
  });
});
