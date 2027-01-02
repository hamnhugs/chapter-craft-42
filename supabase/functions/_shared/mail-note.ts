// A mail's words, made into a note's. Pure, so it is tested without a server.

/** The bare address in "Name <me@example.com>". Null when it isn't one. */
export function senderOf(from: unknown): string | null {
  const s = String(from ?? "").trim();
  const inner = /<([^<>]*)>\s*$/.exec(s)?.[1] ?? s;
  const a = inner.trim().toLowerCase();
  return /^[^@\s<>",;]+@[^@\s<>",;]+\.[^@\s<>",;]+$/.test(a) ? a : null;
}

/** The subject without the secret code: the code never lands in a note. */
export function titleOf(subject: unknown, code: string): string {
  let s = String(subject ?? "").replace(/\s+/g, " ");
  const c = code.trim().toLowerCase();
  for (let i = c ? s.toLowerCase().indexOf(c) : -1; i >= 0; i = s.toLowerCase().indexOf(c)) s = `${s.slice(0, i)} ${s.slice(i + c.length)}`;
  return s.replace(/^\s*(?:(?:re|fwd?|aw|tr)\s*:\s*)+/i, "").replace(/\[\s*\]|\(\s*\)/g, " ").replace(/\s+/g, " ").replace(/^[\s:,;|–—-]+|[\s:,;|–—-]+$/g, "").trim().slice(0, 200);
}

/** The body as it was typed: without the signature, the quoted mail below it,
 *  invisible characters, or the code. */
export function wordsOf(body: unknown, code: string): string {
  // deno-lint-ignore no-control-regex
  let t = String(body ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "");
  t = t.split(/\n-- ?\n/)[0];
  t = t.replace(/\n+On [^\n]{6,200}(?:\n[^\n]{0,120})? wrote:\s*\n(?:\s*>[^\n]*(?:\n|$)|\s*\n)*\s*$/, "\n");
  const c = code.trim();
  if (c) t = t.replace(new RegExp(c.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "");
  return t.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, 60_000);
}
