import type { WordAct } from "./score";

/**
 * Finding the words that act, inside rendered Markdown.
 *
 * A rehype plugin: it runs on the parsed reply, after the Markdown has become
 * elements, so a phrase is found whether or not half of it is bold, and the
 * reply's text is only ever wrapped, never rewritten. Code, formulas, tables,
 * links and page references are left alone: those are things to read or press.
 */
type HNode = { type: string; tagName?: string; value?: string; properties?: Record<string, unknown>; children?: HNode[] };

const BLOCKS = new Set(["p", "li", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "td", "th"]);
const CLOSED = new Set(["pre", "code", "table", "a", "button", "svg", "input", "sup"]);

interface Leaf { node: HNode; parent: HNode; at: number; text: string }

/** Curly quotes, odd spaces and capitals should not stop a quote being found;
 *  every swap here is one character for one, so positions still line up. */
const soft = (s: string) => s.replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/\s/g, " ");
const norm = (s: string) => { const t = soft(s), l = t.toLowerCase(); return l.length === t.length ? l : t; };
const wordy = (c: string | undefined) => !!c && /[\p{L}\p{N}]/u.test(c);

export function findPhrase(hay: string, say: string, from = 0): number {
  const needle = norm(say);
  for (let i = hay.indexOf(needle, from); i >= 0; i = hay.indexOf(needle, i + 1)) {
    const cutStart = wordy(needle[0]) && wordy(hay[i - 1]), last = needle.length - 1;
    const cutEnd = wordy(needle[last]) && wordy(hay[i + needle.length]);
    if (!cutStart && !cutEnd) return i;
  }
  return -1;
}

function leavesOf(block: HNode, out: Leaf[] = [], start = { n: 0 }): Leaf[] {
  for (const c of block.children ?? []) {
    if (c.type === "text") { out.push({ node: c, parent: block, at: start.n, text: c.value ?? "" }); start.n += (c.value ?? "").length; }
    else if (c.type === "element" && !CLOSED.has(c.tagName ?? "") && !BLOCKS.has(c.tagName ?? "") && !/math|katex/.test(String(c.properties?.className ?? ""))) leavesOf(c, out, start);
    // Something in between that is not ours: no phrase may reach across it.
    else if (c.type === "element") { start.n += 1; }
  }
  return out;
}

const eachBlock = (n: HNode, f: (b: HNode) => void) => {
  if (n.type === "element" && CLOSED.has(n.tagName ?? "")) return;
  if (n.type === "element" && BLOCKS.has(n.tagName ?? "")) f(n);
  for (const c of n.children ?? []) eachBlock(c, f);
};

export interface StageOptions {
  words?: WordAct[];
  /** Words still arriving: wrap every word of the last blocks, so that each
   *  new one can come up on its own. */
  arriving?: boolean;
}

export function rehypeStageWords(opts: StageOptions = {}) {
  return (tree: HNode) => {
    const words = opts.words ?? [];
    if (words.length) {
      const seen = new Map<number, number>();
      eachBlock(tree, (block) => {
        const leaves = leavesOf(block);
        if (!leaves.length) return;
        const end = leaves[leaves.length - 1];
        const chars = new Array<string>(end.at + end.text.length).fill("\u0000");
        for (const l of leaves) for (let i = 0; i < l.text.length; i++) chars[l.at + i] = l.text[i];
        const hay = norm(chars.join(""));
        if (hay.length !== chars.length) return;
        const taken: { a: number; b: number; i: number }[] = [];
        words.forEach((w, i) => {
          let pos = -1, count = seen.get(i) ?? 0;
          if (count >= w.nth) return;
          while (count < w.nth) { pos = findPhrase(hay, w.say, pos + 1); if (pos < 0) break; count++; }
          seen.set(i, count);
          if (pos < 0 || count < w.nth) return;
          const a = pos, b = pos + w.say.length;
          if (taken.some((t) => a < t.b && b > t.a)) return;
          taken.push({ a, b, i });
        });
        if (!taken.length) return;
        taken.sort((x, y) => x.a - y.a);
        for (const l of leaves) {
          const cuts = taken.filter((t) => t.a < l.at + l.text.length && t.b > l.at);
          if (!cuts.length) continue;
          const bits: HNode[] = [];
          let p = 0;
          for (const t of cuts) {
            const a = Math.max(0, t.a - l.at), b = Math.min(l.text.length, t.b - l.at);
            if (a > p) bits.push({ type: "text", value: l.text.slice(p, a) });
            bits.push({ type: "element", tagName: "span", properties: { dataAct: String(t.i) }, children: [{ type: "text", value: l.text.slice(a, b) }] });
            p = b;
          }
          if (p < l.text.length) bits.push({ type: "text", value: l.text.slice(p) });
          const at = l.parent.children!.indexOf(l.node);
          l.parent.children!.splice(at, 1, ...bits);
        }
      });
    }
    if (opts.arriving) {
      const tops = (tree.children ?? []).filter((c) => c.type === "element");
      for (const top of tops.slice(-2)) wrapWords(top);
    }
  };
}

function wrapWords(n: HNode): void {
  if (n.type === "element" && CLOSED.has(n.tagName ?? "")) return;
  if (n.properties?.dataAct !== undefined) return;
  const out: HNode[] = [];
  for (const c of n.children ?? []) {
    if (c.type !== "text" || !c.value?.trim()) { wrapWords(c); out.push(c); continue; }
    for (const bit of c.value.split(/(\s+)/)) {
      if (!bit) continue;
      out.push(/^\s+$/.test(bit) ? { type: "text", value: bit } : { type: "element", tagName: "span", properties: { dataArrive: "" }, children: [{ type: "text", value: bit }] });
    }
  }
  n.children = out;
}
