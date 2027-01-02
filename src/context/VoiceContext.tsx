import React, { useSyncExternalStore, createContext, useContext, useEffect, useRef } from "react";
import { toast } from "sonner";
import { useApp } from "@/context/AppContext";
import { useChat } from "@/context/ChatContext";
import { useChatSettings } from "@/hooks/useChatSettings";
import { useReadAloud, type ReadAloudController } from "@/hooks/useReadAloud";
import { useHandsFree, type HandsFreeController } from "@/hooks/useHandsFree";
import { HANDS_FREE_OFF_NOTICE } from "@/lib/handsFreeStop";
import { parseModeCommand } from "@/lib/modeCommands";
import { useVoicePrefs, voicePrefs } from "@/lib/voicePrefs";
import { warmSpeech } from "@/lib/inworldTts";
import { checkInReply, isCheckIn } from "@/lib/checkIn";

/** Said when someone asks for quicker or more patient pauses: there is no
 *  setting any more (lib/voicePrefs.ts). */
const NATURAL_PAUSES = "Pauses are automatic now. I answer when you finish, and wait when you're mid-sentence.";
import { isFinishedPhoneReflex, isPhoneReflex, runPhoneReflex } from "@/lib/phoneTool";
import { programReflex, runFromIcon, runProgramReflex } from "@/lib/phoneProgramTool";
import { isFinishedScreenReflex, runScreenReflex, screenCard, screenReflex } from "@/lib/phoneScreenTool";
import { dueNow } from "@/lib/phone/schedules";
import { screenAgent } from "@/lib/phone/screenAgent";
import { makeBrain } from "@/lib/phone/screenModel";
import { programRunner } from "@/lib/phone/programRunner";
import { walk, walkCommand, type WalkVoice } from "@/lib/phone/walk";
import { useWakeLock } from "@/hooks/useWakeLock";
import { holdReloads } from "@/lib/lazyFresh";
import { appAudioBusy, onAppAudio } from "@/lib/appAudio";
import { isNativeShell, nativeSpeaking, onNative, PROGRAM_ICON_EVENT, takePendingProgram, takePendingWake, WAKE_PHRASE_EVENT } from "@/lib/nativeShell";
import { useAuth } from "@/hooks/useAuth";
import { readingLog } from "@/lib/readingLog";
import { loadLastPage, savedPageOf } from "@/hooks/useReaderPrefs";
import { openPassage } from "@/lib/openPassage";
import { chapterAt, chapterQuiz } from "@/lib/chapterQuiz";
import { recallStore } from "@/lib/recallStore";
import { CONTINUE_READING_EVENT, lendRoom, parseReadOn, placeToContinue, readOn } from "@/lib/readOn";
import { utilityAsk } from "@/lib/utilityAsk";
import { makeCompanion, type Companion } from "@/lib/companion";
import { checkBalance, freeState, freeUtilityModel, isPaidModel } from "@/lib/freeMode";
import { quickBrief } from "@/lib/quickBrief";
import { highlightStore } from "@/lib/highlights";
import { turnProgress } from "@/lib/turnProgress";
import { resolveUtilityModel } from "@/lib/chatHistory";
import { modelProvider } from "@/lib/providers/registry";
import { bookContextStore, selectContextBooks } from "@/lib/chatBooks";
import { coverage } from "@/lib/coverage/store";
import type { Talked } from "@/lib/coverage/talked";
import { lastReply, parseVoiceNav, READER_TURN_EVENT, scrollByVoice, TAB_SPOKEN, type VoiceNav, type VoiceTab } from "@/lib/voiceNav";

/**
 * The app's voice: replies read aloud, and the hands-free conversation.
 *
 * It sits ABOVE the tabs on purpose. Both used to live in ChatPanel, which is
 * only mounted while Chat is the tab on screen, so when the AI opened a
 * notebook the panel unmounted, its cleanup ran, and hands-free was switched
 * off mid-conversation. Here a tab change is just a tab change.
 */
interface VoiceApi {
  readAloud: ReadAloudController;
  handsFree: HandsFreeController;
  /** "Go hands-free", typed: obeyed on the spot, inside the keypress that sent
   *  it. False = not a command, send it as a message. */
  typedCommand: (text: string) => boolean;
}

const VoiceContext = createContext<VoiceApi | null>(null);

export function useVoice(): VoiceApi {
  const v = useContext(VoiceContext);
  if (!v) throw new Error("useVoice needs a VoiceProvider above it");
  return v;
}

