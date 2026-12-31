import React, { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useApp } from "@/context/AppContext";
import { useVoice } from "@/context/VoiceContext";
import { chapterQuiz, type QuizState } from "@/lib/chapterQuiz";
import { savedPageOf } from "@/hooks/useReaderPrefs";
import { openPassage } from "@/lib/openPassage";
import { theRoom } from "@/lib/readOn";

/** Two questions after a chapter (lib/chapterQuiz.ts), as a card above the
 *  dock. In a hands-free session it only shows what is being said. */
const ChapterQuiz: React.FC = () => {
  const s = useSyncExternalStore(chapterQuiz.subscribe, chapterQuiz.get, () => null);
  return s ? <Card s={s} /> : null;
};

const Card: React.FC<{ s: QuizState }> = ({ s }) => {
  const app = useApp();
  const { handsFree } = useVoice();
  const [text, setText] = useState("");
  const item = s.items[s.index];
  useEffect(() => setText(""), [item?.id]);

  // The mic was opened for these questions, so it closes with them.
  const mine = useRef(false);
  const hf = useRef(handsFree);
  hf.current = handsFree;
  useEffect(() => () => { if (mine.current && hf.current.active) hf.current.stop(); }, []);
  const sayIt = () => {
    void handsFree.startHeld().then((mic) => {
      if (mic === "unsupported") { toast.error("This browser can't listen. Type your answer."); return; }
      mine.current = true;
      hf.current.release(chapterQuiz.get()?.phase === "asking" ? item.question : "I'm listening.");
    });
  };

  /** Tapped during a hands-free session: said out loud as well. */
  const tap = async (step: string | Promise<string>) => {
    const line = await step;
    if (line && hf.current.active) theRoom()?.speak(line, () => { /* the mic opens by itself */ });
  };

  const { phase } = s;
  const about = phase === "offer" || phase === "making" ? null : `${s.about.bookTitle}${item?.chapter ? `, ${item.chapter}` : ""}`;
  const seePage = () => {
    chapterQuiz.lookedAway(savedPageOf(s.about.bookId) || s.about.page);
    openPassage(app, item.book_id, item.page, item.quote);
  };

  return (
    <section aria-label="Questions about the chapter" className="cc-quiz fixed inset-x-3 z-40 mx-auto max-w-md overflow-y-auto rounded-2xl border border-outline-variant/30 p-4 shadow-2xl motion-safe:animate-fade-in">
      <div aria-live="polite">
        {phase === "offer" && (
          <>
            <h2 className="font-headline text-lg font-bold">{s.about.chapterId ? "Want two quick questions?" : s.items.length === 1 ? "One question is back" : `${s.items.length} questions are back`}</h2>
            <p className="mt-0.5 line-clamp-2 text-sm text-on-surface-variant">{s.about.chapterId ? `You finished “${s.about.chapter}”.` : "You missed this last time. Try again?"}</p>
          </>
        )}
        {(phase === "making" || phase === "checking") && <p className="py-2 text-base">{phase === "making" ? "Thinking of two questions…" : "Checking…"}</p>}
        {(phase === "asking" || phase === "told" || phase === "self") && item && (
          <>
            <p className="line-clamp-1 text-sm text-on-surface-variant">{item.again ? "From last time" : about}</p>
            <h2 className="mt-0.5 text-balance text-lg font-semibold leading-snug">{item.question}</h2>
          </>
        )}
        {phase === "told" && s.last && (
          <p className="mt-2 text-base">
            <span className={`material-symbols-outlined mr-1.5 align-[-0.3em] text-xl ${s.last.right ? "text-primary" : "text-on-surface-variant"}`} aria-hidden>{s.last.right ? "check_circle" : "replay"}</span>
            {s.last.line}
          </p>
        )}
        {phase === "self" && <p className="mt-2 text-base">{item.answer}</p>}
        {phase === "done" && <h2 className="font-headline text-lg font-bold">{s.problem ?? (s.right === s.items.length ? "All of them right" : `${s.right} out of ${s.items.length}. The rest come back tomorrow.`)}</h2>}
      </div>

      {phase === "asking" && (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void tap(chapterQuiz.answer(text)); }}>
          <label htmlFor="cc-quiz-answer" className="sr-only">Your answer</label>
          <textarea
            id="cc-quiz-answer" rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="What do you remember?"
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }}
            className="w-full resize-none rounded-xl border border-outline-variant/40 bg-background px-3 py-2 text-base focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
          />
          <div className="mt-2 flex flex-wrap items-center gap-2">
            {text.trim() || handsFree.active
              ? <Button type="submit" className="h-11" disabled={!text.trim()}>Check</Button>
              : <Button type="button" className="h-11" onClick={sayIt}><span className="material-symbols-outlined mr-1.5 text-xl" aria-hidden>mic</span>Say it</Button>}
            <Button type="button" variant="ghost" className="h-11" onClick={() => void tap(chapterQuiz.answer(""))}>I don't know</Button>
            <Button type="button" variant="ghost" className="ml-auto h-11" onClick={() => void tap(chapterQuiz.close())}>Stop</Button>
          </div>
        </form>
      )}

      {phase !== "asking" && phase !== "checking" && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {phase === "offer" && <><Button className="h-11" onClick={() => void tap(chapterQuiz.start())}>Yes</Button><Button variant="ghost" className="h-11" onClick={() => void tap(chapterQuiz.close())}>Not now</Button></>}
          {phase === "making" && <Button variant="ghost" className="h-11" onClick={() => void tap(chapterQuiz.close())}>Never mind</Button>}
          {phase === "told" && <><Button className="h-11" onClick={() => void tap(chapterQuiz.next())}>{s.index + 1 < s.items.length ? "Next question" : "Finish"}</Button>{item.quote && <Button variant="ghost" className="h-11" onClick={seePage}>See the page</Button>}</>}
          {phase === "self" && <><Button className="h-11" onClick={() => void tap(chapterQuiz.judge(true))}>I had that</Button><Button variant="ghost" className="h-11" onClick={() => void tap(chapterQuiz.judge(false))}>I missed it</Button></>}
          {phase === "done" && <Button className="h-11" onClick={() => void tap(chapterQuiz.close())}>{s.held ? "Read on" : "Close"}</Button>}
        </div>
      )}
    </section>
  );
};

export default ChapterQuiz;
