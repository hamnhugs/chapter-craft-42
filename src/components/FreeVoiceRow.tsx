import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { chooseVoice, chosenVoice, dressVoice, freeVoices } from "@/lib/freeVoice";

/** Settings → Voice: which of this device's own voices reads aloud. */
export default function FreeVoiceRow() {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(freeVoices);
  const [uri, setUri] = useState(chosenVoice);
  useEffect(() => {
    const s = window.speechSynthesis;
    if (!s) return;
    const read = () => setVoices(freeVoices());
    read();
    s.addEventListener?.("voiceschanged", read);
    return () => { s.removeEventListener?.("voiceschanged", read); s.cancel(); };
  }, []);
  const play = () => {
    const s = window.speechSynthesis;
    if (!s) return;
    s.cancel();
    s.speak(dressVoice(new SpeechSynthesisUtterance("Hello, it's Bookworm. This is how I sound when I read to you.")));
  };
  return (
    <span className="flex items-center gap-2">
      {voices.length > 1 && (
        <select
          value={voices.some((v) => v.voiceURI === uri) ? uri : ""}
          onChange={(e) => { setUri(e.target.value); chooseVoice(e.target.value); play(); }}
          aria-label="Free voice"
          className="h-10 w-44 rounded-lg border border-outline-variant/20 bg-surface-container-high px-3 text-sm text-foreground sm:w-52"
        >
          <option value="">Best one ({voices[0].name.replace(/\s*\(.*\)$/, "")})</option>
          {voices.slice(0, 30).map((v) => <option key={v.voiceURI} value={v.voiceURI}>{v.name}</option>)}
        </select>
      )}
      <Button size="sm" variant="outline" onClick={play} aria-label="Hear the free voice"><span className="material-symbols-outlined text-base" aria-hidden>play_arrow</span></Button>
    </span>
  );
}
