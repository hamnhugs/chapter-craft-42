// Moving around the app by voice, without waiting for a model.
//
// "Switch back to the chat tab" is a button press said out loud. Like "stop
// hands-free" (lib/handsFreeStop.ts) it is matched on the device and obeyed at
// once, free and offline. Only a WHOLE utterance counts: "open my notebook
// about frogs" or "what does the chat tab do" goes to the model, which has
// open_view for exactly that. A miss here costs a couple of seconds.

export type VoiceTab = "chat" | "library" | "viewer" | "wikis" | "settings";

export type VoiceNav =
  | { kind: "tab"; tab: VoiceTab }
  | { kind: "back" }
  /** Say the last reply again, from the recording: no model, no tokens. */
  | { kind: "repeat" }
  | { kind: "scroll"; to: "up" | "down" | "top" | "bottom" }
  /** Read tab only. */
  | { kind: "page"; delta: 1 | -1 }
  | { kind: "page-number"; page: number };

const FILLER = new RegExp(
  "\\b(?:please|hey|hi|ok|okay|alright|all right|now|right now|thanks|thank you|bookworm|counsel|" +
  "can you|could you|would you|will you|can we|could we|i want you to|i need you to|i want to|i'd like to|i need to|" +
  "let's|just|go ahead and|for me|um|uh|and then|then|so)\\b",
  "g",
);

const GO =
  "(?:(?:go|switch|take me|bring me|get me|jump|move|head|change|flip|return|navigate|come|get)(?: me)?(?: tabs)?(?: right)?(?: back)?(?: over)?(?: to| into)?" +
  "|back to|open(?: up)?|show(?: me)?|pull up|bring up)";
const THE = "(?:the |my |our |your |that )?";
const PLACE = "(?: ?(?:tab|screen|page|view|section|window))";

const PLACES: Array<{ tab: VoiceTab; name: string; bare: string }> = [
  // `name` needs a verb; `bare` + "tab" stands alone ("chat tab").
  { tab: "chat", name: "(?:chat|chats|conversation)", bare: "(?:chat|conversation)" },
  { tab: "library", name: "(?:library|book ?shelf|book ?shelves|shelves|books)", bare: "(?:library|books)" },
  { tab: "viewer", name: "(?:reader|reading|book|read)", bare: "(?:reader|reading|read|book)" },
  // Singular "notebook" is one of many, so on its own it is the model's.
  { tab: "wikis", name: "(?:notebooks|notebooks list|list of notebooks)", bare: "(?:notebooks?|notes)" },
  { tab: "settings", name: "settings", bare: "settings" },
];

const TABS = PLACES.flatMap(({ tab, name, bare }) => [
  { tab, re: new RegExp(`^${GO} ${THE}${name}$`) },
  { tab, re: new RegExp(`^(?:${GO} )?${THE}${bare}${PLACE}$`) },
]);

const BACK = /^(?:go|take me|bring me|get me|switch|move) back(?: to (?:where (?:i|we) (?:was|were)(?: before)?|the (?:last|previous) (?:tab|screen|page|one)))?$|^(?:go to )?(?:the )?(?:previous|last) (?:tab|screen)$/;
const SCROLL = /^(?:scroll|move|go) (down|up)(?: (?:a )?(?:bit|little|little bit|more|some|further|again|the page))*$|^(?:keep )?scroll(?:ing)? (down|up)$/;
const SCROLL_END = /^(?:scroll|go|jump|move)(?: (?:all the way|back|down|up))* to the (?:very )?(top|bottom|start|end|beginning)(?: of (?:the |this )?(?:page|list|screen))?$/;
const PAGE_TURN = /^(?:(?:go to|turn to|show me) )?(?:the )?(next|previous|last) page$|^(?:turn|flip)(?: the)? page( back)?$|^(?:go )?(back|forward) (?:a|one) page$/;
const PAGE_NUMBER = /^(?:(?:go|turn|jump|flip|take me|skip) to |open )?page (?:number )?(\d{1,4})$/;

const LAST = "(?:last|latest|previous)";
const SAID = "(?:message|reply|response|answer|thing|one|part|bit)";
const AGAIN = "(?: (?:again|back|out loud|aloud|to me|back to me|once more|one more time|another time))";
const IT =
  `(?:that|it|this|yourself|what you (?:just |last )?said|(?:the |your |that )?${LAST} ${SAID}(?: you (?:just )?said| from you)?|(?:the|your|that) (?:message|reply|response|answer))`;
