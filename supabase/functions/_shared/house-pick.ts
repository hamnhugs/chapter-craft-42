// Which free models the background jobs use, and what a refusal means. Only
// arithmetic and reading: no network and no Deno, so the app's tests run it
// (src/test/backgroundJobs.test.ts).

export type HouseProvider = "openrouter" | "gemini" | "nvidia";
/** The order they are asked in. */
export const PROVIDERS: readonly HouseProvider[] = ["openrouter", "gemini", "nvidia"];

export interface Candidate { provider: HouseProvider; model: string; label: string; score: number | null; vision: boolean }

const MIN_CONTEXT = 32_000;
/** OpenRouter's own "any free model": the last one asked there. */
export const ANY_FREE = "openrouter/free";
/** How many OpenRouter models are kept, and how many of them must see. */
export const KEEP = 6;
const KEEP_SEEING = 2;

/** The one rule no setting changes: a background job is never billed. On
 *  OpenRouter only a ":free" id or its free router is ever sent. */
export const isFree = (provider: HouseProvider, model: string): boolean =>
  provider !== "openrouter" || model === ANY_FREE || /^[a-z0-9~][\w.-]*\/[\w.-]+:free$/i.test(model);

/* eslint-disable @typescript-eslint/no-explicit-any */
// deno-lint-ignore-file no-explicit-any

/** OpenRouter's public list, down to the free models that can do this work,
 *  best first by Artificial Analysis' intelligence score. */
export function openrouterCandidates(rows: any[], now = Date.now()): Candidate[] {
  const out: Candidate[] = [];
  for (const m of rows) {
    const id = String(m?.id || "");
    if (!/:free$/i.test(id) || !isFree("openrouter", id)) continue;
    if (Number(m.pricing?.prompt) !== 0 || Number(m.pricing?.completion) !== 0) continue;
    if (Number(m.context_length) < MIN_CONTEXT) continue;
    const outputs: string[] = m.architecture?.output_modalities ?? ["text"];
    if (!outputs.includes("text") || outputs.includes("image")) continue;
    if (Array.isArray(m.endpoints) && !m.endpoints.includes("/api/v1/chat/completions")) continue;
    if (/guard|safety|embed|moderation/i.test(id)) continue;
    // Switched off within three days: not worth choosing.
    if (m.expiration_date && Date.parse(m.expiration_date) < now + 3 * 86_400_000) continue;
    const score = m.benchmarks?.artificial_analysis?.intelligence_index;
    out.push({
      provider: "openrouter", model: id, label: String(m.name || id).replace(/\s*\(free\)\s*$/i, ""),
      score: typeof score === "number" ? score : null, vision: !!m.architecture?.input_modalities?.includes("image"),
    });
  }
  return out.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
}

/** Gemini's own list → its free kind: Flash and Flash-Lite, newest first.
 *  Pro has had no free tier since 2026. */
export function geminiCandidates(rows: any[]): Candidate[] {
  const found: (Candidate & { v: number; lite: boolean })[] = [];
  for (const m of rows) {
    const id = String(m?.name || "").replace(/^models\//, "");
    const hit = /^gemini-(\d+(?:\.\d+)?)-flash(-lite)?(?:-preview)?$/.exec(id);
    if (!hit) continue;
    if (Array.isArray(m.supportedGenerationMethods) && !m.supportedGenerationMethods.includes("generateContent")) continue;
    found.push({ provider: "gemini", model: id, label: String(m.displayName || id), score: null, vision: true, v: Number(hit[1]), lite: !!hit[2] });
  }
  return found.sort((a, b) => b.v - a.v || Number(a.lite) - Number(b.lite)).slice(0, 4).map(({ v: _v, lite: _l, ...c }) => c);
}

/** NVIDIA lists everything it serves, without scores, so these are asked for
 *  by name, and only the ones it still serves are kept. */
const NVIDIA_GOOD: [string, string, boolean][] = [
  ["deepseek-ai/deepseek-v4-flash", "DeepSeek V4 Flash", false],
  ["moonshotai/kimi-k2.6", "Kimi K2.6", true],
  ["nvidia/nemotron-3-super-120b-a12b", "Nemotron 3 Super 120B", false],
  ["meta/llama-3.3-70b-instruct", "Llama 3.3 70B", false],
];
export function nvidiaCandidates(rows: any[]): Candidate[] {
  const ids = new Set(rows.map((m) => String(m?.id || "")));
  return NVIDIA_GOOD.filter(([id]) => ids.has(id)).map(([model, label, vision]) => ({ provider: "nvidia", model, label, score: null, vision }));
}

/** What the picker is asked. It sees names, scores and sizes, nothing else. */
export function pickPrompt(list: Candidate[]): { system: string; user: string } {
  return {
    system:
      "You choose language models for quiet background jobs in a reading app: finding chapters, one-line summaries, tags, short JSON answers. " +
      "What matters, in order: follows instructions exactly, answers in clean JSON when told to, is good at summarizing, is widely trusted. Leave out models made only for code, role play or safety checks. " +
      `Reply with only a JSON array of ids from the list, best first, at most ${KEEP + 2}. No other text.`,
    user: list.map((c) => `${c.model} | ${c.label} | score ${c.score ?? "unknown"}${c.vision ? " | sees pictures" : ""}`).join("\n"),
  };
}

/** The picker's answer: only ids that were on the list, each once. */
export function readPick(text: string, list: Candidate[]): string[] {
  const from = text.indexOf("["), to = text.lastIndexOf("]");
  if (from < 0 || to <= from) return [];
  let raw: unknown;
  try { raw = JSON.parse(text.slice(from, to + 1)); } catch { return []; }
  const known = new Set(list.map((c) => c.model));
  return Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === "string" && known.has(x)))] : [];
}

