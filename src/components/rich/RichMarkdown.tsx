import React, { Suspense, createContext, useContext, useMemo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { safeUrlTransform, safeMarkdownComponents } from "@/lib/markdownSafety";
import { rehypeResponsiveTables, MarkdownTable } from "@/lib/responsiveTable";
import { remarkCallouts, remarkMoneyIsNotMath, rehypeTaskLines, type CalloutType } from "@/lib/richMarkdownPlugins";

// Notes the way Chat writes them: GitHub-flavoured Markdown plus callouts,
// math and diagrams, drawn to fit a phone, a half-screen tile or a desktop.
// The whole note sits in one size container (.cc-rich) so tables, code,
// formulas and diagrams each fit the space the NOTE has, not the screen.
// Model text is untrusted: no raw HTML (react-markdown shows it as text),
// web images blocked (safeUrlTransform), KaTeX trust:false, mermaid strict.
// Heavy pieces (KaTeX, mermaid) load only when a note uses them.
// Researched 2026-12-21: docs/rich-notes/README.md.

const MathView = React.lazy(() => import("./MathView"));
const MermaidView = React.lazy(() => import("./MermaidView"));

type HNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HNode[] };
const textOf = (n: HNode | undefined): string =>
  !n ? "" : n.type === "text" ? n.value || "" : (n.children || []).map(textOf).join("");
const classesOf = (n: HNode | undefined): string[] => {
  const c = n?.properties?.className;
  return Array.isArray(c) ? c.map(String) : typeof c === "string" ? c.split(/\s+/) : [];
};

const CALLOUT_LABEL: Record<CalloutType, string> = {
  note: "Note", tip: "Tip", important: "Important", warning: "Warning", caution: "Caution",
};
const CALLOUT_ICON: Record<CalloutType, string> = {
  note: "info", tip: "lightbulb", important: "priority_high", warning: "warning", caution: "report",
};

const CodeBlock: React.FC<{ code: string; lang: string }> = ({ code, lang }) => {
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked: the text is still selectable */ }
  };
  return (
    <div className="cc-code not-prose">
      <div className="cc-block-bar">
        <span>{lang || "Code"}</span>
        <button type="button" onClick={() => setWrap((w) => !w)} aria-pressed={wrap}>{wrap ? "No wrap" : "Wrap"}</button>
        <button type="button" onClick={copy}>{copied ? "Copied" : "Copy"}</button>
        <span className="sr-only" aria-live="polite">{copied ? "Copied" : ""}</span>
      </div>
      <pre
        className={wrap ? "cc-code-wrap" : undefined}
        tabIndex={0}
        role="region"
        aria-label={`${lang || "Code"} block`}
      >
        <code>{code.replace(/\n$/, "")}</code>
      </pre>
    </div>
  );
};

/** Ticking a task box asks the owner to save the note with it flipped. */
const TaskCtx = createContext<((line: number) => void) | null>(null);
const LineCtx = createContext<number | null>(null);

const TaskBox: React.FC<{ checked: boolean }> = ({ checked }) => {
  const onToggle = useContext(TaskCtx);
  const line = useContext(LineCtx);
  const live = !!onToggle && line !== null;
  return (
    <input
      type="checkbox"
      className="cc-task-box"
      checked={checked}
      disabled={!live}
      onChange={() => { if (live) onToggle!(line!); }}
      aria-label={checked ? "Done" : "Not done"}
    />
  );
};

/** In-page links (#footnotes) scroll within the note: a bare "#…" would change the app's hash route. */
function scrollToFragment(e: React.MouseEvent, href: string) {
  e.preventDefault();
  const id = decodeURIComponent(href.slice(1));
  const target = document.getElementById(id);
  if (target) {
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("cc-flash");
    setTimeout(() => target.classList.remove("cc-flash"), 1200);
  }
}

