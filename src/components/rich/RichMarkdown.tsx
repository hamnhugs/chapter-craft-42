import React, { Suspense, createContext, useContext, useEffect, useMemo, useState } from "react";
import type { Token } from "./highlight";
import ReactMarkdown, { type Components, type Options } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { safeUrlTransform, safeMarkdownComponents } from "@/lib/markdownSafety";
import { rehypeResponsiveTables, MarkdownTable } from "@/lib/responsiveTable";
import { remarkCallouts, remarkMoneyIsNotMath, rehypeTaskLines, rehypeOpenFences, type CalloutType } from "@/lib/richMarkdownPlugins";
import { PageLinkContext, parsePageHref, remarkPageMentions, resolvePageBooks } from "@/lib/pageLinks";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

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

let highlightMod: Promise<typeof import("./highlight")> | null = null;
const loadHighlight = () => (highlightMod ||= import("./highlight"));

/** Colours a known language once Shiki has loaded; plain text until then (and on any failure). */
function useTokens(code: string, lang: string, live: boolean): Token[][] | null {
  const [tokens, setTokens] = useState<Token[][] | null>(null);
  useEffect(() => {
    let alive = true;
    setTokens(null);
    if (!live || !lang) return;
    loadHighlight()
      .then(async (m) => {
        const name = m.langOf(lang);
        if (!name || code.length > m.MAX_HIGHLIGHT) return;
        const t = await m.tokenize(code, name);
        if (alive) setTokens(t);
      })
      .catch(() => { /* stay plain */ });
    return () => { alive = false; };
  }, [code, lang, live]);
  return tokens;
}

