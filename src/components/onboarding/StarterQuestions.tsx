import React from "react";
import { useChat } from "@/context/ChatContext";
import { setStarters, useStarters } from "@/lib/setupNav";
import { SETUP } from "@/lib/setupCopy";
import "@/styles/setup.css";

/** The end of the walkthrough: ready-made questions in Chat, so the first
 *  answer takes one tap and no typing. They go once anything is asked. */
const StarterQuestions: React.FC = () => {
  const starters = useStarters();
  const { sendMessage, isLoading } = useChat();
  if (!starters || isLoading) return null;
  const ask = (q: string) => {
    setStarters(null);
    sendMessage(q).catch(() => setStarters(starters));
  };
  return (
    <section className="su-starters" aria-label={starters.title ? SETUP.starters.withBook : SETUP.starters.noBook}>
      <p>{starters.title ? SETUP.starters.withBook : SETUP.starters.noBook}</p>
      {starters.questions.map((q) => (
        <button key={q} type="button" className="su-choice" onClick={() => ask(q)}>
          <span className="su-choice-words"><b>{q}</b></span>
          <span className="material-symbols-outlined su-go" aria-hidden>arrow_forward</span>
        </button>
      ))}
    </section>
  );
};

export default StarterQuestions;