const REPEATS = [
  new RegExp(`^(?:repeat|replay)(?: ${IT})?${AGAIN}*$`),
  new RegExp(`^(?:say|read|play|tell me|give me|hear)(?: me)? ${IT}${AGAIN}+$`),
  new RegExp(`^(?:play|read|hear)(?: me)? (?:the |your )?${LAST} (?:message|reply|response|answer)$`),
  /^(?:what did you|what'd you|what were you) (?:say|saying)$/,
  /^i (?:didn't|did not|couldn't) (?:hear|catch) (?:that|you|it)$/,
  /^(?:what was that|come again|say again|pardon|pardon me)$/,
];
const plain = (utterance: string): string =>
  String(utterance || "")
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^a-z0-9'\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** "Repeat that", "say that again", "what did you say?" and nothing more.
 *  "Repeat that in Spanish" asks for something new, so it is the model's. */
export function isRepeatRequest(utterance: string): boolean {
  const text = plain(utterance);
  if (!text || text.length > 80) return false;
  const t = text.replace(FILLER, " ").replace(/\s+/g, " ").trim().replace(/^(?:sorry |(?:can|could|may) i |let me |i didn't (?:hear|catch) that )+/, "");
  return REPEATS.some((re) => re.test(t));
}

/** What "repeat that" repeats: the newest thing said in the conversation. The
 *  full search answer pinned under a reply is not it; a reply that only acted was spoken as its
 *  last step's own sentence, so that is what comes back. */
export function lastReply<M extends { id?: string; role: string; content: string; toolEvents?: Array<{ summary: string }> }>(
  messages: M[],
): { text: string; index: number } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m.role !== "assistant" || m.id?.startsWith("websearch-card-")) continue;
    const text = m.content?.trim() ? m.content : m.toolEvents?.[m.toolEvents.length - 1]?.summary ?? "";
    if (text.trim()) return { text, index: i };
  }
  return null;
}

export function parseVoiceNav(utterance: string, opts: { reading?: boolean } = {}): VoiceNav | null {
  const text = plain(utterance);
  if (!text || text.length > 80) return null;
  if (isRepeatRequest(text)) return { kind: "repeat" };
  const t = text.replace(FILLER, " ").replace(/\s+/g, " ").trim();
  if (!t) return null;

  if (opts.reading) {
    let m = PAGE_TURN.exec(t);
    if (m) return { kind: "page", delta: m[1] === "previous" || m[1] === "last" || m[2] || m[3] === "back" ? -1 : 1 };
    m = PAGE_NUMBER.exec(t);
    if (m) return { kind: "page-number", page: Number(m[1]) };
  }
  for (const { tab, re } of TABS) if (re.test(t)) return { kind: "tab", tab };
  if (BACK.test(t)) return { kind: "back" };
  let m = SCROLL.exec(t);
  if (m) return { kind: "scroll", to: (m[1] || m[2]) as "up" | "down" };
  m = SCROLL_END.exec(t);
  if (m) return { kind: "scroll", to: m[1] === "bottom" || m[1] === "end" ? "bottom" : "top" };
  return null;
}

/** Said once the tab has changed: the user may not be looking. */
export const TAB_SPOKEN: Record<VoiceTab, string> = {
  chat: "Chat.",
  library: "Library.",
  viewer: "Your book.",
  wikis: "Notebooks.",
  settings: "Settings.",
};

// ── Doing it ────────────────────────────────────────────────────────────────

/** Turn the page of the open book. PdfViewer listens. */
export const READER_TURN_EVENT = "cc-reader-turn";

/** The biggest thing on screen that can scroll. An open dialog wins. */
export function mainScroller(root: ParentNode = document): HTMLElement | null {
  const dialogs = root.querySelectorAll<HTMLElement>('[role="dialog"]');
  const scope: ParentNode = dialogs.length ? dialogs[dialogs.length - 1] : root;
  let best: HTMLElement | null = null;
  let area = 0;
  for (const el of Array.from(scope.querySelectorAll<HTMLElement>("*"))) {
    if (el.scrollHeight - el.clientHeight < 40 || el.clientHeight < 120) continue;
    const overflow = getComputedStyle(el).overflowY;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    const size = el.clientHeight * el.clientWidth;
    if (size > area) { area = size; best = el; }
  }
  return best;
}

export function scrollByVoice(to: "up" | "down" | "top" | "bottom"): boolean {
  const el = mainScroller();
  if (!el) return false;
  // Most of a screenful, so a line or two carries over to keep the place.
  const step = el.clientHeight * 0.8;
  const top = to === "top" ? 0 : to === "bottom" ? el.scrollHeight : el.scrollTop + (to === "down" ? step : -step);
  const calm = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  el.scrollTo({ top, behavior: calm ? "auto" : "smooth" });
  return true;
}
