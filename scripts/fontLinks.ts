import fs from "fs";
import path from "path";
import type { Plugin } from "vite";

/**
 * Font links for index.html, written at build (and dev) time.
 *
 * Two things were slow about the fonts:
 *
 *  1. They were `@import`ed from index.css, so the browser could not even ask
 *     for them until the app's whole stylesheet had arrived. As <link>s in the
 *     page they are fetched alongside it.
 *
 *  2. The icon font was the complete Material Symbols set: 1.1 MB for some
 *     4,300 icons, of which the app draws a few hundred. Until it lands every
 *     icon shows as its name in text ("menu_book"). Google serves a font with
 *     only the icons named in `icon_names`, so the list is worked out here
 *     from the source: every quoted string or JSX text that is the name of a
 *     real icon (scripts/material-symbols-names.txt), plus anything written
 *     directly inside a `material-symbols-outlined` element. Over-inclusive on
 *     purpose: an extra icon costs ~300 bytes, a missing one shows as text.
 *
 * An icon name that reaches the page from outside the source (a database row,
 * a model's reply) would not be in the list. Nothing does that today; icon
 * names all come from tables in the code.
 *
 * Google quietly returns the full font when the list is too long (seen at
 * 616 names; 400 is fine), so past MAX_ICONS this asks for the full font
 * outright and says so, rather than depend on where that limit is.
 */
const MAX_ICONS = 400;
const MARKER = "<!-- fonts -->";
const TEXT_FONTS =
  "https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Space+Grotesk:wght@300;400;500;600;700&display=swap";
const ICON_FONT =
  "https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1";

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(tsx?|jsx?|css|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

/** Every icon name the source could put on screen, sorted. */
export function usedIconNames(root: string): string[] {
  const official = new Set(
    fs.readFileSync(path.join(root, "scripts/material-symbols-names.txt"), "utf8").split("\n").filter(Boolean),
  );
  const used = new Set<string>();
  const files = [...walk(path.join(root, "src")), path.join(root, "index.html")];
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    // A whole quoted string, or the whole text of an element.
    for (const m of text.matchAll(/["'`>]\s*([a-z][a-z0-9_]*)\s*(?=["'`<])/g)) {
      if (official.has(m[1])) used.add(m[1]);
    }
    // Written straight into an icon element — kept even if the names file is
    // older than the icon.
    for (const m of text.matchAll(/material-symbols-outlined[^>]*>\s*([a-z][a-z0-9_]*)\s*</g)) used.add(m[1]);
  }
  return [...used].sort();
}

export function fontLinks(): Plugin {
  let root = process.cwd();
  return {
    name: "font-links",
    configResolved(config) {
      root = config.root;
    },
    // Written in place of the marker in index.html, which sits above where
    // Vite adds the app's stylesheet. The order matters: Google's icon CSS
    // sets a font-size on `.material-symbols-outlined`, and the app's own
    // size classes must come later to win, as they did when this was an
    // @import at the top of index.css.
    transformIndexHtml: {
      order: "pre",
      handler(html) {
        if (!html.includes(MARKER)) throw new Error(`font-links: index.html has lost its ${MARKER} marker.`);
        const names = usedIconNames(root);
        let iconHref = `${ICON_FONT}&icon_names=${names.join(",")}&display=block`;
        if (names.length > MAX_ICONS) {
          console.warn(
            `font-links: ${names.length} icons in use, over ${MAX_ICONS} — loading the full 1.1 MB icon font. ` +
              `Tighten the scan in scripts/fontLinks.ts.`,
          );
          iconHref = `${ICON_FONT}&display=block`;
        }
        const tags = [
          `<link rel="preconnect" href="https://fonts.googleapis.com" />`,
          `<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />`,
          `<link rel="stylesheet" href="${TEXT_FONTS.replace(/&/g, "&amp;")}" />`,
          `<link rel="stylesheet" href="${iconHref.replace(/&/g, "&amp;")}" />`,
        ];
        return html.replace(MARKER, tags.join("\n    "));
      },
    },
  };
}
