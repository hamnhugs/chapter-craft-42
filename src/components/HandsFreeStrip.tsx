import React, { useEffect } from "react";
import { useApp } from "@/context/AppContext";
import { useVoice } from "@/context/VoiceContext";
import { usePocketCaption } from "@/hooks/usePocketCaption";
import { appAudioBusy } from "@/lib/appAudio";
import { useVoicePrefs } from "@/lib/voicePrefs";
import HandsFreeNote from "@/components/HandsFreeNote";
import PocketScreen from "@/components/PocketScreen";
import { readWormLevel } from "@/hooks/useBookWorm";

/** On Chat the guard comes down after 12 seconds. Elsewhere someone asked to
 *  see this screen, so it gets a minute of reading first. */
const POCKET_IDLE_MS = 60_000;

/**
 * Hands-free, on every tab but Chat (which has its own button and captions).
 *
 * An open microphone must always be visible, and stoppable by touch. It is a
 * row in the page's flow, not a floating chip: the reader, the notebook and
 * the coach already float things above the dock, and this must never cover
 * what the user asked to be shown.
 */
const HandsFreeStrip: React.FC = () => {
  const { activeTab, setActiveTab } = useApp();
  const { handsFree, readAloud } = useVoice();
  const caption = usePocketCaption(handsFree);
  const { pocket } = useVoicePrefs();
  const shown = handsFree.active && activeTab !== "chat";
  // The full-screen reader makes room for this row (styles/arena.css).
  useEffect(() => {
    if (!shown) return;
    document.documentElement.classList.add("cc-has-hf");
    return () => document.documentElement.classList.remove("cc-has-hf");
  }, [shown]);
  if (!shown) return null;

  const { state, interim, listeningIn, paused } = handsFree;
  const label =
    paused ? "Paused"
      : state === "listening" ? (interim && interim !== "…" ? `“${interim}”` : "Listening. Just talk.")
      : state === "thinking" ? (interim && interim !== "…" ? `“${interim}”` : listeningIn ? "Working on it. You can keep talking." : "Thinking…")
        : state === "speaking" ? (readAloud.progress?.text || "Speaking")
          : appAudioBusy() ? "Waiting for the sound to stop" : "One moment…";
  const icon = paused ? "pause" : state === "listening" || listeningIn ? "mic" : state === "thinking" ? "more_horiz" : "graphic_eq";

  return (
    <>
      <div
        data-hands-free-strip
        className="cc-hf-strip shrink-0 flex items-center gap-1 border-b border-border/60 bg-background px-3 sm:px-6"
      >
        <span className={`material-symbols-outlined text-[20px] text-accent shrink-0 ${state === "listening" && !paused ? "motion-safe:animate-pulse" : ""}`} aria-hidden>{icon}</span>
        {/* The end of a long sentence is the part being said now. */}
        <p className="flex-1 min-w-0 px-1.5 text-sm font-body text-foreground truncate" title={label}>
          {state === "listening" && label.length > 64 ? `…${label.slice(-60)}` : label}
        </p>
        <span className="sr-only" role="status">{`Hands-free ${paused ? "paused" : state}`}</span>
        {/* Words are waiting on a pause: the wait can be skipped. In a room that
            is never quiet it is the only way they go. */}
        {state === "listening" && !paused && interim && interim !== "…" ? (
          <button
            onClick={handsFree.sendNow}
            aria-label="Send now"
            title="Send now, without waiting for a pause"
            className="shrink-0 min-h-10 px-3 rounded-lg text-sm font-body font-medium text-accent hover:bg-accent/10 transition-colors"
          >
            Send
          </button>
        ) : null}
        {!paused && (
          <button
            onClick={() => handsFree.pause("tap")}
            aria-label="Pause hands-free"
            title="Pause hands-free"
            className="shrink-0 h-10 w-10 rounded-lg flex items-center justify-center text-muted-foreground hover:text-accent hover:bg-accent/10 transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden>pause</span>
          </button>
        )}
        <button
          onClick={() => setActiveTab("chat")}
          className="shrink-0 min-h-10 px-3 rounded-lg text-sm font-body font-medium text-accent hover:bg-accent/10 transition-colors"
        >
          Chat
        </button>
        <button
          // On Chat, ending hands-free lets the reply finish and the mini-player
          // can silence it. There is no player here, so Stop means both.
          onClick={() => { handsFree.stop(); readAloud.stop(); }}
          aria-label="Stop hands-free"
          title="Stop hands-free"
          className="shrink-0 h-10 w-10 rounded-lg flex items-center justify-center text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors"
        >
          <span className="material-symbols-outlined text-[20px]" aria-hidden>close</span>
        </button>
      </div>
      <HandsFreeNote className="mx-3 my-1 sm:mx-6" />
      <PocketScreen
        key={activeTab}
        active={pocket}
        idleMs={POCKET_IDLE_MS}
        state={paused ? "paused" : state}
        caption={caption}
        wormEnabled={readWormLevel() !== "hidden"}
        speakChunk={readAloud.progress?.index ?? null}
      />
    </>
  );
};

export default HandsFreeStrip;
