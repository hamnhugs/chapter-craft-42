import React, { useEffect, useId, useState } from "react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";

// ```mermaid diagrams in notes. Mermaid (~170 KB gz) loads only when a note
// has one. securityLevel "strict": no click handlers, no HTML labels, its own
// DOMPurify pass — model text is untrusted. Size-capped and error-caught: a
// bad or hostile diagram shows its source instead (several 2026 mermaid CVEs
// were runaway loops). Colours come from the theme, so every theme matches.

const MAX_SRC = 8000;
let mermaidLoader: Promise<typeof import("mermaid")["default"]> | null = null;
const loadMermaid = () => (mermaidLoader ||= import("mermaid").then((m) => m.default));
// mermaid.render is not safe to run twice at once
let queue: Promise<unknown> = Promise.resolve();

function themeColor(varName: string, fallback: string): string {
  if (typeof document === "undefined") return fallback;
  const probe = document.createElement("span");
  probe.style.color = `hsl(var(${varName}))`;
  probe.style.display = "none";
  document.body.appendChild(probe);
  const c = getComputedStyle(probe).color;
  probe.remove();
  return c && c !== "rgba(0, 0, 0, 0)" ? c : fallback;
}

function isDark(rgb: string): boolean {
  const m = /(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)[ ,]+(\d+(?:\.\d+)?)/.exec(rgb);
  if (!m) return true;
  const [r, g, b] = m.slice(1).map(Number);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 128;
}

async function renderDiagram(id: string, src: string): Promise<string> {
  const mermaid = await loadMermaid();
  const bg = themeColor("--background", "rgb(20,20,24)");
  const fg = themeColor("--foreground", "rgb(235,235,240)");
  const primary = themeColor("--primary", "rgb(180,140,255)");
  const surface = themeColor("--surface-container-high", "rgb(40,40,48)");
  const line = themeColor("--on-surface-variant", "rgb(170,170,180)");
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: "strict",
    theme: "base",
    darkMode: isDark(bg),
    fontFamily: "inherit",
    themeVariables: {
      background: bg,
      primaryColor: surface,
      primaryTextColor: fg,
      primaryBorderColor: primary,
      secondaryColor: surface,
      tertiaryColor: bg,
      lineColor: line,
      textColor: fg,
      noteBkgColor: surface,
      noteTextColor: fg,
      fontSize: "14px",
    },
    flowchart: { useMaxWidth: true, htmlLabels: false },
    maxTextSize: MAX_SRC,
    maxEdges: 400,
  });
  const run = queue.then(() => mermaid.render(id, src));
  queue = run.catch(() => undefined);
  const { svg } = await run;
  return svg;
}

export const MermaidView: React.FC<{ source: string }> = ({ source }) => {
  const rawId = useId();
  const id = `mmd-${rawId.replace(/[^a-zA-Z0-9]/g, "")}`;
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    if (source.length > MAX_SRC) { setFailed(true); return; }
    renderDiagram(id, source)
      .then((s) => { if (alive) setSvg(s); })
      .catch(() => {
        if (alive) setFailed(true);
        // mermaid leaves its error box in the body
        document.getElementById(`d${id}`)?.remove();
      });
    return () => { alive = false; };
  }, [id, source]);

  if (failed) {
    return (
      <div className="cc-diagram cc-diagram-failed">
        <p className="cc-diagram-note">Couldn't draw this diagram — here is what it says:</p>
        <pre tabIndex={0}><code>{source}</code></pre>
      </div>
    );
  }
  if (!svg) {
    return <div className="cc-diagram cc-diagram-loading" aria-busy="true">Drawing diagram…</div>;
  }
  return (
    <figure className="cc-diagram">
      <div className="cc-diagram-art" dangerouslySetInnerHTML={{ __html: svg }} />
      <figcaption className="cc-block-bar">
        <span>Diagram</span>
        <button type="button" onClick={() => { setZoom(1); setOpen(true); }}>Expand</button>
      </figcaption>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-[min(96vw,80rem)] w-[96vw] h-[90dvh] p-3 pt-10 flex flex-col gap-2 bg-background">
          <DialogTitle className="sr-only">Diagram</DialogTitle>
          <DialogDescription className="sr-only">Pinch, scroll or use the zoom buttons to look closer.</DialogDescription>
          <div className="flex items-center gap-2 text-sm">
            <button type="button" className="cc-zoom-btn" aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}>−</button>
            <span className="tabular-nums w-12 text-center" aria-live="polite">{Math.round(zoom * 100)}%</span>
            <button type="button" className="cc-zoom-btn" aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(4, +(z + 0.25).toFixed(2)))}>+</button>
          </div>
          <div className="cc-diagram-full" tabIndex={0} role="region" aria-label="Diagram, full size">
            <div style={{ width: `${zoom * 100}%` }} dangerouslySetInnerHTML={{ __html: svg }} />
          </div>
        </DialogContent>
      </Dialog>
    </figure>
  );
};

export default MermaidView;
