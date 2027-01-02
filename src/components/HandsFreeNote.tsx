import { useVoice } from "@/context/VoiceContext";
import { pausedLine, useWhoSpoke } from "@/lib/whoSpoke";

/**
 * Two things hands-free has to be able to say without speaking, since somebody
 * else is: that it is paused, and that it left words out because they did not
 * sound like the person it knows. Both can be undone with one tap.
 */
export default function HandsFreeNote({ className = "" }: { className?: string }) {
  const { handsFree } = useVoice();
  const { ignored } = useWhoSpoke();
  if (!handsFree.active || (!handsFree.paused && !ignored)) return null;
  const paused = handsFree.paused;
  return (
    <div className={`flex items-center gap-2 rounded-xl bg-surface-container-high px-3 py-1.5 ${className}`} role="status" data-hands-free-note>
      <span className="material-symbols-outlined text-[20px] text-accent shrink-0" aria-hidden>{paused ? "pause" : "voice_over_off"}</span>
      <p className="flex-1 min-w-0 text-sm font-body text-foreground">
        {paused ? pausedLine(paused) : <>That didn't sound like you: <span className="text-muted-foreground">“{ignored!.text.length > 70 ? `${ignored!.text.slice(0, 67)}…` : ignored!.text}”</span></>}
      </p>
      <button
        type="button"
        onClick={paused ? handsFree.resume : handsFree.itWasMe}
        className="shrink-0 min-h-10 px-3 rounded-lg text-sm font-body font-medium text-accent hover:bg-accent/10 transition-colors"
      >
        {paused ? "Carry on" : "It was me"}
      </button>
    </div>
  );
}
