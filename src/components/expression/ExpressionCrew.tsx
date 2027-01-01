import { useEffect } from "react";
import { useChatSettings } from "@/hooks/useChatSettings";
import { useTheme } from "@/context/ThemeContext";
import type { ChatMessage } from "@/context/ChatContext";
import { crewAsk, crewAvailable } from "@/lib/expression/askCrew";
import { animate, direct, letter, type Ask, type Scene } from "@/lib/expression/crew";
import { findPhrase } from "@/lib/expression/stageWords";
import { onReset, performances, useExpressionLevel } from "@/lib/expression/store";
import { readJson, type WordAct } from "@/lib/expression/score";
import { warmVoices } from "@/lib/expression/voices";
import type { UtilityKeys } from "@/lib/utilityAsk";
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
    if (ctl.signal.aborted) return;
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
        if (ctl.signal.aborted) return;
        performances.set(id, { flick, drawing: false }, flick ? raw : undefined);
        if (flick) wormGesture("present");
      } catch (e) { if (!ctl.signal.aborted) performances.set(id, { drawing: false }); quiet(e); }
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

interface Now { keys: UtilityKeys; messages: ChatMessage[]; themeId: string }
/** Outside the component: looking at another tab half way through a reply must
 *  not call the crew in twice. */
let now: Now | null = null;
let job: { id: string; step: (done: boolean) => void; ctl: AbortController; over: boolean } | null = null;
/** Every reply still being staged; the last one may yet be drawing. */
const calls = new Set<AbortController>();
const dismiss = () => { calls.forEach((c) => c.abort()); calls.clear(); job = null; };
onReset(dismiss);

const ExpressionCrew: React.FC<Props> = ({ messages, isLoading, unseen = false }) => {
  const s = useChatSettings(), { themeId } = useTheme(), level = useExpressionLevel();
  const keys = { selectedModel: s.selectedModel, utilityModel: s.utilityModel, apiKey: s.apiKey, geminiApiKey: s.geminiApiKey, vercelApiKey: s.vercelApiKey, nvidiaKeyLast4: s.nvidiaKeyLast4 };
  now = { keys, messages, themeId };

  useEffect(() => {
    const last = messages[messages.length - 1];
    if (job && (level === "off" || (messages.length > 0 && !messages.some((m) => m.id === job!.id)))) { const id = job.id; dismiss(); performances.set(id, { drawing: false }); }
    if (level === "off") return;
    if (job && !job.over && (!isLoading || last?.id !== job.id)) {
      job.over = true;
      if (messages.find((x) => x.id === job!.id)?.content) job.step(true); else dismiss();
    }
    if (!isLoading || !last?.id || last.role !== "assistant" || last.displayOnly || last.restored || !last.content) return;
    if (job?.id !== last.id) {
      if (unseen || document.hidden || !crewAvailable(keys)) return;
      const id = last.id, you = [...messages].reverse().find((m) => m.role === "user");
      const scene = (): Scene => {
        const c = now!, h = new Date().getHours();
        return { asked: you?.content ?? "", reply: plainText(c.messages.find((x) => x.id === id)?.content ?? ""), past: performances.past(), setting: `${c.themeId} theme, ${h < 6 ? "deep night" : h < 12 ? "morning" : h < 18 ? "afternoon" : "evening"}` };
      };
      warmVoices();
      // The reply before this one may still be drawing its film: let it finish.
      const ctl = new AbortController();
      calls.add(ctl); if (calls.size > 3) calls.delete(calls.values().next().value!);
      performances.set(id, { live: true });
      job = { id, ctl, over: false, step: stageReply(crewAsk(() => now!.keys), scene, id, you?.id, ctl) };
    }
    job.step(false);
    // `keys` is read when it is needed; only these drive the work.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages, isLoading, unseen, level]);

  useEffect(() => () => performances.settle(), []);
  return null;
};
export default ExpressionCrew;
