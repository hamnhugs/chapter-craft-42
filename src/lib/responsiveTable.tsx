import React from "react";

// Tables in Chat that fit any screen.
//
// Wide space → a normal table (scrolls sideways inside its own box if it still
// does not fit). Narrow space (a phone, a half-screen tile) → each row becomes
// a small card of "Column: value" lines, so nothing is cut off or hidden
// off-screen — which is what wrecked a phone screen recording.
//
// The switch is a CSS container query on the table's own box (see
// .cc-table-wrap in index.css), not the screen width, so it is right in a
// side panel or split screen too. Researched 2026-12-21: docs/chat-tables.md.
//
// Every cell carries its column name in data-label (the card label). The
// table keeps explicit ARIA table roles because Safari/VoiceOver can drop
// table meaning when CSS changes a table's display.

/* ---------------- markdown tables (rehype plugin) ---------------- */

type HNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HNode[];
};

function textOf(node: HNode): string {
  if (node.type === "text") return node.value || "";
  return (node.children || []).map(textOf).join("");
}

function els(node: HNode, tag: string): HNode[] {
  const out: HNode[] = [];
  const walk = (n: HNode) => {
    for (const c of n.children || []) {
      if (c.type !== "element") continue;
      if (c.tagName === tag) out.push(c);
      // do not descend into a nested table — it labels itself
      if (c.tagName !== "table") walk(c);
    }
  };
  walk(node);
  return out;
}

const ROLE: Record<string, string> = {
  thead: "rowgroup", tbody: "rowgroup", tfoot: "rowgroup",
  tr: "row", th: "columnheader", td: "cell",
};

/** Labels each table cell with its column header and restores table roles. */
export function labelTable(table: HNode): void {
  const props = (table.properties ||= {});
  const headRows = els(table, "tr").filter((tr) => els(tr, "th").length > 0 && els(tr, "td").length === 0);
  const headers = headRows[0] ? els(headRows[0], "th").map((th) => textOf(th).trim()) : [];
  props.role = "table";
  props.dataCols = String(headers.length || Math.max(0, ...els(table, "tr").map((tr) => els(tr, "td").length)));
  for (const tag of Object.keys(ROLE)) for (const el of els(table, tag)) (el.properties ||= {}).role = ROLE[tag];
  for (const tr of els(table, "tr")) {
    els(tr, "td").forEach((td, i) => {
      if (headers[i]) (td.properties ||= {}).dataLabel = headers[i];
    });
  }
  props.dataHeaders = headers.join(", ").slice(0, 120);
}

/** rehype plugin: run labelTable on every <table> in the rendered markdown. */
export function rehypeResponsiveTables() {
  return (tree: HNode) => {
    const visit = (n: HNode) => {
      for (const c of n.children || []) {
        if (c.type === "element" && c.tagName === "table") labelTable(c);
        visit(c);
      }
    };
    visit(tree);
  };
}

/* ---------------- the box that adapts ---------------- */

/**
 * Wraps a table. The outer box is what the CSS measures (a container query
 * cannot restyle the box it measures, so the scroller sits inside it). The
 * scroller is focusable and named so keyboard users can scroll it (WCAG
 * 2.1.1). Tables with 3+ columns may stack into cards; 1–2 columns already
 * fit a phone and stay a table.
 */
export const TableBox: React.FC<{ label?: string; cols: number; children: React.ReactNode }> = ({ label, cols, children }) => (
  <div className="cc-table-wrap not-prose">
    <div
      className="cc-table-scroll"
      data-stack={cols >= 3 ? "" : undefined}
      role="region"
      aria-label={label ? `Table: ${label}` : "Table"}
      tabIndex={0}
    >
      {children}
    </div>
  </div>
);

/** react-markdown `table` override: put every markdown table in a TableBox. */
export const MarkdownTable = ({ node: _node, ...props }: React.ComponentProps<"table"> & { node?: unknown }) => {
  const p = props as Record<string, unknown>;
  return (
    <TableBox label={(p["data-headers"] as string) || undefined} cols={Number(p["data-cols"]) || 0}>
      <table {...props} className="cc-table" />
    </TableBox>
  );
};

/* ---------------- structured table blocks ---------------- */

/**
 * The same responsive table for Chat's structured blocks (table / comparison).
 * A blank first header means the first column names the row — on a phone it
 * becomes the card's title.
 */
export const DataTable: React.FC<{
  columns: string[];
  rows: React.ReactNode[][];
  title?: string;
  headerClassName?: string;
}> = ({ columns, rows, title, headerClassName = "text-on-surface-variant" }) => (
  <TableBox label={title || columns.filter(Boolean).join(", ").slice(0, 120)} cols={columns.length}>
    <table className="cc-table" role="table" data-cols={columns.length}>
      <thead role="rowgroup">
        <tr role="row">
          {columns.map((c, i) => (
            <th key={i} role="columnheader" scope="col" className={headerClassName}>{c}</th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup">
        {rows.map((row, ri) => (
          <tr key={ri} role="row">
            {columns.map((c, ci) => (
              <td key={ci} role="cell" data-label={c || undefined}>{row[ci] ?? ""}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </TableBox>
);