const CodeBlock: React.FC<{ code: string; lang: string; streaming?: boolean }> = ({ code, lang, streaming = false }) => {
  const [wrap, setWrap] = useState(false);
  const [copied, setCopied] = useState(false);
  const body = code.replace(/\n$/, "");
  const tokens = useTokens(body, lang, !streaming);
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
        <code>
          {tokens
            ? tokens.map((line, i) => (
                <React.Fragment key={i}>
                  {i > 0 && "\n"}
                  {line.map((t, j) => (
                    <span
                      key={j}
                      style={{
                        color: t.color,
                        fontStyle: t.fontStyle && t.fontStyle & 1 ? "italic" : undefined,
                        fontWeight: t.fontStyle && t.fontStyle & 2 ? 600 : undefined,
                      }}
                    >
                      {t.content}
                    </span>
                  ))}
                </React.Fragment>
              ))
            : body}
        </code>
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

/**
 * "p. 29" that opens the book there (lib/pageLinks.ts). The link's quoted
 * words ride along so the reader can find the exact spot. No book known →
 * plain text; several possible → a small menu asks which.
 */
const PageLink: React.FC<{ href: string; title?: string | null; children: React.ReactNode }> = ({ href, title, children }) => {
  const ctx = useContext(PageLinkContext);
  const target = parsePageHref(href);
  if (!target || !ctx) return <>{children}</>;
  const books = resolvePageBooks(target, ctx);
  if (books.length === 0) return <>{children}</>;
  const quote = title && title.trim() ? title.trim() : null;
  const go = (bookId: string) => ctx.open(bookId, target.page, quote);
  const icon = <span className="material-symbols-outlined cc-page-link-icon" aria-hidden>menu_book</span>;
  if (books.length === 1) {
    const b = books[0];
    return (
      <button
        type="button"
        className="cc-page-link"
        onClick={() => go(b.id)}
        title={quote ? `Open “${b.title}” here: “${quote}”` : `Open “${b.title}” at page ${target.page}`}
        aria-label={`${typeof children === "string" ? children : `Page ${target.page}`} — open “${b.title}” there`}
      >
        {icon}{children}
      </button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="cc-page-link" aria-label={`Page ${target.page} — choose the book`}>
          {icon}{children}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-w-[min(20rem,90vw)]">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Page {target.page} of which book?</DropdownMenuLabel>
        {books.slice(0, 12).map((b) => (
          <DropdownMenuItem key={b.id} onSelect={() => go(b.id)} className="truncate">{b.title}</DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const components: Components = {
  ...safeMarkdownComponents,
  table: MarkdownTable,
  a: ({ href, children, title, node: _n, ...rest }) => {
    if (href && parsePageHref(href)) return <PageLink href={href} title={title}>{children}</PageLink>;
    if (href && href.startsWith("#")) {
      return <a href={href} title={title || undefined} {...rest} onClick={(e) => scrollToFragment(e, href)}>{children}</a>;
    }
    return <a href={href} title={title || undefined} target="_blank" rel="noopener noreferrer nofollow">{children}</a>;
  },
  pre: ({ node, children }) => {
    const code = (node as HNode | undefined)?.children?.find((c) => c.type === "element" && c.tagName === "code");
    const cls = classesOf(code);
    const text = textOf(code);
    // still streaming in: show the source until the block closes
    const open = (node as HNode | undefined)?.properties?.dataOpen === "true";
    if (cls.includes("math-display")) {
      if (open) return <pre className="cc-math-src">{text}</pre>;
      return <Suspense fallback={<pre className="cc-math-src">{text}</pre>}><MathView tex={text} display /></Suspense>;
    }
    const lang = (cls.find((c) => c.startsWith("language-")) || "").slice(9);
    if (lang === "mermaid" && open) return <CodeBlock code={text} lang="mermaid · drawing when the reply finishes" streaming />;
    if (lang === "mermaid") {
      return <Suspense fallback={<div className="cc-diagram cc-diagram-loading">Drawing diagram…</div>}><MermaidView source={text.trim()} /></Suspense>;
    }
    if (!code) return <pre>{children}</pre>;
    return <CodeBlock code={text} lang={lang} streaming={open} />;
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

const REMARK = [remarkGfm, remarkMath, remarkMoneyIsNotMath, remarkCallouts, remarkPageMentions];
const REHYPE = [rehypeOpenFences, rehypeTaskLines, rehypeResponsiveTables];

/**
 * Chat's markdown: the same renderer as notes, in a compact size that
 * inherits the bubble's text. No size container on the root (a contained box
 * inside a shrink-to-fit bubble collapses — docs/chat-tables.md); tables
 * carry their own.
 */
export const ChatMarkdown = React.memo(function ChatMarkdown({ children }: { children: string }) {
  return <RichMarkdown className="cc-rich-chat">{children}</RichMarkdown>;
});

export interface RichMarkdownProps {
  children: string;
  /** Given → task boxes can be ticked; called with the item's 1-based source line. */
  onToggleTask?: (line: number) => void;
  className?: string;
  /** Chat's staged words (components/expression). Keep both stable: a new
   *  array is a new parse. */
  extraRehype?: Options["rehypePlugins"];
  extraComponents?: Components;
}

/** A note, rendered. Memoised on its text: parsing runs only when the note changes. */
export const RichMarkdown = React.memo(function RichMarkdown({ children, onToggleTask, className, extraRehype, extraComponents }: RichMarkdownProps) {
  const parts = useMemo(() => (extraComponents ? { ...components, ...extraComponents } : components), [extraComponents]);
  const rehype = useMemo(() => (extraRehype ? [...REHYPE, ...extraRehype] : REHYPE), [extraRehype]);
  const body = useMemo(
    () => (
      <ReactMarkdown
        urlTransform={safeUrlTransform}
        components={parts}
        remarkPlugins={REMARK}
        rehypePlugins={rehype}
        remarkRehypeOptions={{ footnoteLabel: "Footnotes", footnoteBackLabel: "Back to the text" }}
      >
        {children}
      </ReactMarkdown>
    ),
    [children, parts, rehype],
  );
  return (
    <TaskCtx.Provider value={onToggleTask ?? null}>
      <div className={`cc-rich${className ? ` ${className}` : ""}`}>{body}</div>
    </TaskCtx.Provider>
  );
});

export default RichMarkdown;
