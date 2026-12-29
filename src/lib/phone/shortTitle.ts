/** A book's title short enough for a card: no subtitle, no file ending. */
export function shortTitle(title: string): string {
  const t = String(title || "").replace(/\.(pdf|epub)$/i, "").split(/\s*[:(–—]\s*/)[0].trim() || String(title);
  return t.length > 60 ? `${t.slice(0, 57).trim()}…` : t;
}
