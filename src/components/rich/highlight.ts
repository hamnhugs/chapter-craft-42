// Code colours for notes and Chat, loaded only when a code block shows up:
// Shiki's core with the JavaScript regex engine (no WASM) and one grammar per
// language, fetched on first use. The theme is CSS variables, so the colours
// come from the app theme (index.css, "Rich notes"). Output is tokens, drawn
// as React text — no HTML string from the highlighter reaches the page.
import { createHighlighterCore, createCssVariablesTheme, type HighlighterCore } from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

const LOADERS: Record<string, () => Promise<unknown>> = {
  python: () => import("shiki/langs/python.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  bash: () => import("shiki/langs/bash.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
};
const ALIAS: Record<string, string> = {
  py: "python", python3: "python", js: "javascript", mjs: "javascript", ts: "typescript",
  sh: "bash", shell: "bash", zsh: "bash", console: "bash", yml: "yaml", md: "markdown",
};
export const MAX_HIGHLIGHT = 20_000;

export function langOf(raw: string): string | null {
  const l = raw.toLowerCase().trim();
  const name = ALIAS[l] || l;
  return LOADERS[name] ? name : null;
}

const theme = createCssVariablesTheme({ name: "cc", variablePrefix: "--shiki-", fontStyle: true });
let core: Promise<HighlighterCore> | null = null;
const loaded = new Map<string, Promise<void>>();

async function highlighter(lang: string): Promise<HighlighterCore> {
  core ||= createHighlighterCore({ themes: [theme], langs: [], engine: createJavaScriptRegexEngine() });
  const hl = await core;
  if (!loaded.has(lang)) {
    loaded.set(lang, LOADERS[lang]().then((m) => hl.loadLanguage((m as { default: never }).default)));
  }
  await loaded.get(lang);
  return hl;
}

export type Token = { content: string; color?: string; fontStyle?: number };

export async function tokenize(code: string, lang: string): Promise<Token[][]> {
  const hl = await highlighter(lang);
  return hl.codeToTokens(code, { lang, theme: "cc" }).tokens.map((line) =>
    line.map((t) => ({ content: t.content, color: t.color, fontStyle: t.fontStyle })),
  );
}