const components: Components = {
  ...safeMarkdownComponents,
  table: MarkdownTable,
  a: ({ href, children, title, node: _n, ...rest }) => {
    if (href && href.startsWith("#")) {
      return <a href={href} title={title || undefined} {...rest} onClick={(e) => scrollToFragment(e, href)}>{children}</a>;
    }
    return <a href={href} title={title || undefined} target="_blank" rel="noopener noreferrer nofollow">{children}</a>;
  },
  pre: ({ node, children }) => {
    const code = (node as HNode | undefined)?.children?.find((c) => c.type === "element" && c.tagName === "code");
    const cls = classesOf(code);
    const text = textOf(code);
    if (cls.includes("math-display")) {
      return <Suspense fallback={<pre className="cc-math-src">{text}</pre>}><MathView tex={text} display /></Suspense>;
    }
    const lang = (cls.find((c) => c.startsWith("language-")) || "").slice(9);
    if (lang === "mermaid") {
      return <Suspense fallback={<div className="cc-diagram cc-diagram-loading">Drawing diagram…</div>}><MermaidView source={text.trim()} /></Suspense>;
    }
    if (!code) return <pre>{children}</pre>;
    return <CodeBlock code={text} lang={lang} />;
  },
  code: ({ node, children, className }) => {
    if (classesOf(node as HNode).includes("math-inline")) {
      const tex = textOf(node as HNode);
      return <Suspense fallback={<code>{tex}</code>}><MathView tex={tex} /></Suspense>;
    }
    return <code className={className}>{children}</code>;
  },
  aside: ({ node, children }) => {
    const props = (node as HNode | undefined)?.properties || {};
    const kind = String(props.dataCallout || "") as CalloutType;
    if (!CALLOUT_LABEL[kind]) return <aside>{children}</aside>;
    const title = typeof props.dataCalloutTitle === "string" && props.dataCalloutTitle ? props.dataCalloutTitle : CALLOUT_LABEL[kind];
    return (
      <aside className="cc-callout" data-callout={kind} role="note" aria-label={title}>
        <p className="cc-callout-title">
          <span className="material-symbols-outlined" aria-hidden>{CALLOUT_ICON[kind]}</span>
          {title}
        </p>
        <div className="cc-callout-body">{children}</div>
      </aside>
    );
  },
  li: ({ node, children, className }) => {
    const line = Number((node as HNode | undefined)?.properties?.dataLine);
    return (
      <li className={className}>
        <LineCtx.Provider value={Number.isFinite(line) ? line : null}>{children}</LineCtx.Provider>
      </li>
    );
  },
  input: ({ type, checked }) =>
    type === "checkbox" ? <TaskBox checked={!!checked} /> : null,
};

const REMARK = [remarkGfm, remarkMath, remarkMoneyIsNotMath, remarkCallouts];
const REHYPE = [rehypeTaskLines, rehypeResponsiveTables];

export interface RichMarkdownProps {
  children: string;
  /** Given → task boxes can be ticked; called with the item's 1-based source line. */
  onToggleTask?: (line: number) => void;
  className?: string;
}

/** A note, rendered. Memoised on its text: parsing runs only when the note changes. */
export const RichMarkdown = React.memo(function RichMarkdown({ children, onToggleTask, className }: RichMarkdownProps) {
  const body = useMemo(
    () => (
      <ReactMarkdown
        urlTransform={safeUrlTransform}
        components={components}
        remarkPlugins={REMARK}
        rehypePlugins={REHYPE}
        remarkRehypeOptions={{ footnoteLabel: "Footnotes", footnoteBackLabel: "Back to the text" }}
      >
        {children}
      </ReactMarkdown>
    ),
    [children],
  );
  return (
    <TaskCtx.Provider value={onToggleTask ?? null}>
      <div className={`cc-rich${className ? ` ${className}` : ""}`}>{body}</div>
    </TaskCtx.Provider>
  );
});

export default RichMarkdown;
