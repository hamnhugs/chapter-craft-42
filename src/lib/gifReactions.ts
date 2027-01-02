// A GIF now and then, the way a friend drops one into a chat: for a moment
// that is really funny, warm or worth celebrating, never on a timer.
//
// The model decides. When one is allowed this turn, the turn's notes say so,
// and the model may end its reply with a cue of a few search words:
// {gif: happy dance}. The app takes the cue off the reply (it is never shown
// or spoken), asks Giphy through our own function (the key stays on the
// server), and draws the GIF under the reply. The model never writes a link:
// only a Giphy media address that the function returned is ever shown.
//
// At most one GIF in any five replies (eight on free mode), counted from the
// conversation itself.

import { supabase } from "@/integrations/supabase/client";
import type { ToolEvent } from "@/lib/chatTools";

/** The cue, at the very end of a reply. Words only: no links, no markup. */
const CUE = /\s*\{\s*gif\s*:\s*([\p{L}\p{N}' -]{2,60})\}\s*$/iu;
/** The start of a cue still being written, so it never shows mid-stream. */
const PARTIAL = /\s*\{\s*(?:g(?:i(?:f\s*(?::[^{}]*)?)?)?)?$/i;
/** Replies in a row a GIF covers: one in any five. */
export const GIF_EVERY = 5;
/** On the house's free mode they are for everyone too, only rarer. */
export const GIF_EVERY_FREE = 8;

export interface GifShown { id: string; url: string; width: number; height: number; title: string }

/** The reply without its cue, and the cue's words (null = none). */
export function takeGifCue(text: string): { text: string; query: string | null } {
  const m = CUE.exec(text);
  if (!m) return { text, query: null };
  return { text: text.slice(0, m.index).trimEnd(), query: m[1].trim().replace(/\s+/g, " ") };
}

/** What may be shown while the reply is still coming: no half-written cue. */
export function withoutCue(text: string): string {
  const whole = takeGifCue(text);
  if (whole.query !== null) return whole.text;
  const p = PARTIAL.exec(text);
  return p && p[0].includes("{") ? text.slice(0, p.index) : text;
}

type Msg = { role: string; toolEvents?: ToolEvent[] };
const hasGif = (m: Msg) => !!m.toolEvents?.some((e) => e.gif);

/** May this reply carry one? Not if any of the last `every` - 1 replies did. */
export function gifAllowed(history: Msg[], every = GIF_EVERY): boolean {
  const replies = history.filter((m) => m.role === "assistant");
  return !replies.slice(-(every - 1)).some(hasGif);
}

export const GIF_NOTE =
  "[GIF: this reply may end with one reaction GIF, like a friend in a chat would send, but only when the moment is genuinely funny, touching or worth celebrating. Most replies have none. To send one, put {gif: two to four search words} as the very last thing, e.g. {gif: happy dance}. Never a link. Never for sad news about real people, never on serious or painful topics.]";

/** Only Giphy's own media host, as the content policy allows (vite.config). */
export function isGiphyMedia(url: string): boolean {
  try {
    const u = new URL(url);
    return u.protocol === "https:" && u.hostname === "media.giphy.com" && u.pathname.startsWith("/media/");
  } catch { return false; }
}

/** One GIF for these words, or null (no key set up, nothing found, offline). */
export async function findGif(query: string, signal?: AbortSignal): Promise<GifShown | null> {
  try {
    const { data, error } = await supabase.functions.invoke("gif-search", { body: { q: query.slice(0, 60) } });
    if (error || signal?.aborted || !data || typeof data !== "object") return null;
    const g = (data as { gif?: Partial<GifShown> }).gif;
    if (!g || typeof g.url !== "string" || !isGiphyMedia(g.url)) return null;
    return {
      id: String(g.id ?? ""),
      url: g.url,
      width: Number(g.width) || 200,
      height: Number(g.height) || 200,
      title: String(g.title ?? query).slice(0, 120),
    };
  } catch { return null; }
}
