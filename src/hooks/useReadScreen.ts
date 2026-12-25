import { useCallback, useEffect, useRef, useState } from "react";

const KEY = "cc_setup_listen";

/** Reads the walkthrough aloud with the device's own voice: free, no key, and
 *  the way in for anyone who finds reading hard. Off until asked for, then it
 *  carries on from screen to screen. */
export function useReadScreen(text: string, open: boolean) {
  const synth = typeof window === "undefined" ? undefined : window.speechSynthesis;
  const [can, setCan] = useState(false);
  const [on, setOn] = useState(() => { try { return sessionStorage.getItem(KEY) === "1"; } catch { return false; } });

  // A browser can have the feature and no voice to use with it.
  useEffect(() => {
    if (!synth || !open) return;
    const look = () => setCan(synth.getVoices().length > 0);
    look();
    synth.addEventListener?.("voiceschanged", look);
    return () => synth.removeEventListener?.("voiceschanged", look);
  }, [synth, open]);

  const mine = useRef(false);
  useEffect(() => {
    if (!synth || !can || !on || !open || !text) return;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = 0.95;
    mine.current = true;
    synth.speak(u);
    return () => { if (mine.current) { mine.current = false; synth.cancel(); } };
  }, [synth, can, on, open, text]);

  const toggle = useCallback(() => setOn((was) => {
    try { sessionStorage.setItem(KEY, was ? "0" : "1"); } catch { /* this visit only */ }
    return !was;
  }), []);
  return { can, on, toggle };
}
