import { useLayoutEffect } from "react";

/**
 * State the stylesheets need to see from the top of the page, written as an
 * attribute on <html> (`data-cc-<name>`).
 *
 * The theme rooms used to ask for it with `:root:has(...)`: "is the reader
 * open anywhere", "is it raining in the sky". A `:has()` on the root element
 * makes the browser treat every change anywhere in the page as possibly
 * changing the answer, and re-style the whole document to find out. Measured
 * in Chat: all ~1,000 elements re-styled on every keystroke in the composer
 * (13 ms on a desktop). An attribute on the root says the same thing and
 * costs nothing until it actually changes.
 *
 * The elements keep their own attributes (`data-reader-bar`, `data-rain`…);
 * code that looks for those is untouched. These are mirrors for CSS only.
 */
export function setRootFlag(name: string, value: string | null): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const attr = `data-cc-${name}`;
  if (value === null) root.removeAttribute(attr);
  else if (root.getAttribute(attr) !== value) root.setAttribute(attr, value);
}

const mounted = new Map<string, number>();

/** Sets the flag while at least one of these is on the page — render it
 *  inside the element whose presence the stylesheet used to look for. */
export function RootFlag({ name }: { name: string }): null {
  useLayoutEffect(() => {
    mounted.set(name, (mounted.get(name) ?? 0) + 1);
    setRootFlag(name, "");
    return () => {
      const left = (mounted.get(name) ?? 1) - 1;
      mounted.set(name, left);
      if (left <= 0) setRootFlag(name, null);
    };
  }, [name]);
  return null;
}
