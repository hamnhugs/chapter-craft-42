import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { nativeInfo } from "@/lib/nativeShell";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import ThemedWorm from "@/components/ThemedWorm";
import ConnectOpenRouter from "@/components/model-picker/ConnectOpenRouter";
import { useConsentResolved } from "@/components/WelcomeGate";
import { useApp } from "@/context/AppContext";
import { useAuth } from "@/hooks/useAuth";
import { useChatSettings } from "@/hooks/useChatSettings";
import { useReadScreen } from "@/hooks/useReadScreen";
import {
  brainCards, geminiCards, goodFirstPick, nvidiaCards, wake, type BrainCard, type WakeFail,
} from "@/lib/brain";
import { fetchGeminiMarket, fetchMarket } from "@/lib/modelMarket";
import { openModelPicker, useModelPicker } from "@/lib/modelPickerNav";
import { beginOnboarding, getOnboarding, markTipSeen, noteSetup } from "@/lib/onboarding";
import { fetchVercelMarket } from "@/lib/shops";
import { checkVercel, looksLikeVercelKey, openVercel, VERCEL_CREDIT_URL, VERCEL_KEY_URL } from "@/lib/vercelAccount";
import { fetchAccount } from "@/lib/openrouterAccount";
import { looksLikeOpenRouterKey, testOpenRouterKey } from "@/lib/openrouterAuth";
import { modelProvider, providerKeyUrl, STARTER_MODEL_ID } from "@/lib/providers/registry";
import { checkStarter, useStarter } from "@/lib/starter";
import { setAdvancedSettings } from "@/lib/simpleMode";
import { BOOK_QUESTIONS, CHAT_QUESTIONS, SAMPLE, SETUP } from "@/lib/setupCopy";
import {
  asksPath, canOpenStep, closeSetup, firstBook, openingStep, openSetup, pathSteps, setStarters, useFirstBook, useSetup, type SetupPath, type SetupStep,
} from "@/lib/setupNav";
import type { Mood } from "@/lib/sprite/wormAnimator";
import "@/styles/setup.css";

// The walkthrough: wake Bookworm up, pick a book, ask. It comes in two
// versions, and the first screen asks which:
//   Simple    no key, no company, no model: the house answers (lib/starter.ts)
//   Advanced  sign in or paste a key, pick a brain, then the book
//
// Rules it is built to (docs/walkthrough/README.md):
//   · one thing on a screen, one tap to get past it, no Next button
//   · it works out what is done and moves on by itself, so signing in, or
//     coming back after a reload, lands on whatever is left
//   · nothing is chosen for anyone, and a choice is proved before it is kept:
//     the model says hello in its own words, or another is tried
//   · every word is in lib/setupCopy.ts, held to a reading level by a test
//   · it ends in Chat with a question to tap, not on a "you're all set"

const DONE_KEY = "setup_wizard_done";
const STEPS: Array<{ id: SetupStep; icon: string; label: string }> = [
  { id: "connect", icon: "bolt", label: "Wake up" },
  { id: "brain", icon: "psychology", label: "Brain" },
  { id: "book", icon: "menu_book", label: "Book" },
];
const CARD_ICON = { free: "redeem", value: "sell", smart: "school" } as const;
const sym = (name: string) => <span className="material-symbols-outlined" aria-hidden>{name}</span>;

const Choice: React.FC<{
  icon: string; label: string; line: string; small?: string; badge?: string; disabled?: boolean; onClick: () => void;
}> = ({ icon, label, line, small, badge, disabled, onClick }) => (
  <button type="button" className="su-choice" data-badge={badge ? "" : undefined} disabled={disabled} onClick={onClick}>
    <span className="su-choice-icon">{sym(icon)}</span>
    <span className="su-choice-words">
      <b>{label}{badge && <em>{badge}</em>}</b>
      <span>{line}</span>
      {small && <small>{small}</small>}
    </span>
  </button>
);