/** The OpenRouter models to keep: the picker's order first, then by score,
 *  always with a couple that can see. */
export function keepBest(list: Candidate[], picked: string[]): Candidate[] {
  const at = (c: Candidate) => { const i = picked.indexOf(c.model); return i < 0 ? Infinity : i; };
  const order = [...list].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
  const kept = order.slice(0, KEEP);
  const seeing = KEEP_SEEING - kept.filter((c) => c.vision).length;
  if (seeing > 0) kept.push(...order.slice(KEEP).filter((c) => c.vision).slice(0, seeing));
  return kept;
}

/** How long a model that refused is left alone, in seconds, and whether the
 *  whole company is (a used-up day, or a key that doesn't work). */
export function restAfter(status: number, body: string, now = new Date()): { seconds: number; all: boolean } {
  const text = body.toLowerCase();
  const tomorrow = () => { const d = new Date(now); d.setUTCHours(24, 5, 0, 0); return Math.ceil((d.getTime() - now.getTime()) / 1000); };
  if (status === 401 || status === 403) return { seconds: 3600, all: true };
  if (status === 402) return { seconds: 3600, all: true };            // below zero: even free ones are refused
  if (status === 429) {
    if (/limit: ?0\b/.test(text)) return { seconds: tomorrow(), all: false }; // Gemini: not on the free tier
    return /per[- _]?day|daily/.test(text) ? { seconds: tomorrow(), all: !/gemini|quota/.test(text) } : { seconds: 90, all: false };
  }
  if (status === 404 || status === 400) return { seconds: 6 * 3600, all: false };
  return { seconds: 120, all: false };
}

/** Minutes until a job that found nobody is tried again: 5, 10, 20, 40, then
 *  every hour. The database keeps the same sum (background_settle). */
export const waitMinutes = (attempts: number): number => Math.min(60, 5 * 2 ** Math.max(0, attempts - 1));

/** A reply without its thinking. */
export const withoutThinking = (text: string): string =>
  text.replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi, "").replace(/^[\s\S]*<\/think(?:ing)?>/i, "").trim();

/** The JSON in a reply, or null. Models wrap it in fences and prose. */
export function jsonIn(text: string): any | null {
  const s = withoutThinking(text).replace(/^```(?:json)?\s*|\s*```$/g, "").trim();
  for (const [open, close] of [["{", "}"], ["[", "]"]] as const) {
    const a = s.indexOf(open), b = s.lastIndexOf(close);
    if (a < 0 || b <= a || (open === "[" && s.indexOf("{") >= 0 && s.indexOf("{") < a)) continue;
    try { return JSON.parse(s.slice(a, b + 1)); } catch { /* the other kind */ }
  }
  return null;
}

/** Free models are unreliable at forced tool calls, and good at plain JSON.
 *  A request that forces one tool becomes a request for its arguments. */
export function plainBody(body: any): { messages: any[]; tool: string | null; json: boolean } {
  const fn = body?.tools?.[0]?.function;
  const messages = [...(body?.messages ?? [])];
  const json = !!fn || !!body?.response_format;
  if (fn) messages.push({ role: "user", content: `Reply with only one JSON object, and nothing else. It must fit this JSON schema:\n${JSON.stringify(fn.parameters)}` });
  return { messages, tool: fn ? String(fn.name) : null, json };
}
/** …and its answer goes back in the shape the caller reads. */
export function asCompletion(text: string, model: string, tool: string | null, finish = "stop") {
  const message = tool
    ? { role: "assistant", content: null, tool_calls: [{ id: "call_1", type: "function", function: { name: tool, arguments: JSON.stringify(jsonIn(text) ?? {}) } }] }
    : { role: "assistant", content: text };
  return { model, choices: [{ index: 0, message, finish_reason: finish }] };
}