export const VoiceProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const app = useApp();
  const { activeTab, activeBookId, setActiveTab, books } = app;
  const { user } = useAuth();
  const { sendMessage, takeBackTurn, abort, messages, isLoading, injectDisplayMessage } = useChat();
  const { voiceModel, handsFreeTtsRate, selectedModel, utilityModel, visionModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 } = useChatSettings();
  const readAloud = useReadAloud();
  const { speak, speakStream, stop, pause, resume, duck, isAudioActive } = readAloud;

  // In the Android app, a reply or a book being read goes on when the app is
  // left, and its notification can stop it.
  const reading = readAloud.isSpeaking && !readAloud.isPaused;
  useEffect(() => {
    const tell = () => nativeSpeaking(reading || appAudioBusy());
    tell();
    return onAppAudio(tell);
  }, [reading]);
  useEffect(() => onNative("speaking-stop", () => stop()), [stop]);

  const { bargeIn } = useVoicePrefs(); // live: a session feels a change at once

  // "Go back": the tab before this one.
  const tabsRef = useRef({ now: activeTab, before: null as typeof activeTab | null });
  if (tabsRef.current.now !== activeTab) tabsRef.current = { now: activeTab, before: tabsRef.current.now };

  const readNav = (text: string): VoiceNav | null => {
    const nav = parseVoiceNav(text, { reading: activeTab === "viewer" && !!activeBookId });
    // Nowhere to go back to, or nothing said yet: let the model make sense of it.
    if (nav?.kind === "repeat" && !lastReply(messages)) return null;
    return nav?.kind === "back" && !tabsRef.current.before ? null : nav;
  };

  /** "Continue my book": open it where they stopped and read aloud. Returns
   *  what to say, or null when it was something else. */
  const readOnNow = (text: string | null, bookId?: string): string | null => {
    const asked = text === null ? { book: bookId ?? null } : parseReadOn(text, books);
    if (!asked) return null;
    const place = placeToContinue(books, readingLog.getSnapshot(), { bookId: asked.book, openBookId: activeBookId, savedPage: savedPageOf });
    if (!place) return books.length ? "Tell me which book." : "You have no books yet. Add one in the Library.";
    openPassage(app, place.bookId, place.page);
    const first = handsFree.active ? chapterQuiz.offerDue({ bookId: place.bookId, bookTitle: place.title, page: place.page, next: place.page }) : null;
    if (!first) readOn.request(place.bookId, place.page);
    return `${place.title}, page ${place.page}.${first ? ` ${first}` : ""}`;
  };

  /** "Quiz me", with a book open: the chapter on screen, and what was missed. */
  const quizMe = (text: string): Promise<string> | null => {
    if (activeTab !== "viewer" || !/^(?:please )?(?:quiz me|test me|ask me (?:some |two |a few )?(?:quick )?questions)(?: (?:on|about) (?:this|the) (?:chapter|book))?(?: please)?$/.test(text.toLowerCase().replace(/[^a-z\s]/g, "").trim())) return null;
    const book = books.find((b) => b.id === activeBookId);
    const page = book ? loadLastPage(book.id) : 1;
    const c = book && chapterAt(book.chapters, page);
    if (!book || !c) return null;
    return chapterQuiz.begin({ bookId: book.id, bookTitle: book.title, chapterId: c.id, chapter: c.name, page: c.startPage, next: null });
  };

  const obey = (text: string): string | null => {
    // A question about the chapter is open: this is its answer (onUtterance).
    if (chapterQuiz.wants(text)) return null;
    const reading = readOnNow(text);
    if (reading) return reading;
    const mode = parseModeCommand(text, true);
    if (mode && "patience" in mode) return NATURAL_PAUSES;
    if (mode && "handsFree" in mode && mode.handsFree) return "I'm already listening. Go ahead.";
    // "Are you there?" on its own: answered at once, with nothing sent.
    if (isCheckIn(text)) return checkInReply();
    // While steps are being walked through, "next" and "pause" mean the steps.
    const step = walkCommand(text);
    if (step) return walk.command(step);
    const nav = readNav(text);
    if (!nav) return null;
    switch (nav.kind) {
      case "tab":
        setActiveTab(nav.tab);
        return TAB_SPOKEN[nav.tab];
      case "back": {
        const to = tabsRef.current.before!;
        setActiveTab(to);
        return TAB_SPOKEN[to as VoiceTab] ?? "Back.";
      }
      case "repeat":
        // Spoken like any reply; useReadAloud still has its audio.
        return lastReply(messages)!.text;
      case "scroll":
        return scrollByVoice(nav.to) ? "" : "There's nothing to scroll here.";
      case "page":
      case "page-number":
        window.dispatchEvent(new CustomEvent(READER_TURN_EVENT, {
          detail: nav.kind === "page" ? { delta: nav.delta } : { page: nav.page },
        }));
        return "";
    }
  };

  /** Does a plain phone command and leaves its card in Chat. */
  const phoneNow = async (text: string) => {
    // A question from the screen agent, or "stop", comes before anything else.
    const onScreen = await runScreenReflex(text);
    const program = onScreen ? null : runProgramReflex(text);
    const did = onScreen ?? program ?? await runPhoneReflex(text);
    if (did?.widget) injectDisplayMessage("", [{ name: onScreen ? "phone_screen" : program ? "phone_program" : "phone", summary: did.line, ok: true, widget: did.widget }]);
    return did;
  };

  /** The second voice's model: the one chosen for it, else the background
   *  model. Null (fixed lines only) where that would spend the free questions
   *  or a free model's few requests a minute. */
  const companyAsk = () => {
    const { company, companyModel } = voicePrefs.get();
    const keys = { selectedModel, utilityModel: companyModel || utilityModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 };
    const chosen = resolveUtilityModel(keys.utilityModel, selectedModel);
    if (apiKey && isPaidModel(chosen)) void checkBalance(apiKey);
    // Free mode: the quick voice runs on a quick free Gemini model, or says
    // its fixed lines; it never waits on a refusal from an empty account.
    const model = freeState().on && isPaidModel(chosen) ? freeUtilityModel(keys) : chosen;
    if (!company || !model) return null;
    const scarce = ["starter", "nvidia"].includes(modelProvider(model)) || /:free$/i.test(model);
    if (scarce && !companyModel) return null;
    return (system: string, said: string, tokens: number, signal: AbortSignal) => utilityAsk(keys, system, said, tokens, signal);
  };
  /** Pages the reply drew on, until it has been heard. */
  const talkedRef = useRef<Talked[]>([]);
  const spokenPart = useRef(0);
  if (readAloud.progress) spokenPart.current = readAloud.progress.index / Math.max(1, readAloud.progress.total);

  /** The quick voice of the turn in progress: what it has said goes to Chat. */
  const companionRef = useRef<Companion | null>(null);
  const handsFree = useHandsFree({
    company: (asked) => {
      if (!voicePrefs.get().company) { companionRef.current = null; return null; }
      const inPlay = selectContextBooks(books ?? [], bookContextStore.get(), activeBookId);
      // Highlights load on demand: asked for now, they are on the card from
      // the next turn if they aren't in yet.
      for (const b of inPlay.slice(0, 2)) void highlightStore.ensure(b.id).catch(() => { /* the card goes without */ });
      const c = makeCompanion(companyAsk(), asked, {
        books: inPlay.map((b) => b.title),
        before: lastReply(messages)?.text ?? "",
        brief: quickBrief(inPlay, (id) => highlightStore.get(id)),
      });
      companionRef.current = c;
      return c;
    },
    working: () => !!turnProgress.get()?.voice,
    cancelTurn: abort,
    onHeard: (part) => {
      const upTo = part < 0 ? spokenPart.current : part;
      for (const t of talkedRef.current) if (t.at <= upTo) coverage.add(t.bookId, "talked", [[t.page, t.page]]);
      talkedRef.current = [];
    },
    // endSession lets Chat close hands-free when asked to (change_modes).
    // A plain phone command is done right here: no model, no wait, no cost.
    onUtterance: async (text, ctl) => (await chapterQuiz.hear(text)) ?? (await quizMe(text)) ?? (await phoneNow(text))?.line ?? sendMessage(text, {
      voiceMode: true, modelOverride: voiceModel || undefined, endHandsFree: ctl.endSession, onSpeakable: ctl.onSpeakable,
      accompanied: voicePrefs.get().company, onTalked: (pages) => { talkedRef.current = pages; },
      alreadySaid: () => companionRef.current?.said?.() ?? [],
    }),
    takeBack: takeBackTurn,
    onLeftover: (text) => toast("Hands-free is off. This was not sent:", {
      description: `“${text}”`,
      duration: 20_000,
      action: { label: "Send", onClick: () => { void sendMessage(text).catch(() => { /* it says so itself */ }); } },
    }),
    localCommand: obey,
    isCommand: (text) => isCheckIn(text) || chapterQuiz.isShort(text) || parseReadOn(text, books) !== null || parseModeCommand(text, true) !== null || walkCommand(text) !== null || readNav(text) !== null || programReflex(text) !== null || isFinishedScreenReflex(text) || isFinishedPhoneReflex(text),
    // Hands-free has its own speech speed (read-aloud buttons keep ttsRate).
    speak: (text, opts) => speak(text, { ...opts, rate: handsFreeTtsRate || undefined }),
    speakStream: (opts) => speakStream({ ...opts, rate: handsFreeTtsRate || undefined }),
    stopSpeaking: stop,
    pauseSpeaking: pause,
    resumeSpeaking: resume,
    duckSpeaking: duck,
    isAudioActive,
    bargeIn,
  });

  // Hands-free just started: wake the voice's server function now, so its
  // cold start isn't paid on the first reply.
  useEffect(() => { if (handsFree.active) warmSpeech(); }, [handsFree.active]);

  // The voice for steps being walked through (lib/phone/walk.ts). It waits for
  // Chat to finish its own sentence, so the two never talk over each other.
  const room = useRef({ speak, stop, isAudioActive, isLoading, rate: handsFreeTtsRate, state: handsFree.state });
  room.current = { speak, stop, isAudioActive, isLoading, rate: handsFreeTtsRate, state: handsFree.state };
  useEffect(() => {
    const lent: WalkVoice = {
      speak: (text, done) => room.current.speak(text, { rate: room.current.rate || undefined, onDone: () => done() }),
      stop: () => room.current.stop(),
      quiet: () => !room.current.isLoading && !room.current.isAudioActive() && room.current.state !== "thinking" && room.current.state !== "speaking",
    };
    walk.setVoice(lent);
    programRunner.setVoice(lent);
    screenAgent.setVoice(lent);
    return () => { walk.setVoice(null); programRunner.setVoice(null); screenAgent.setVoice(null); };
  }, []);

  // The model for the screen agent (lib/phone/screenAgent.ts): the one chosen
  // for Chat, read at every step.
  const pick = useRef({ model: selectedModel, visionModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 });
  pick.current = { model: selectedModel, visionModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 };
  useEffect(() => {
    screenAgent.setBrain(makeBrain(() => pick.current));
    return () => screenAgent.setBrain(null);
  }, []);

  // An icon on the home screen was tapped: that program, if it is still saved.
  const iconRef = useRef(injectDisplayMessage);
  iconRef.current = injectDisplayMessage;
  useEffect(() => {
    const go = () => {
      const id = takePendingProgram();
      if (id === null) return;
      const { line, widget } = runFromIcon(id);
      if (widget) iconRef.current("", [{ name: "phone_program", summary: line, ok: true, widget }]);
      else toast(line);
    };
    go();
    window.addEventListener(PROGRAM_ICON_EVENT, go);
    return () => window.removeEventListener(PROGRAM_ICON_EVENT, go);
  }, []);
  // Something scheduled has come due: its card goes into Chat like any other.
  useEffect(() => {
    dueNow.setShow((w) => {
      if ("line" in w) { toast(w.line); return; }
      const widget = "due" in w ? screenCard("screen-due", w)
        : "task" in w ? screenCard("screen-run", { taskId: w.task, said: w.said, text: w.text })
        : { ...screenCard("screen-run", {}), kind: "program-run", data: { runId: w.runId, program: w.program } };
      iconRef.current("", [{ name: "phone_screen", summary: "due" in w ? w.due.line : "Doing what you scheduled.", ok: true, widget }]);
    });
    return () => dueNow.setShow(null);
  }, []);
  // Questions after a chapter, and reading on (lib/chapterQuiz.ts, lib/readOn.ts).
  const active = useRef(handsFree.active);
  active.current = handsFree.active;
  const quizNeeds = useRef({ app, keys: { selectedModel, utilityModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 } });
  quizNeeds.current = { app, keys: { selectedModel, utilityModel, apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 } };
  const canAsk = !!selectedModel;
  useEffect(() => {
    lendRoom({
      speak: (text, done) => room.current.speak(text, { rate: room.current.rate || undefined, onDone: () => done() }),
      stop: () => room.current.stop(),
      quiet: () => !room.current.isLoading && !room.current.isAudioActive() && room.current.state !== "thinking" && room.current.state !== "speaking",
      handsFree: () => active.current,
    });
    chapterQuiz.setBrain(canAsk ? {
      ask: (system, said, maxTokens, signal) => utilityAsk(quizNeeds.current.keys, system, said, maxTokens, signal),
      chapterText: (id) => quizNeeds.current.app.loadChapterText(id),
      open: (bookId, page, quote) => openPassage(quizNeeds.current.app, bookId, page, quote),
    } : null);
    return () => { lendRoom(null); chapterQuiz.setBrain(null); };
  }, [canAsk]);
  useEffect(() => recallStore.init(user?.id ?? null), [user?.id]);
  // Chat was asked in other words (open_view): the same thing, once it has replied.
  const readOnRef = useRef(readOnNow);
  readOnRef.current = readOnNow;
  useEffect(() => {
    const go = (e: Event) => { readOnRef.current(null, (e as CustomEvent<{ bookId?: string } | null>).detail?.bookId); };
    window.addEventListener(CONTINUE_READING_EVENT, go);
    return () => window.removeEventListener(CONTINUE_READING_EVENT, go);
  }, []);
  const running = useSyncExternalStore(programRunner.subscribe, programRunner.active, () => false);
  const onScreen = useSyncExternalStore(screenAgent.subscribe, screenAgent.active, () => false);

  // Hands busy, eyes on the pan: the screen stays on until the steps are over.
  const walking = useSyncExternalStore(walk.subscribe, walk.running, () => false);
  useWakeLock(walking);
  // Nor may an update reload the page under a reply or the steps.
  useEffect(() => (walking || running || onScreen || isLoading ? holdReloads() : undefined), [walking, running, onScreen, isLoading]);

  // Wake phrase (Android app): "activate hands free mode" was heard, on any
  // tab. The confirmation is spoken BEFORE start() so the session's first
  // listen waits behind it (the mic gate) instead of hearing it.
  const latest = useRef({ handsFree, speak, rate: handsFreeTtsRate });
  latest.current = { handsFree, speak, rate: handsFreeTtsRate };
  useEffect(() => {
    if (!isNativeShell) return;
    const startFromWake = () => {
      if (!takePendingWake()) return;
      const v = latest.current;
      if (v.handsFree.active) return;
      try { v.speak("Hands-free is on.", { rate: v.rate || undefined }); } catch { /* still start */ }
      v.handsFree.start();
    };
    startFromWake(); // heard before the app had finished loading
    window.addEventListener(WAKE_PHRASE_EVENT, startFromWake);
    return () => window.removeEventListener(WAKE_PHRASE_EVENT, startFromWake);
  }, []);

  const typedCommand = (text: string): boolean => {
    // Typed while the screen agent asks or works, or with its card waiting.
    if (screenReflex(text)) {
      void phoneNow(text).then((did) => { if (did?.line && !did.widget) toast(did.line); }).catch(() => { /* it says so on its card */ });
      return true;
    }
    const mode = parseModeCommand(text, handsFree.active);
    if (!mode) {
      const reading = readOnNow(text);
      if (reading) { toast(reading); return true; }
      const step = walkCommand(text);
      if (step) { const said = walk.command(step); if (said) toast(said); return true; }
      if (!isPhoneReflex(text) && !programReflex(text)) return false;
      // One it could not settle (no such contact) goes to Chat after all.
      void phoneNow(text).then((did) => (did ? undefined : sendMessage(text))).catch(() => { /* sendMessage says so itself */ });
      return true;
    }
    if ("patience" in mode) {
      toast(NATURAL_PAUSES);
    } else if (!mode.handsFree) {
      handsFree.stop();
      toast(handsFree.active ? HANDS_FREE_OFF_NOTICE : "Hands-free is already off.");
    } else if (handsFree.active) {
      toast("Hands-free is already on. Just talk.");
    } else {
      // Said only once the mic has really opened, and before it listens, so it
      // does not hear itself. A refusal shows its own message.
      void handsFree.startHeld().then((mic) => {
        if (mic === "unsupported") toast.error("Hands-free needs speech recognition. Try Chrome or Edge.");
        else handsFree.release("Hands-free is on.");
      });
    }
    return true;
  };

  return <VoiceContext.Provider value={{ readAloud, handsFree, typedCommand }}>{children}</VoiceContext.Provider>;
};