const SetupWizard: React.FC = () => {
  const { open, step: asked } = useSetup();
  const { user } = useAuth();
  const { books, addBook, addChapters, loadFocus, setActiveTab } = useApp();
  const consentResolved = useConsentResolved();
  const s = useChatSettings();
  const { apiKey, nvidiaKeyLast4, geminiApiKey, vercelApiKey, selectedModel, loaded, chooseModel, saveApiKey, saveNvidiaKey, saveVercelKey } = s;
  const first = useFirstBook();
  const picker = useModelPicker();

  // The first questions are on the house: ask once whether there are any.
  const starter = useStarter();
  const onFree = modelProvider(selectedModel) === "starter";
  const starterOpen = starter ? starter.open : onFree;
  const [asking, setAsking] = useState(true);
  const mayBeFree = !!user && loaded && (onFree || !(apiKey || nvidiaKeyLast4 || geminiApiKey || vercelApiKey));
  useEffect(() => {
    if (!mayBeFree || !user) return;
    let on = true;
    const done = () => { if (on) setAsking(false); };
    const slowest = setTimeout(done, 2500);
    void checkStarter(user.id).finally(done);
    return () => { on = false; clearTimeout(slowest); };
  }, [mayBeFree, user]);
  /** Known to have none left today: Simple says so instead of failing. */
  const simpleFull = !!starter && !starter.open;

  const facts = useMemo(() => ({
    connected: !!(apiKey || nvidiaKeyLast4 || geminiApiKey || vercelApiKey),
    // Used up, it no longer counts as something that answers.
    hasModel: !!selectedModel && (!onFree || starterOpen),
    hasBook: books.length > 0,
    free: onFree && starterOpen,
  }), [apiKey, nvidiaKeyLast4, geminiApiKey, vercelApiKey, selectedModel, books.length, onFree, starterOpen]);

  const [at, setAt] = useState<SetupStep>("connect");
  const [path, setPath] = useState<SetupPath | null>(null);
  const [hello, setHello] = useState<{ text: string; by: string } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // ── Who sees it, and when ────────────────────────────────────────────────
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || open || !user || !loaded || !consentResolved) return;
    autoOpened.current = true;
    let done = false;
    try { done = !!localStorage.getItem(DONE_KEY); } catch { /* private mode */ }
    beginOnboarding(user.id, done || facts.connected || facts.free ? "veteran" : "new");
    // Half way through when the page reloaded (a phone does that to a tab
    // behind a sign-in window): carry on from there.
    const half = getOnboarding()?.setup === "open";
    if (half || (!done && !facts.connected && !facts.free)) { noteSetup("open"); openSetup(); }
    else { try { localStorage.setItem(DONE_KEY, "1"); } catch { /* private mode */ } }
  }, [user, loaded, consentResolved, open, facts.connected, facts.free]);

  // Opening goes to the step asked for, or the first one left to do.
  const factsRef = useRef(facts);
  factsRef.current = facts;
  /** Opened for the brain alone (from Chat, or Settings with books already
   *  there): once it is awake there is nothing left to walk through. */
  const short = useRef(false);
  useEffect(() => {
    if (!open) return;
    const f = factsRef.current;
    setAt(openingStep(asked, f));
    setPath(f.free ? "simple" : f.connected || asked === "connect" ? "advanced" : null);
    short.current = f.hasBook;
    setHello(null);
    if (firstBook.get().phase !== "reading") firstBook.set({ phase: "none" });
  }, [open, asked]);

  const close = useCallback(() => {
    try { localStorage.setItem(DONE_KEY, "1"); } catch { /* private mode */ }
    noteSetup("done");
    closeSetup();
  }, []);

  const go = useCallback((to: SetupStep) => { setAt(to); bodyRef.current?.scrollTo({ top: 0 }); }, []);
  /** To a step on purpose: finished ones stay open instead of moving on. */
  const jump = useCallback((to: SetupStep) => { openSetup(to); go(to); }, [go]);
  const awake = useCallback(() => { if (short.current) close(); else go("book"); }, [close, go]);

  // Signed in: move on without being asked. This also runs as it opens, so it
  // has to agree with the step chosen there.
  useEffect(() => {
    if (!open || at !== "connect" || !facts.connected || asked === "connect") return;
    go(openingStep(asked, facts));
  }, [open, at, facts, asked, go]);

  // ── Step 2: the brain ────────────────────────────────────────────────────
  const [cards, setCards] = useState<BrainCard[] | null>(null);
  const [lost, setLost] = useState(false);
  const [balance, setBalance] = useState<number | null>(null);
  const [waking, setWaking] = useState<string | null>(null);
  const [slow, setSlow] = useState(false);
  const [money, setMoney] = useState<BrainCard | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const stopWake = useRef<AbortController | null>(null);

  /** What is left to spend, in whichever shop pays for this. */
  const askBalance = useCallback(async (): Promise<number | null> => {
    if (apiKey) return (await fetchAccount(apiKey)).balance;
    const c = vercelApiKey ? await checkVercel(vercelApiKey) : null;
    return c?.ok === true ? c.balance : null;
  }, [apiKey, vercelApiKey]);
  const loadCards = useCallback(() => {
    setLost(false);
    const list = apiKey ? fetchMarket().then((m) => brainCards(m.models))
      // Places and scores come from OpenRouter's list. Vercel's few free models
      // are trials, so its own monthly credit is the free way in there.
      : vercelApiKey ? fetchMarket().catch(() => null).then(() => fetchVercelMarket()).then((l) => brainCards(l.filter((x) => !x.free)))
      : geminiApiKey ? fetchGeminiMarket(geminiApiKey).then(geminiCards)
      : Promise.resolve(nvidiaCards());
    list.then((c) => { if (c.length) setCards(c); else setLost(true); }).catch(() => setLost(true));
  }, [apiKey, geminiApiKey, vercelApiKey]);
  // Fetched while the person is still signing in, so the choices are there.
  useEffect(() => { if (open) void fetchMarket().catch(() => { /* asked again below */ }); }, [open]);
  useEffect(() => { if (open && at === "brain") loadCards(); }, [open, at, loadCards]);
  useEffect(() => {
    if (!open || at !== "brain" || !(apiKey || vercelApiKey)) return;
    let on = true;
    askBalance().then((b) => { if (on) setBalance(b); }).catch(() => { /* the badge just points at Free */ });
    return () => { on = false; };
  }, [open, at, apiKey, vercelApiKey, askBalance]);

  const sayWhy = (why: WakeFail, card: BrainCard) => {
    if (why === "money") { setMoney(card); return; }
    if (why === "key") { setProblem(SETUP.brain.badKey); jump("connect"); return; }
    setProblem(why === "offline" ? SETUP.brain.lost : card.kind === "free" ? SETUP.brain.freeBusy : SETUP.brain.failed);
  };

  const choose = useCallback(async (card: BrainCard) => {
    stopWake.current?.abort();
    const ctl = new AbortController();
    stopWake.current = ctl;
    setProblem(null);
    setMoney(null);
    setSlow(false);
    setWaking(card.tries[0].name);
    const timer = setTimeout(() => setSlow(true), 7000);
    const r = await wake(card.tries, { apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4 }, (b) => setWaking(b.name), ctl.signal);
    clearTimeout(timer);
    if (ctl.signal.aborted) return;
    setWaking(null);
    if (r.ok === false) { sayWhy(r.why, card); return; }
    chooseModel(r.brain.id);
    setHello({ text: r.hello || SETUP.book.hello, by: r.brain.name });
    awake();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, geminiApiKey, vercelApiKey, nvidiaKeyLast4, chooseModel, awake]);
  useEffect(() => { if (!open) { stopWake.current?.abort(); setWaking(null); setMoney(null); setProblem(null); } }, [open]);

  /** Simple: nothing to sign in to, nothing to pick. */
  const startSimple = async () => {
    setAdvancedSettings(false);
    if (facts.free) { setPath("simple"); awake(); return; }
    stopWake.current?.abort();
    const ctl = new AbortController();
    stopWake.current = ctl;
    setProblem(null);
    setSlow(false);
    setWaking("Bookworm");
    const timer = setTimeout(() => setSlow(true), 7000);
    const r = await wake([{ id: STARTER_MODEL_ID, name: "Bookworm" }], {}, undefined, ctl.signal);
    clearTimeout(timer);
    if (ctl.signal.aborted) return;
    setWaking(null);
    if (r.ok === false) { setProblem(r.why === "offline" ? SETUP.brain.lost : SETUP.start.failed); return; }
    setPath("simple");
    chooseModel(STARTER_MODEL_ID);
    setHello({ text: r.hello || SETUP.book.hello, by: "Bookworm" });
    awake();
  };

  /** Advanced: their own account, and every setting that goes with it. */
  const startAdvanced = () => { setAdvancedSettings(true); setProblem(null); setPath("advanced"); go("connect"); };

  // A paid pick with nothing to pay with: ask for the money first, not after
  // the first question fails.
  const pick = (card: BrainCard) => {
    if (card.kind !== "free" && balance !== null && balance <= 0) { setMoney(card); return; }
    void choose(card);
  };

  // Watching for the money, so there is no "I've paid" button to find.
  useEffect(() => {
    if (!open || !money || !(apiKey || vercelApiKey)) return;
    let on = true;
    const look = () => {
      askBalance().then((b) => {
        if (!on || b === null || b <= 0) return;
        on = false;
        setBalance(b);
        void choose(money);
      }).catch(() => { /* looks again */ });
    };
    const every = setInterval(look, 5000);
    window.addEventListener("focus", look);
    return () => { on = false; clearInterval(every); window.removeEventListener("focus", look); };
  }, [open, money, apiKey, vercelApiKey, askBalance, choose]);

  // Picked from the full list instead: that list has its own "in use" moment,
  // so carry on once it is closed.
  const before = useRef("");
  useEffect(() => {
    if (picker.open) { before.current = selectedModel; return; }
    if (open && at === "brain" && before.current !== selectedModel && selectedModel) awake();
    before.current = selectedModel;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picker.open]);

  // ── Step 3: the book ─────────────────────────────────────────────────────
  const fileRef = useRef<HTMLInputElement>(null);
  const finish = useCallback((starters: Parameters<typeof setStarters>[0]) => {
    // They have just used both; explaining them now would only be in the way.
    markTipSeen("library");
    setStarters(starters);
    firstBook.set({ phase: "none" });
    close();
  }, [close]);

  const addFiles = (list: FileList | null) => {
    if (!list?.length) return;
    firstBook.set({ phase: "handed", files: [...list] });
    setActiveTab("library");
  };

  const addSample = async () => {
    const have = books.find((b) => b.title === SAMPLE.title);
    if (have) { firstBook.set({ phase: "ready", bookId: have.id, title: have.title }); return; }
    firstBook.set({ phase: "reading", name: SAMPLE.title });
    try {
      const { renderMarkdownBook } = await import("@/lib/markdownPdf");
      const id = crypto.randomUUID();
      const made = await renderMarkdownBook({ title: SAMPLE.title, content: SAMPLE.content, bookId: id, chapters: "headings", frontMatter: [SAMPLE.note] });
      const bookId = await addBook(
        { id, title: SAMPLE.title, fileName: made.fileName, fileData: "", pageCount: made.pageCount, chapters: [], addedAt: Date.now(), folderIds: [] },
        made.file, { createOnly: true },
      );
      await addChapters(bookId, made.chapters);
      firstBook.set({ phase: "ready", bookId, title: SAMPLE.title });
    } catch (e) {
      console.error("The sample story could not be added:", e);
      firstBook.set({ phase: "failed", why: e instanceof Error ? e.message : "" });
    }
  };

  // Closed while the book was still going in: say so when it is done, and
  // leave the person where they are.
  useEffect(() => {
    if (open || (first.phase !== "ready" && first.phase !== "failed")) return;
    firstBook.set({ phase: "none" });
    if (first.phase === "ready") toast.success(`${first.title} is ready.`);
  }, [open, first]);

  // In, and readable: into Chat with it, questions waiting.
  useEffect(() => {
    if (!open || first.phase !== "ready") return;
    const { bookId, title } = first;
    void loadFocus({ kind: "books", bookIds: [bookId], neurons: { kind: "keep" } }, { toast: false })
      .catch(() => setActiveTab("chat"))
      .finally(() => finish({ title, questions: title === SAMPLE.title ? [...SAMPLE.questions] : BOOK_QUESTIONS }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, first.phase]);

  // ── A key they already have. Which company it belongs to is ours to see. ──
  const [draft, setDraft] = useState("");
  const [checking, setChecking] = useState(false);
  const submitKey = async () => {
    const key = draft.trim();
    setProblem(null);
    setChecking(true);
    let ok = false;
    if (key.startsWith("nvapi-")) ok = await saveNvidiaKey(key);
    else if (looksLikeVercelKey(key)) {
      const c = await checkVercel(key);
      ok = (c.ok === true || c.why === "card") && !!(await saveVercelKey(key));
    } else if (looksLikeOpenRouterKey(key) && (await testOpenRouterKey(key)).ok) { saveApiKey(key, true); ok = true; }
    setChecking(false);
    if (!ok) { setProblem(SETUP.connect.keyBad); return; }
    setDraft("");
    go("brain");
  };

  const busy = first.phase === "reading" || first.phase === "handed";
  const choosing = at === "connect" && !waking && asksPath({ connected: facts.connected, asked, path });
  const words: { title: string; body: string } =
    waking ? { title: SETUP.brain.waking, body: slow ? SETUP.brain.slow : "" }
    : at === "connect"
      ? choosing ? { title: SETUP.start.title, body: SETUP.start.body }
      : onFree && starter && !starter.open ? { title: SETUP.connect.spentTitle, body: SETUP.connect.spent }
      : { title: SETUP.connect.title, body: SETUP.connect.body }
    : at === "brain"
      ? money ? { title: SETUP.brain.moneyTitle, body: nativeInfo().store ? SETUP.brain.moneyStore : SETUP.brain.moneyBody }
      : { title: SETUP.brain.title, body: SETUP.brain.body }
    : busy ? { title: SETUP.book.reading, body: SETUP.book.readingLine }
    : { title: SETUP.book.title, body: "" };
  const mood: Mood = waking ? "think"
    : at === "connect" ? (facts.connected || facts.free ? "idle" : "sleep")
    : at === "brain" ? "watch"
    : busy ? "read" : "cheer";

  const badge = cards && goodFirstPick(cards, balance);
  const priceLine = (c: BrainCard) => (c.kind === "free" ? SETUP.brain.free.line : `$1 = about ${c.perDollar?.toLocaleString("en-US")} questions.`);
  const spoken = [
    at === "book" && hello && !busy ? hello.text : "", words.title, words.body, problem ?? "",
    choosing ? [SETUP.start.simple, SETUP.start.advanced].map((c) => `${c.label}. ${c.line}`).join(" ") : "",
    at === "brain" && !waking && !money && cards ? cards.map((c) => `${SETUP.brain[c.kind].label}. ${priceLine(c).replace("$1 =", "One dollar is")}`).join(" ") : "",
    at === "book" && !busy ? `${SETUP.book.pick.label}. ${SETUP.book.pick.line} ${SETUP.book.sample.label}. ${SETUP.book.sample.line}` : "",
  ].filter(Boolean).join(" ");
  const listen = useReadScreen(spoken, open && !picker.open);
  const screen = `${at}-${waking ? "waking" : choosing ? "choosing" : money ? "money" : busy ? "busy" : ""}`;
  const inPath = pathSteps(facts.free ? "simple" : path);
  const steps = STEPS.filter((x) => inPath.includes(x.id));
  const now = steps.findIndex((x) => x.id === at);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="su" onOpenAutoFocus={(e) => { e.preventDefault(); bodyRef.current?.focus(); }} aria-describedby={undefined}>
        <header className="su-head">
          <ol className="su-path" style={{ "--su-at": now, "--su-steps": steps.length - 1 } as React.CSSProperties} aria-label={`Step ${now + 1} of ${steps.length}`}>
            {steps.map((x, i) => (
              <li key={x.id} data-state={i < now ? "done" : i === now ? "now" : "next"}>
                <button type="button" disabled={i === now || !canOpenStep(x.id, facts) || !!waking || busy} onClick={() => {
                  setProblem(null);
                  // Back to the start with nothing of their own: choose again.
                  if (x.id === "connect" && !facts.connected && asked !== "connect") { setPath(null); go("connect"); } else jump(x.id);
                }}
                  aria-current={i === now ? "step" : undefined} aria-label={x.label}>
                  {sym(i < now ? "check" : x.icon)}
                </button>
              </li>
            ))}
          </ol>
          {listen.can && (
            <button type="button" className="su-listen" aria-pressed={listen.on} onClick={listen.toggle}>
              {sym(listen.on ? "volume_off" : "volume_up")} <span>{listen.on ? SETUP.quiet : SETUP.listen}</span>
            </button>
          )}
        </header>

        <div className="su-body" ref={bodyRef} tabIndex={-1}>
          <div className="su-worm" data-mood={mood} aria-hidden>
            <i className="su-halo" />
            <ThemedWorm mood={mood} size={150} className="su-worm-art h-auto" />
            {hello && at === "book" && <span className="su-party" key={hello.by}>{Array.from({ length: 12 }, (_, i) => <i key={i} style={{ "--i": i } as React.CSSProperties} />)}</span>}
          </div>

          <div className="su-main" key={screen}>
            {at === "book" && hello && !busy && (
              <p className="su-hello">“{hello.text}”<small>{hello.by}</small></p>
            )}
            <div aria-live="polite">
              <DialogPrimitive.Title className="su-title">{words.title}</DialogPrimitive.Title>
              {words.body && <p className="su-text">{words.body}</p>}
              {problem && <p className="su-problem" role="alert">{problem}</p>}
            </div>

            {choosing && mayBeFree && asking && <p className="su-text" role="status"><span className="su-dots" aria-hidden><i /><i /><i /></span></p>}
            {choosing && !(mayBeFree && asking) && (
              <>
                <div className="su-choices">
                  <Choice icon="auto_stories" label={SETUP.start.simple.label} line={simpleFull ? SETUP.start.full : SETUP.start.simple.line} disabled={simpleFull} onClick={() => void startSimple()} />
                  <Choice icon="tune" label={SETUP.start.advanced.label} line={SETUP.start.advanced.line} onClick={startAdvanced} />
                </div>
                <p className="su-foot"><span>{SETUP.start.change}</span></p>
              </>
            )}
            {at === "connect" && !waking && !choosing && (
              <>
                <ConnectOpenRouter simple onKey={(key) => { setProblem(null); saveApiKey(key, true); go("brain"); }} />
                <details className="su-other">
                  <summary>{SETUP.connect.other}</summary>
                  <form onSubmit={(e) => { e.preventDefault(); void submitKey(); }}>
                    <label htmlFor="su-key">{SETUP.connect.haveKey}</label>
                    <input id="su-key" type="password" value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" spellCheck={false} className="mp-input" />
                    <Button type="submit" variant="outline" disabled={!draft.trim() || checking}>{SETUP.connect.keyUse}</Button>
                  </form>
                  <p>{SETUP.connect.vercel} <a href={VERCEL_KEY_URL} target="_blank" rel="noreferrer">{SETUP.connect.vercelGo}</a></p>
                  <p>{SETUP.connect.nvidia} <a href={providerKeyUrl("nvidia")} target="_blank" rel="noreferrer">{SETUP.connect.nvidiaGo}</a></p>
                </details>
                {asked !== "connect" && !facts.connected && (
                  <p className="su-foot"><button type="button" className="mp-link" onClick={() => { setProblem(null); setPath(null); }}>{SETUP.start.back}</button></p>
                )}
              </>
            )}

            {at === "brain" && !waking && !money && (
              cards ? (
                <>
                  <div className="su-choices">
                    {cards.map((c) => (
                      <Choice key={c.kind} icon={CARD_ICON[c.kind]} label={SETUP.brain[c.kind].label} line={priceLine(c)} small={c.tries[0].name}
                        badge={c.kind === badge ? SETUP.brain.badge : undefined} onClick={() => pick(c)} />
                    ))}
                  </div>
                  <p className="su-foot">
                    <button type="button" className="mp-link" onClick={() => openModelPicker()}>{SETUP.brain.all}</button>
                    {cards.some((c) => c.kind === "free") && <span>{SETUP.brain.freeNote}</span>}
                  </p>
                </>
              ) : lost ? (
                <><p className="su-text">{SETUP.brain.lost}</p><Button size="lg" onClick={loadCards}>{SETUP.brain.retry}</Button></>
              ) : <p className="su-text" role="status">{SETUP.brain.loading}</p>
            )}
            {waking && <p className="su-text" role="status"><span className="su-dots" aria-hidden><i /><i /><i /></span> {waking}</p>}
            {at === "brain" && !waking && money && (
              <div className="su-row">
                {!nativeInfo().store && <Button size="lg" onClick={() => !apiKey && vercelApiKey ? openVercel(VERCEL_CREDIT_URL) : window.open("https://openrouter.ai/settings/credits", "bookworm-openrouter", "popup,width=520,height=780")}>{SETUP.brain.addMoney}</Button>}
                {money.kind !== "free" && cards?.some((c) => c.kind === "free") && (
                  <Button size="lg" variant="outline" onClick={() => void choose(cards.find((c) => c.kind === "free")!)}>{SETUP.brain.useFree}</Button>
                )}
              </div>
            )}

            {at === "book" && !busy && (
              <>
                {first.phase === "failed" && <p className="su-problem" role="alert">{SETUP.book.failed}</p>}
                <input ref={fileRef} type="file" accept=".pdf,.epub,.doc,.docx,.txt,.rtf,.odt,.html" className="hidden"
                  onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} />
                <div className="su-choices">
                  <Choice icon="upload_file" label={SETUP.book.pick.label} line={SETUP.book.pick.line} onClick={() => fileRef.current?.click()} />
                  <Choice icon="auto_stories" label={SETUP.book.sample.label} line={SETUP.book.sample.line} onClick={() => void addSample()} />
                </div>
                <p className="su-foot">
                  <button type="button" className="mp-link" onClick={() => { setActiveTab("chat"); finish({ title: null, questions: CHAT_QUESTIONS }); }}>{SETUP.book.chat}</button>
                </p>
              </>
            )}
            {at === "book" && busy && <p className="su-text" role="status"><span className="su-dots" aria-hidden><i /><i /><i /></span></p>}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default SetupWizard;
