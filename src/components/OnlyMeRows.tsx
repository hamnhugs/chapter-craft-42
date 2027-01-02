import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Row } from "@/components/settings/SettingsUI";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useVoice } from "@/context/VoiceContext";
import { onNative, sendNative } from "@/lib/nativeShell";
import { useVoicePrefs, voicePrefs } from "@/lib/voicePrefs";
import { useWhoSpoke, whoSpoke } from "@/lib/whoSpoke";

/** Ordinary sentences, long enough to say something about a voice, with most
 *  of the sounds of English between them. */
export const LINES = [
  "I like to read by the window when the house is quiet and the kettle is on.",
  "Please find the page where the old sailor tells them about the storm.",
  "My favourite chapter is the one with five brothers, a judge and a fox.",
  "Would you read that part again, a little slower, and then ask me about it?",
];

const WHY: Record<string, string> = {
  short: "I didn't catch enough of that. Try once more, somewhere quieter.",
  mixed: "Those didn't sound like one person. Try once more, on your own.",
  save: "This phone wouldn't save it. Try once more.",
};

/** The little of the recogniser this needs (TypeScript has no type for it). */
interface Listener { continuous: boolean; onerror: ((e: { error?: string }) => void) | null; onend: (() => void) | null; start(): void; abort(): void }

/** Reading four sentences, so that it knows one voice from another. */
export function TeachVoice({ onClose }: { onClose: () => void }) {
  const { handsFree } = useVoice();
  const [done, setDone] = useState(0);
  const [note, setNote] = useState("");
  const [round, setRound] = useState(0);
  const closed = useRef(false);
  const close = useRef(onClose);
  close.current = onClose;
  const stopTalking = useRef(handsFree.stop);

  useEffect(() => {
    const SR = (window as unknown as { SpeechRecognition?: new () => Listener }).SpeechRecognition;
    if (!SR) return;
    stopTalking.current(); // one microphone, one listener
    let over = false, rec: Listener | null = null, again = 0;
    setDone(0);
    whoSpoke.setLearning(true);
    sendNative({ type: "voice-learn", step: "start" });
    const offs = [
      onNative("final", (m) => {
        const n = Number((m.voice as { learned?: number } | null)?.learned ?? NaN);
        if (over || Number.isNaN(n)) return;
        setDone((was) => { setNote(n > was ? "" : "A bit longer, please: the whole sentence in one go."); return Math.max(was, n); });
        if (n >= LINES.length) { over = true; sendNative({ type: "voice-learn", step: "keep" }); }
      }),
      onNative("voiceprint", (m) => {
        if (closed.current) return;
        if (m.on === true && !m.why) { toast.success("Got it. In hands-free I'll answer only you."); voicePrefs.set("onlyMe", true); close.current(); return; }
        setNote(WHY[String(m.why)] ?? WHY.short);
        setRound((r) => r + 1); // from the first sentence again
      }),
    ];
    const open = () => {
      if (closed.current || over) return;
      rec = new SR();
      rec.continuous = true;
      rec.onerror = (e) => { if (e.error === "not-allowed") { over = true; setNote("BookWorm needs the microphone for this. Allow it in Android's settings."); } };
      rec.onend = () => { if (!closed.current && !over) again = window.setTimeout(open, 400); };
      try { rec.start(); } catch { again = window.setTimeout(open, 400); }
    };
    open();
    return () => {
      over = true;
      window.clearTimeout(again);
      for (const off of offs) off();
      if (rec) { rec.onend = null; rec.abort(); }
      sendNative({ type: "voice-learn", step: "stop" });
      whoSpoke.setLearning(false);
    };
  }, [round]);
  useEffect(() => { closed.current = false; return () => { closed.current = true; }; }, []);

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Read these out loud</DialogTitle>
          <DialogDescription>In your usual voice, one sentence at a time, with a short stop after each. What it learns stays on this phone.</DialogDescription>
        </DialogHeader>
        <ol className="space-y-2">
          {LINES.map((line, i) => (
            <li key={line} aria-current={i === done ? "step" : undefined} className={`flex gap-2 rounded-xl px-3 py-2 font-body ${i === done ? "bg-accent/10 text-foreground" : "text-muted-foreground"}`}>
              <span className="material-symbols-outlined text-[20px] shrink-0" aria-hidden>{i < done ? "check_circle" : i === done ? "mic" : "radio_button_unchecked"}</span>
              <span>{line}</span>
            </li>
          ))}
        </ol>
        <p role="status" className="min-h-5 text-sm text-muted-foreground">{note || (done ? `${Math.min(done, LINES.length)} of ${LINES.length}` : "Listening…")}</p>
      </DialogContent>
    </Dialog>
  );
}

/** Settings → Voice, in the Android app: hands-free around other people. */
export default function OnlyMeRows() {
  const who = useWhoSpoke();
  const prefs = useVoicePrefs();
  const [teaching, setTeaching] = useState(false);
  return (
    <>
      <Row
        id="only-me"
        label="Only answer my voice"
        description={!who.can ? "Needs the newest BookWorm app." : !who.taught ? "Read four sentences once, and other people are left out." : prefs.onlyMe ? "On: other people are left out." : "Off: it answers anyone."}
        more="The phone compares each voice it hears with yours, on the phone itself. What it learned about your voice is kept on this phone only and is not backed up. Very short words are hard to tell apart, so a quick “yes” from someone else can still get through."
      >
        {who.can && who.taught
          ? <Switch checked={prefs.onlyMe} onCheckedChange={(on) => voicePrefs.set("onlyMe", on)} aria-label="Only answer my voice" />
          : <Button size="sm" variant="outline" disabled={!who.can} onClick={() => setTeaching(true)}>Teach it</Button>}
      </Row>
      {who.can && who.taught && (
        <>
          <Row id="auto-pause" label="Pause when I talk to someone" description="Someone beside you, back and forth. Say “I'm back” to carry on." more="Voices from across the room are ignored. When someone close by and you answer each other a few times in a row, hands-free pauses by itself. While it is paused it listens for “I'm back” or “okay BookWorm” and nothing else.">
            <Switch checked={prefs.onlyMe && prefs.autoPause} disabled={!prefs.onlyMe} onCheckedChange={(on) => voicePrefs.set("autoPause", on)} aria-label="Pause when I talk to someone" />
          </Row>
          <Row id="my-voice" label="My voice" description="Teach it again if it often leaves you out.">
            <span className="flex gap-2">
              <Button size="sm" variant="outline" onClick={() => setTeaching(true)}>Teach again</Button>
              <Button size="sm" variant="ghost" onClick={() => sendNative({ type: "voice-forget" })}>Forget</Button>
            </span>
          </Row>
        </>
      )}
      <Row id="earbud-tap" label="Earbud tap pauses" description={who.earbud ? "Tap once to pause hands-free, again to carry on." : "Needs the newest BookWorm app."} more="While hands-free is on, the play and pause tap on your earbuds goes to BookWorm instead of your music.">
        <Switch checked={who.earbud && prefs.earbudTap} disabled={!who.earbud} onCheckedChange={(on) => voicePrefs.set("earbudTap", on)} aria-label="Earbud tap pauses" />
      </Row>
      {teaching && <TeachVoice onClose={() => setTeaching(false)} />}
    </>
  );
}
