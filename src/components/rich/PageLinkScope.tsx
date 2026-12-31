import React, { useMemo } from "react";
import { useApp } from "@/context/AppContext";
import { openPassage } from "@/lib/openPassage";
import { PageLinkContext, type PageLinkContextValue } from "@/lib/pageLinks";

/**
 * Tells the page links inside it (lib/pageLinks.ts) which book(s) the text
 * is about. `bookIds` most likely first; ids not in the library are ignored.
 * One book → "p. 29" opens it; several → the link asks which; none → the
 * mention stays plain text unless the link names its book itself.
 */
export const PageLinkScope: React.FC<{ bookIds: ReadonlyArray<string | null | undefined>; children: React.ReactNode }> = ({ bookIds, children }) => {
  const { books, setActiveBook, setActiveTab } = useApp();
  const key = bookIds.filter(Boolean).join(",");
  const value = useMemo<PageLinkContextValue>(() => {
    const library = books.map((b) => ({ id: b.id, title: b.title || "Untitled" }));
    const byId = new Map(library.map((b) => [b.id, b]));
    const scoped = key ? key.split(",").map((id) => byId.get(id)).filter((b): b is { id: string; title: string } => !!b) : [];
    return {
      books: scoped,
      library,
      open: (bookId, page, quote) => openPassage({ setActiveBook, setActiveTab }, bookId, page, quote),
    };
  }, [books, key, setActiveBook, setActiveTab]);
  return <PageLinkContext.Provider value={value}>{children}</PageLinkContext.Provider>;
};

export default PageLinkScope;
