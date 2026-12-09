/**
 * Markdown → the text a person wants on their clipboard.
 *
 * A reply is stored as markdown. Pasted into a message or a note, `**bold**`
 * and `## Heading` are noise, so the marks go and the words stay. What carries
 * meaning as plain text is kept: list bullets and numbers, the body of a code
 * block, and a link's address when it differs from its label.
 *
 * Deliberately a handful of line rules, not a parser: it only has to be right
 * for the prose a chat model writes, and it must never lose words.
 */
export function markdownToPlain(md: string): string {
  const out: string[] = [];
  let inFence = false;
  for (const raw of md.replace(/\r\n?/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(raw)) { inFence = !inFence; continue; }
    // Code is copied exactly as written.
    if (inFence) { out.push(raw); continue; }
    let line = raw;
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push(""); continue; } // rule
    line = line.replace(/^\s{0,3}#{1,6}\s+/, "");                   // heading
    line = line.replace(/^(\s*)(>\s?)+/, "$1");                     // quote
    line = line.replace(/^(\s*)[*+]\s+/, "$1- ");                   // bullet → "- "
    line = line.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");           // image → its alt
    line = line.replace(/\[([^\]]+)\]\(([^)\s]+)[^)]*\)/g, (_m, label: string, url: string) =>
      label === url || !/^https?:/i.test(url) ? label : `${label} (${url})`);
    line = line.replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, "$2");    // bold
    line = line.replace(/(?<![\w*])\*(?=\S)([^*]+?)(?<=\S)\*(?![\w*])/g, "$1"); // *italic*
    line = line.replace(/(?<![\w_])_(?=\S)([^_]+?)(?<=\S)_(?![\w_])/g, "$1");   // _italic_
    line = line.replace(/~~(?=\S)(.+?)(?<=\S)~~/g, "$1");           // strike
    line = line.replace(/`([^`]+)`/g, "$1");                        // inline code
    out.push(line);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/**
 * Put text on the clipboard. The async API needs a secure page and a focused
 * document; when it refuses, fall back to the old select-and-copy command,
 * which still works inside a tap handler.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through */ }
  try {
    const ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.cssText = "position:fixed;top:0;left:0;opacity:0;";
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand("copy");
    ta.remove();
    return ok;
  } catch {
    return false;
  }
}
