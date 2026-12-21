import React from "react";
import { describe, it, expect, vi } from "vitest";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { findPageMentions, markdownLinksToText, parsePageHref, PageLinkContext, resolvePageBooks, type PageLinkContextValue } from "@/lib/pageLinks";
import { safeUrlTransform } from "@/lib/markdownSafety";
import { ChatMarkdown } from "@/components/rich/RichMarkdown";

const A = { id: "3fa85f64-5717-4562-b3fc-2c963f66afa6", title: "Dog Care" };
const B = { id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d", title: "Cat Care" };

const ctx = (books: typeof A[], open = vi.fn()): PageLinkContextValue => ({ books, library: [A, B], open });

describe("parsePageHref", () => {
  it("reads page, book prefix and full id", () => {
    expect(parsePageHref("page:29")).toEqual({ bookRef: null, page: 29 });
    expect(parsePageHref("page:3fa85f64:29")).toEqual({ bookRef: "3fa85f64", page: 29 });
    expect(parsePageHref(`page:${A.id}:7`)).toEqual({ bookRef: A.id, page: 7 });
    expect(parsePageHref("p: 12")).toEqual({ bookRef: null, page: 12 });
  });
  it("rejects anything else", () => {
    for (const h of ["https://x.com/page:2", "page:0", "page:abc", "javascript:alert(1)", "page:29;x", ""]) {
      expect(parsePageHref(h)).toBeNull();
    }
  });
});

describe("safeUrlTransform", () => {
  it("keeps page links on href, not on src", () => {
    expect(safeUrlTransform("page:29", "href")).toBe("page:29");
    expect(safeUrlTransform(`page:${A.id}:29`, "href")).toBe(`page:${A.id}:29`);
    expect(safeUrlTransform("page:29", "src")).toBe("");
    expect(safeUrlTransform("javascript:alert(1)", "href")).toBe("");
  });
});

describe("findPageMentions", () => {
  const pages = (t: string) => findPageMentions(t).map((m) => [t.slice(m.start, m.end), m.page]);
  it("finds the usual ways of writing a page", () => {
    expect(pages("Grapes (page 29) and Page 31.")).toEqual([["page 29", 29], ["Page 31", 31]]);
    expect(pages("see p. 12, p.40 and pg. 7")).toEqual([["p. 12", 12], ["p.40", 40], ["pg. 7", 7]]);
    expect(pages("pp. 29–31 and pages 4-6")).toEqual([["pp. 29–31", 29], ["pages 4-6", 4]]);
  });
  it("leaves look-alikes alone", () => {
    expect(pages("29 pages long")).toEqual([]);
    expect(pages("homepage 2 and webpage 3")).toEqual([]);
    expect(pages("page 3.5 and page 2b")).toEqual([]);
    expect(pages("a p 29 note")).toEqual([]);
  });
});

describe("resolvePageBooks", () => {
  it("named book wins, else the scope", () => {
    expect(resolvePageBooks({ bookRef: "9b1deb4d", page: 1 }, ctx([A]))).toEqual([B]);
    expect(resolvePageBooks({ bookRef: null, page: 1 }, ctx([A]))).toEqual([A]);
    expect(resolvePageBooks({ bookRef: "deadbeef", page: 1 }, ctx([A, B]))).toEqual([A, B]);
    expect(resolvePageBooks({ bookRef: null, page: 1 }, null)).toEqual([]);
  });
});

describe("markdownLinksToText", () => {
  it("speaks the words, not the link", () => {
    expect(markdownLinksToText('Grapes [p. 29](page:29 "toxic to dogs") hurt.')).toBe("Grapes p. 29 hurt.");
    expect(markdownLinksToText("see [docs](https://x.y/z) now")).toBe("see docs now");
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("rendered page links", () => {
  const renderWith = (md: string, value: PageLinkContextValue | null) => {
    const host = document.createElement("div");
    document.body.appendChild(host);
    act(() => { createRoot(host).render(<PageLinkContext.Provider value={value}><ChatMarkdown>{md}</ChatMarkdown></PageLinkContext.Provider>); });
    return host;
  };
  const buttons = (host: HTMLElement) => [...host.querySelectorAll("button")];
  const click = (b: Element | undefined) => act(() => { (b as HTMLButtonElement).click(); });

  it("a written link opens its page with the quote", () => {
    const open = vi.fn();
    const host = renderWith('Grapes are toxic [p. 29](page:29 "grapes and raisins").', ctx([A], open));
    const b = buttons(host);
    expect(b).toHaveLength(1);
    expect(b[0].getAttribute("aria-label")).toMatch(/open “Dog Care” there/);
    click(b[0]);
    expect(open).toHaveBeenCalledWith(A.id, 29, "grapes and raisins");
  });

  it("plain page text in a table cell becomes a link", () => {
    const open = vi.fn();
    const host = renderWith("| Food | Where |\n|---|---|\n| Onions | Page 31 |\n", ctx([A], open));
    const b = buttons(host).find((x) => /Page 31/.test(x.textContent || ""));
    click(b);
    expect(open).toHaveBeenCalledWith(A.id, 31, null);
  });

  it("a link naming another book opens that book", () => {
    const open = vi.fn();
    const host = renderWith("Cats differ [p. 4](page:9b1deb4d:4).", ctx([A], open));
    click(buttons(host)[0]);
    expect(open).toHaveBeenCalledWith(B.id, 4, null);
  });

  it("no book known: plain text, no dead link", () => {
    const host = renderWith("See page 29.", null);
    expect(buttons(host)).toHaveLength(0);
    expect(host.querySelector("a")).toBeNull();
    expect(host.textContent).toContain("See page 29.");
  });

  it("several books: asks which", () => {
    const host = renderWith("See page 29.", ctx([A, B]));
    expect(buttons(host)[0].getAttribute("aria-label")).toMatch(/choose the book/);
  });

  it("code stays code", () => {
    const host = renderWith("`page 29`", ctx([A]));
    expect(buttons(host)).toHaveLength(0);
  });
});
