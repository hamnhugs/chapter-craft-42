// Small unified plugins for notes (docs/rich-notes/README.md).

type MNode = {
  type: string;
  value?: string;
  children?: MNode[];
  data?: Record<string, unknown>;
  position?: { start: { line: number; offset?: number }; end: { line: number; offset?: number } };
};

function walk(node: MNode, fn: (n: MNode, parent: MNode | null, index: number) => void, parent: MNode | null = null, index = 0) {
  fn(node, parent, index);
  const kids = node.children;
  if (kids) for (let i = 0; i < kids.length; i++) walk(kids[i], fn, node, i);
}

/**
 * remark-math reads any `$…$` as math, so "costs $5 and $10" became a
 * formula. Pandoc's rule fixes it: inline math must hug its dollars (no space
 * just inside either one) and the closing $ must not be followed by a digit.
 * Anything else goes back to plain text.
 */
export function remarkMoneyIsNotMath() {
  return (tree: MNode, file: { value?: unknown }) => {
    const src = typeof file?.value === "string" ? file.value : String(file?.value ?? "");
    walk(tree, (n, parent, i) => {
      if (n.type !== "inlineMath" || !parent?.children) return;
      const v = n.value ?? "";
      const after = n.position?.end.offset !== undefined ? src.charAt(n.position.end.offset) : "";
      if (/^\s|\s$/.test(v) || /\d/.test(after) || v.trim() === "") {
        parent.children[i] = { type: "text", value: `$${v}$` };
      }
    });
  };
}

export const CALLOUT_TYPES = ["note", "tip", "important", "warning", "caution"] as const;
export type CalloutType = (typeof CALLOUT_TYPES)[number];
const CALLOUT_ALIAS: Record<string, CalloutType> = {
  note: "note", info: "note", abstract: "note", summary: "note", todo: "note",
  tip: "tip", hint: "tip", success: "tip", check: "tip", done: "tip", example: "tip", quote: "note",
  important: "important", question: "important", faq: "important",
  warning: "warning", attention: "warning",
  caution: "caution", danger: "caution", error: "caution", failure: "caution", bug: "caution",
};

/**
 * GitHub alerts (`> [!NOTE]`) and Obsidian callouts (`> [!tip] Title`) become
 * a labelled box. The five GitHub kinds are the dialect Chat is told about;
 * Obsidian's names map onto them so pasted notes look right too. Done as a
 * remark step (no HTML, no icons from the plugin) so nothing needs sanitising.
 */
export function remarkCallouts() {
  return (tree: MNode) => {
    walk(tree, (n) => {
      if (n.type !== "blockquote") return;
      const first = n.children?.[0];
      const lead = first?.type === "paragraph" ? first.children?.[0] : undefined;
      if (!lead || lead.type !== "text" || !lead.value) return;
      const m = /^\[!([A-Za-z]+)\]([+-]?)[ \t]*([^\n]*)(?:\n|$)/.exec(lead.value);
      if (!m) return;
      const kind = CALLOUT_ALIAS[m[1].toLowerCase()];
      if (!kind) return;
      const title = m[3].trim();
      lead.value = lead.value.slice(m[0].length);
      if (!lead.value) first!.children!.shift();
      // a soft break right after the marker line
      const next = first!.children?.[0];
      if (next?.type === "break") first!.children!.shift();
      if (first!.children!.length === 0) n.children!.shift();
      n.data = {
        ...(n.data || {}),
        hName: "aside",
        hProperties: { dataCallout: kind, dataCalloutTitle: title || undefined },
      };
    });
  };
}

/** Each list item remembers its source line, so a task box can be ticked in place. */
export function rehypeTaskLines() {
  return (tree: MNode & { tagName?: string; properties?: Record<string, unknown> }) => {
    walk(tree, (n) => {
      const el = n as MNode & { tagName?: string; properties?: Record<string, unknown> };
      if (el.type === "element" && el.tagName === "li" && n.position) {
        el.properties = { ...(el.properties || {}), dataLine: String(n.position.start.line) };
      }
    });
  };
}

/** Flip the task box on a 1-based source line: "- [ ]" ↔ "- [x]". */
export function toggleTaskAtLine(md: string, line: number): string | null {
  const lines = md.split("\n");
  const i = line - 1;
  if (i < 0 || i >= lines.length) return null;
  const m = /^(\s*(?:>\s*)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(\])/.exec(lines[i]);
  if (!m) return null;
  lines[i] = lines[i].replace(m[0], `${m[1]}${m[2] === " " ? "x" : " "}${m[3]}`);
  return lines.join("\n");
}

/**
 * Marks a fenced block (code, ```mermaid, $$ math) whose closing fence has
 * not arrived yet — a Chat reply still streaming in. A diagram or formula is
 * drawn only once its block is closed, so nothing is rendered half-written.
 */
export function rehypeOpenFences() {
  return (tree: MNode, file: { value?: unknown }) => {
    const src = typeof file?.value === "string" ? file.value : String(file?.value ?? "");
    walk(tree, (n) => {
      const el = n as MNode & { tagName?: string; properties?: Record<string, unknown> };
      if (el.type !== "element" || el.tagName !== "pre" || !n.position) return;
      const { start, end } = n.position;
      if (start.offset === undefined || end.offset === undefined) return;
      const block = src.slice(start.offset, end.offset).replace(/\s+$/, "");
      const lines = block.split("\n");
      const open = /^ {0,3}(`{3,}|~{3,}|\${2,})/.exec(lines[0]);
      if (!open) return; // indented code: nothing to wait for
      const closer = new RegExp(`^ {0,3}${open[1][0] === "$" ? "\\$" : open[1][0] === "`" ? "`" : "~"}{${open[1].length},}\\s*$`);
      const closed = lines.length > 1 && closer.test(lines[lines.length - 1]);
      if (!closed) el.properties = { ...(el.properties || {}), dataOpen: "true" };
    });
  };
}
