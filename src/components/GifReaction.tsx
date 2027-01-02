// The reply's reaction GIF (lib/gifReactions.ts), with Giphy's credit as its
// terms ask. With reduced motion on it waits for a tap, like the welcome GIF.
import React, { useMemo, useState } from "react";
import { isGiphyMedia, type GifShown } from "@/lib/gifReactions";

export const GifReaction: React.FC<{ gif: GifShown }> = ({ gif }) => {
  const [revealed, setRevealed] = useState(false);
  const still = useMemo(
    () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
    [],
  );
  if (!isGiphyMedia(gif.url)) return null;
  const h = Math.min(160, gif.height || 160);
  const w = Math.round((gif.width || h) * (h / (gif.height || h)));
  return (
    <figure className="mt-2 mb-1 inline-block max-w-full">
      {still && !revealed ? (
        <button
          onClick={() => setRevealed(true)}
          style={{ width: w, height: h }}
          className="max-w-full rounded-xl bg-surface-container-high border border-outline-variant/20 flex flex-col items-center justify-center gap-1 text-on-surface-variant hover:text-primary transition-colors"
        >
          <span className="material-symbols-outlined text-2xl" aria-hidden>play_circle</span>
          <span className="text-[10px] font-bold uppercase tracking-widest">Show GIF</span>
        </button>
      ) : (
        <img
          src={gif.url}
          alt={gif.title || "Reaction GIF"}
          width={w}
          height={h}
          loading="lazy"
          referrerPolicy="no-referrer"
          className="max-w-full h-auto rounded-xl bg-surface-container-high"
        />
      )}
      <figcaption className="mt-0.5 text-[10px] text-on-surface-variant/70">Powered by GIPHY</figcaption>
    </figure>
  );
};
