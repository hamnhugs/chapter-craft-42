// The arithmetic behind starter-chat, on its own so the app's tests can run it
// (src/test/starterChat.test.ts).

export interface Price { model: string; price_in: number | string; price_out: number | string; upstream?: string; models?: string[] }

export const MAX_OUTPUT = 4000;
/** Characters of text sent in one request. About 60,000 tokens. */
const MAX_TEXT = 240_000;
const IMAGE_TOKENS = 2_000;

/** Only what a chat needs is passed on: no model, no price, no extras. */
export function upstreamBody(body: any, model: string, fallbacks?: string[]) {
  const asked = Number(body.max_tokens);
  const stream = body.stream === true;
  const list = (fallbacks ?? []).filter(Boolean).slice(0, 8);
  return {
    model: list[0] ?? model,
    // OpenRouter: the admin's other picks answer when the first can't, and
    // the bill (usage.cost) comes with the last chunk.
    ...(list.length > 1 ? { models: list } : {}),
    ...(fallbacks ? { usage: { include: true } } : {}),
    messages: body.messages,
    ...(Array.isArray(body.tools) && body.tools.length ? { tools: body.tools, tool_choice: body.tool_choice ?? "auto" } : {}),
    max_tokens: asked > 0 ? Math.min(asked, MAX_OUTPUT) : MAX_OUTPUT,
    stream,
    ...(stream ? { stream_options: { include_usage: true } } : {}),
  };
}

function measure(v: unknown): { text: number; images: number } {
  let images = 0;
  const text = JSON.stringify(v ?? "", (_k, x) => {
    if (typeof x === "string" && x.startsWith("data:")) { images++; return ""; }
    return x;
  }).length;
  return { text, images };
}

const perMillion = (tokensIn: number, tokensOut: number, p: Price) =>
  (tokensIn * Number(p.price_in) + tokensOut * Number(p.price_out)) / 1e6;

/** The most this request could cost. Two and a half letters to a token is
 *  denser than English text or JSON ever is. null: too long to send. */
export function heldUsd(send: { messages: unknown; tools?: unknown; max_tokens: number }, p: Price): number | null {
  const m = measure(send.messages), t = measure(send.tools);
  if (m.text + t.text > MAX_TEXT) return null;
  const tokensIn = (m.text + t.text) / 2.5 + m.images * IMAGE_TOKENS;
  return Math.round(perMillion(tokensIn, send.max_tokens, p) * 1e6) / 1e6;
}

export function realUsd(u: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number; cost?: number }, p: Price): number {
  // OpenRouter says what it charged; that beats any price of ours.
  if (typeof u.cost === "number" && Number.isFinite(u.cost) && u.cost >= 0) return u.cost;
  const tokensIn = u.prompt_tokens ?? 0;
  // Thinking is billed as output but some gateways only count it in the total.
  const tokensOut = Math.max(u.completion_tokens ?? 0, (u.total_tokens ?? 0) - tokensIn);
  return perMillion(tokensIn, tokensOut, p);
}

/** Stopped half way, so no bill came: what was sent, and the pieces that had
 *  arrived. Someone's own credits pay this, so not the worst case. */
export function cutShortUsd(send: { messages: unknown; tools?: unknown }, pieces: number, p: Price): number {
  const m = measure(send.messages), t = measure(send.tools);
  return Math.round(perMillion((m.text + t.text) / 3.5 + m.images * IMAGE_TOKENS, pieces * 1.3, p) * 1e6) / 1e6;
}

/** A question is a person's own message. Rounds where the app hands back what
 *  a tool found, and quiet jobs that don't stream, are not. */
export function isQuestion(body: any): boolean {
  return body.stream === true && body.messages[body.messages.length - 1]?.role === "user";
}

/** Reads the bill out of the stream without holding on to the reply. */
export function usageReader() {
  const dec = new TextDecoder();
  let rest = "", found: any = null, pieces = 0;
  const line = (l: string) => {
    if (l.startsWith("data: {")) pieces++;
    if (!l.startsWith("data:") || !l.includes('"usage"')) return;
    try { found = JSON.parse(l.slice(5))?.usage ?? found; } catch { /* a cut line */ }
  };
  return {
    push(chunk: Uint8Array) {
      const parts = (rest + dec.decode(chunk, { stream: true })).split("\n");
      rest = parts.pop() ?? "";
      parts.forEach(line);
    },
    pieces: () => pieces,
    usage() { line(rest); rest = ""; return found as { prompt_tokens?: number; completion_tokens?: number } | null; },
  };
}
