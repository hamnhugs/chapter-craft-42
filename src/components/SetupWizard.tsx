import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import * as DialogPrimitive from "@radix-ui/react-dialog";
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
import { fetchAccount } from "@/lib/openrouterAccount";
import { looksLikeOpenRouterKey, testOpenRouterKey } from "@/lib/openrouterAuth";
import { providerKeyUrl } from "@/lib/providers/registry";
import { BOOK_QUESTIONS, CHAT_QUESTIONS, SAMPLE, SETUP } from "@/lib/setupCopy";
import {
  canOpenStep, closeSetup, firstBook, openingStep, openSetup, setStarters, useFirstBook, useSetup, type SetupStep,
} from "@/lib/setupNav";
import type { Mood } from "@/lib/sprite/wormAnimator";
import "@/styles/setup.css";

// The walkthrough: wake Bookworm up, pick a brain, pick a book, ask.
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
  const { apiKey, nvidiaKeyLast4, geminiApiKey, selectedModel, loaded, chooseModel, saveApiKey, saveNvidiaKey } = s;
  const first = useFirstBook();
  const picker = useModelPicker();

  const facts = useMemo(() => ({
    connected: !!(apiKey || nvidiaKeyLast4 || geminiApiKey), hasModel: !!selectedModel, hasBook: books.length > 0,
  }), [apiKey, nvidiaKeyLast4, geminiApiKey, selectedModel, books.length]);

  const [at, setAt] = useState<SetupStep>("connect");
  const [hello, setHello] = useState<{ text: string; by: string } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  // ── Who sees it, and when ────────────────────────────────────────────────
  const autoOpened = useRef(false);
  useEffect(() => {
    if (autoOpened.current || open || !user || !loaded || !consentResolved) return;
    autoOpened.current = true;
    let done = false;
    try { done = !!localStorage.getItem(DONE_KEY); } catch { /* private mode */ }
    beginOnboarding(user.id, done || facts.connected ? "veteran" : "new");
    // Half way through when the page reloaded (a phone does that to a tab
    // behind a sign-in window): carry on from there.
    const half = getOnboarding()?.setup === "open";
    if (half || (!done && !facts.connected)) { noteSetup("open"); openSetup(); }
    else { try { localStorage.setItem(DONE_KEY, "1"); } catch { /* private mode */ } }
  }, [user, loaded, consentResolved, open, facts.connected]);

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

  const loadCards = useCallback(() => {
    setLost(false);
    const list = apiKey ? fetchMarket().then((m) => brainCards(m.models))
      : geminiApiKey ? fetchGeminiMarket(geminiApiKey).then(geminiCards)
      : Promise.resolve(nvidiaCards());
    list.then((c) => { if (c.length) setCards(c); else setLost(true); }).catch(() => setLost(true));
  }, [apiKey, geminiApiKey]);
  // Fetched while the person is still signing in, so the choices are there.
  useEffect(() => { if (open) void fetchMarket().catch(() => { /* asked again below */ }); }, [open]);
  useEffect(() => { if (open && at === "brain") loadCards(); }, [open, at, loadCards]);
  useEffect(() => {
    if (!open || at !== "brain" || !apiKey) return;
    let on = true;
    fetchAccount(apiKey).then((a) => { if (on) setBalance(a.balance); }).catch(() => { /* the badge just points at Free */ });
    return () => { on = false; };
  }, [open, at, apiKey]);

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
    const r = await wake(card.tries, { apiKey, geminiApiKey, nvidiaKeyLast4 }, (b) => setWaking(b.name), ctl.signal);
    clearTimeout(timer);
    if (ctl.signal.aborted) return;
    setWaking(null);
    if (r.ok === false) { sayWhy(r.why, card); return; }
    chooseModel(r.brain.id);
    setHello({ text: r.hello || SETUP.book.hello, by: r.brain.name });
    awake();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [apiKey, geminiApiKey, nvidiaKeyLast4, chooseModel, awake]);
  useEffect(() => { if (!open) { stopWake.current?.abort(); setWaking(null); setMoney(null); setProblem(null); } }, [open]);

  // A paid pick with nothing to pay with: ask for the money first, not after
  // the first question fails.
  const pick = (card: BrainCard) => {
    if (card.kind !== "free" && balance !== null && balance <= 0) { setMoney(card); return; }
    void choose(card);
  };

  // Watching for the money, so there is no "I've paid" button to find.
  useEffect(() => {
    if (!open || !money || !apiKey) return;
    let on = true;
    const look = () => {
      fetchAccount(apiKey).then((a) => {
        if (!on || a.balance === null || a.balance <= 0) return;
        on = false;
        setBalance(a.balance);
        void choose(money);
      }).catch(() => { /* looks again */ });
    };
    const every = setInterval(look, 5000);
    window.addEventListener("focus", look);
    return () => { on = false; clearInterval(every); window.removeEventListener("focus", look); };
  }, [open, money, apiKey, choose]);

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
    else if (looksLikeOpenRouterKey(key) && (await testOpenRouterKey(key)).ok) { saveApiKey(key, true); ok = true; }
    setChecking(false);
    if (!ok) { setProblem(SETUP.connect.keyBad); return; }
    setDraft("");
    go("brain");
  };

  const busy = first.phase === "reading" || first.phase === "handed";
  const words: { title: string; body: string } =
    at === "connect" ? { title: SETUP.connect.title, body: SETUP.connect.body }
    : at === "brain"
      ? waking ? { title: SETUP.brain.waking, body: slow ? SETUP.brain.slow : "" }
      : money ? { title: SETUP.brain.moneyTitle, body: SETUP.brain.moneyBody }
      : { title: SETUP.brain.title, body: SETUP.brain.body }
    : busy ? { title: SETUP.book.reading, body: SETUP.book.readingLine }
    : { title: SETUP.book.title, body: "" };
  const mood: Mood = at === "connect" ? (facts.connected ? "idle" : "sleep")
    : at === "brain" ? (waking ? "think" : "watch")
    : busy ? "read" : "cheer";

  const badge = cards && goodFirstPick(cards, balance);
  const priceLine = (c: BrainCard) => (c.kind === "free" ? SETUP.brain.free.line : `$1 = about ${c.perDollar?.toLocaleString("en-US")} questions.`);
  const spoken = [
    at === "book" && hello && !busy ? hello.text : "", words.title, words.body, problem ?? "",
    at === "brain" && !waking && !money && cards ? cards.map((c) => `${SETUP.brain[c.kind].label}. ${priceLine(c).replace("$1 =", "One dollar is")}`).join(" ") : "",
    at === "book" && !busy ? `${SETUP.book.pick.label}. ${SETUP.book.pick.line} ${SETUP.book.sample.label}. ${SETUP.book.sample.line}` : "",
  ].filter(Boolean).join(" ");
  const listen = useReadScreen(spoken, open && !picker.open);
  const screen = `${at}-${waking ? "waking" : money ? "money" : busy ? "busy" : ""}`;
  const now = STEPS.findIndex((x) => x.id === at);

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) close(); }}>
      <DialogContent className="su" onOpenAutoFocus={(e) => { e.preventDefault(); bodyRef.current?.focus(); }} aria-describedby={undefined}>
        <header className="su-head">
          <ol className="su-path" style={{ "--su-at": now } as React.CSSProperties} aria-label={`Step ${now + 1} of ${STEPS.length}`}>
            {STEPS.map((x, i) => (
              <li key={x.id} data-state={i < now ? "done" : i === now ? "now" : "next"}>
                <button type="button" disabled={i === now || !canOpenStep(x.id, facts) || !!waking || busy} onClick={() => { setProblem(null); jump(x.id); }}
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

            {at === "connect" && (
              <>
                <ConnectOpenRouter simple onKey={(key) => { setProblem(null); saveApiKey(key, true); go("brain"); }} />
                <details className="su-other">
                  <summary>{SETUP.connect.other}</summary>
                  <form onSubmit={(e) => { e.preventDefault(); void submitKey(); }}>
                    <label htmlFor="su-key">{SETUP.connect.haveKey}</label>
                    <input id="su-key" type="password" value={draft} onChange={(e) => setDraft(e.target.value)} autoComplete="off" spellCheck={false} className="mp-input" />
                    <Button type="submit" variant="outline" disabled={!draft.trim() || checking}>{SETUP.connect.keyUse}</Button>
                  </form>
                  <p>{SETUP.connect.nvidia} <a href={providerKeyUrl("nvidia")} target="_blank" rel="noreferrer">{SETUP.connect.nvidiaGo}</a></p>
                </details>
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
                    <span>{SETUP.brain.freeNote}</span>
                  </p>
                </>
              ) : lost ? (
                <><p className="su-text">{SETUP.brain.lost}</p><Button size="lg" onClick={loadCards}>{SETUP.brain.retry}</Button></>
              ) : <p className="su-text" role="status">{SETUP.brain.loading}</p>
            )}
            {at === "brain" && waking && <p className="su-text" role="status"><span className="su-dots" aria-hidden><i /><i /><i /></span> {waking}</p>}
            {at === "brain" && !waking && money && (
              <div className="su-row">
                <Button size="lg" onClick={() => window.open("https://openrouter.ai/settings/credits", "bookworm-openrouter", "popup,width=520,height=780")}>{SETUP.brain.addMoney}</Button>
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
