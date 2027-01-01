import { useEffect, useRef } from "react";
import { useChatSettings } from "@/hooks/useChatSettings";
import { useTheme } from "@/context/ThemeContext";
import type { ChatMessage } from "@/context/ChatContext";
import { crewAsk, crewAvailable } from "@/lib/expression/askCrew";
import { animate, direct, letter, type Ask, type Scene } from "@/lib/expression/crew";
import { findPhrase } from "@/lib/expression/stageWords";
import { expressionLevel, performances } from "@/lib/expression/store";
import { readJson, type WordAct } from "@/lib/expression/score";
import { warmVoices } from "@/lib/expression/voices";
import { wormGesture } from "@/lib/wormGesture";

/**
 * Calls the crew in while a reply is being written. Draws nothing.
 *
 *   ~90 characters, a sentence done   the Letterer gets a first look
 *   ~280 characters, or the end       the Director
 *   the end                           the Letterer, for what came after
 *   the Director wants a film         the Animator
 *
 * Every one of them can fail or be late without the reply noticing.
 */
interface Props { messages: ChatMessage[]; isLoading: boolean; /** Nobody is looking: the screen is dimmed in hands-free. */ unseen?: boolean }

const plainText = (s: string) => s.replace(/```[\s\S]*?(```|$)/g, " ").replace(/\[\[[^\]]*\]\]/g, " ");
const sentenceEnd = (s: string) => Math.max(s.lastIndexOf(". "), s.lastIndexOf("! "), s.lastIndexOf("? "), s.lastIndexOf(".\n"), s.lastIndexOf("!\n"), s.lastIndexOf("?\n"));

export function stageReply(ask: Ask, scene: () => Scene, id: string, userId: string | undefined, ctl: AbortController) {
  let lettered = 0, directed = false, busy = false;
  const push = (fresh: WordAct[], base: number, pass: WordAct[][]) => {
    pass[base] = fresh;
    performances.set(id, { words: pass.flat(), live: true });
  };
  const passes: WordAct[][] = [];

  const callLetterer = (upTo: number, last: boolean) => {
    const s = scene(), all = s.reply, from = lettered;
    const part = all.slice(from, upTo);
    if (part.trim().length < (last && from > 0 ? 120 : 8)) return;
    lettered = upTo; busy = true;
    const slot = passes.length; passes.push([]);
    const before = all.slice(0, from).toLowerCase();
    // "The second time it says whale" counts from where this part starts.
    const shift = (w: WordAct): WordAct => { let n = 0, i = -1; if (from) while ((i = findPhrase(before, w.say, i + 1)) >= 0) n++; return n ? { ...w, nth: w.nth + n } : w; };
    letter(ask, { ...s, reply: part }, (l) => push(l.words.map(shift), slot, passes), ctl.signal).catch(quiet).finally(() => { busy = false; });
  };
  const callDirector = () => {
    directed = true;
    const s = scene();
    void direct(ask, s, ctl.signal).then(async (d) => {
      if (!d || ctl.signal.aborted) return;
      const { react, ...direction } = d;
      const film = direction.film;
      performances.set(id, { direction, live: true, drawing: !!film });
      if (react && userId) performances.set(userId, { react, live: true });
      if (!film) return;
      let raw: unknown = null;
      try {
        const flick = await animate(async (job) => { const t = await ask(job); raw = readJson(t); return t; }, scene(), film, ctl.signal);
        performances.set(id, { flick, drawing: false }, flick ? raw : undefined);
        if (flick) wormGesture("present");
      } catch (e) { performances.set(id, { drawing: false }); quiet(e); }
    }).catch(quiet);
  };
  return (done: boolean) => {
    const text = scene().reply;
    if (!busy && lettered === 0 && !done) { const end = sentenceEnd(text); if (end > 90) callLetterer(end + 1, false); }
    if (!directed && (done || text.length > 280)) callDirector();
    if (done && lettered < text.length) callLetterer(text.length, true);
  };
}
const quiet = (e: unknown) => { if (!(e instanceof DOMException && e.name === "AbortError")) console.info("[expression]", e instanceof Error ? e.message : e); };

const ExpressionCrew: React.FC<Props> = ({ messages, isLoading, unseen = false }) => {
  const s = useChatSettings(), { themeId, face } = useTheme();
  const keys = { selectedModel: s.selectedModel, utilityModel: s.utilityModel, apiKey: s.apiKey, geminiApiKey: s.geminiApiKey, nvidiaKeyLast4: s.nvidiaKeyLast4 };
  const now = useRef({ keys, messages, themeId, face });
  now.current = { keys, messages, themeId, face };
  const job = useRef<{ id: string; step: (done: boolean) => void; ctl: AbortController; over: boolean } | null>(null);

  useEffect(() => {
    const last = messages[messages.length - 1];
    const open = job.current && !job.current.over ? job.current : null;
    if (open && (!isLoading || last?.id !== open.id)) {
      open.over = true;
      const m = messages.find((x) => x.id === open.id);
      if (m?.content) open.step(true); else open.ctl.abort();
    }
    if (!isLoading || !last?.id || last.role !== "assistant" || last.displayOnly || last.restored || !last.content) return;
    if (job.current?.id !== last.id) {
      if (unseen || document.hidden || expressionLevel.get() === "off" || !crewAvailable(keys)) return;
      const id = last.id, you = [...messages].reverse().find((m) => m.role === "user");
      const scene = (): Scene => {
        const c = now.current, m = c.messages.find((x) => x.id === id);
        const h = new Date().getHours();
        return { asked: you?.content ?? "", reply: plainText(m?.content ?? ""), past: performances.past(), setting: `${c.themeId} theme, ${h < 6 ? "deep night" : h < 12 ? "morning" : h < 18 ? "afternoon" : "evening"}` };
      };
      warmVoices();
      const ctl = new AbortController();
      performances.set(id, { live: true });
      job.current = { id, ctl, over: false, step: stageReply(crewAsk(() => now.current.keys), scene, id, you?.id, ctl) };
    }
    job.current.step(false);
    // `keys` is read through the ref; only these two drive the work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, isLoading, unseen]);

  useEffect(() => () => job.current?.ctl.abort(), []);
  return null;
};
export default ExpressionCrew;
