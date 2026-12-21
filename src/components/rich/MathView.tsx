import React, { useEffect, useState } from "react";

const MAX_TEX = 4000;
let loader: Promise<typeof import("./katexRender")> | null = null;
const load = () => (loader ||= import("./katexRender"));

/** $…$ and $$…$$ in a note, typeset by KaTeX once it has loaded. */
export const MathView: React.FC<{ tex: string; display?: boolean }> = ({ tex, display = false }) => {
  const [html, setHtml] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (tex.length > MAX_TEX) return;
    load()
      .then((m) => { if (alive) setHtml(m.renderMath(tex, display)); })
      .catch(() => { if (alive) setHtml(""); });
    return () => { alive = false; };
  }, [tex, display]);

  const fallback = display ? (
    <pre className="cc-math-src">{tex}</pre>
  ) : (
    <code>{tex}</code>
  );
  if (!html) return fallback;
  // KaTeX output with trust:false — markup KaTeX built from the TeX, no raw
  // HTML from the note.
  return display ? (
    <div
      className="cc-math-display"
      role="region"
      aria-label="Formula"
      tabIndex={0}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  ) : (
    <span className="cc-math-inline" dangerouslySetInnerHTML={{ __html: html }} />
  );
};

export default MathView;
