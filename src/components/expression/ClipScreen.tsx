import React, { useCallback, useEffect, useRef, useState } from "react";
import type { Clip } from "@/lib/expression/clips";

/**
 * Bookworm's pop-up screen showing a moment of old film instead of a drawing.
 * Same manners as FlickScreen: flips open, runs twice, rests on its last
 * picture, a tap runs it again or stops it. Nothing is downloaded but the small
 * still until it first plays; if the browser will not start it, the still (the
 * strongest frame) is the joke, and a tap plays it.
 */
const ClipScreen: React.FC<{ clip: Clip; play: boolean }> = ({ clip, play }) => {
  const video = useRef<HTMLVideoElement>(null);
  const rounds = useRef(0); // showings left, this one included
  const seen = useRef(false);
  const [running, setRunning] = useState(false);
  const src = `${import.meta.env.BASE_URL}clips/${clip.id}`;

  const stop = useCallback(() => { rounds.current = 0; video.current?.pause(); setRunning(false); }, []);

  /** Plays only while wanted, on screen and in a visible page; else waits where it is. */
  const sync = useCallback(() => {
    const v = video.current;
    if (!v) return;
    if (!rounds.current || !seen.current || document.hidden) { v.pause(); return; }
    v.muted = true;
    // AbortError is our own pause arriving first; anything else is a refusal.
    v.play()?.catch((e: unknown) => { if ((e as Error)?.name !== "AbortError") stop(); });
  }, [stop]);

  const run = useCallback((n: number) => {
    const v = video.current;
    if (!v) return;
    if (v.currentTime) v.currentTime = 0;
    rounds.current = n;
    setRunning(true);
    sync();
  }, [sync]);

  const ended = () => {
    rounds.current = Math.max(0, rounds.current - 1);
    if (rounds.current) sync(); // play() on an ended film starts it over
    else setRunning(false);
  };

  useEffect(() => {
    const v = video.current;
    if (!v) return;
    const look = new IntersectionObserver(([e]) => { seen.current = e.isIntersecting; sync(); });
    look.observe(v);
    document.addEventListener("visibilitychange", sync);
    return () => { look.disconnect(); document.removeEventListener("visibilitychange", sync); };
  }, [sync]);

  useEffect(() => {
    if (!play) return;
    const t = setTimeout(() => run(2), 260);
    return () => { clearTimeout(t); stop(); };
  }, [play, clip.id, run, stop]);

  const tap = (e: React.MouseEvent) => {
    e.stopPropagation();
    const v = video.current;
    if (!running) { seen.current = true; run(1); return; }
    stop();
    if (v && Number.isFinite(v.duration)) v.currentTime = v.duration;
  };

  return (
    <button type="button" className="lb-screen" data-open={play ? "now" : "was"} onClick={tap}
      aria-label={`${running ? "Stop" : "Play"} Bookworm's film clip: ${clip.says}. From ${clip.film}, ${clip.year}`}>
      <video ref={video} src={`${src}.mp4`} poster={`${src}.jpg`} preload="none" muted playsInline disablePictureInPicture
        onEnded={ended} onError={stop} aria-hidden tabIndex={-1}
        style={{ display: "block", width: "100%", aspectRatio: "16 / 10", objectFit: "cover", borderRadius: 7, background: "#0d0b12", pointerEvents: "none" }} />
      <span className="lb-screen-title" aria-hidden><span className="material-symbols-outlined">{running ? "stop" : "replay"}</span>{clip.by}, {clip.year}</span>
    </button>
  );
};
export default ClipScreen;
