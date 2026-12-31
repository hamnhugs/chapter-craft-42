// Loaded only when a note holds math: KaTeX and its stylesheet (whose fonts
// the browser fetches only for glyphs a formula uses).
import katex from "katex";
import "katex/dist/katex.min.css";

export function renderMath(tex: string, display: boolean): string {
  return katex.renderToString(tex, {
    displayMode: display,
    throwOnError: false,
    // Model text is untrusted: no \href/\url/\htmlClass/\includegraphics.
    trust: false,
    strict: "ignore",
    maxSize: 20,
    maxExpand: 500,
    output: "htmlAndMathml",
  });
}
