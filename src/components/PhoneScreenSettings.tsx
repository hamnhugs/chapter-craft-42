import React, { useEffect, useState } from "react";
import { Group, Row } from "@/components/settings/SettingsUI";
import { sayTime, schedules, useSchedules, type Schedule } from "@/lib/phone/schedules";
import { checkHands, screen, useHandsOn, useScreenLinked } from "@/lib/phone/screenLink";
import { programStore } from "@/lib/phone/programs";
import { AutoSwitch } from "@/plugins/phone/ScreenCard";

const does = (s: Schedule) => ("program" in s.run ? `Runs “${programStore.byId(s.run.program)?.name ?? "a deleted program"}”` : s.run.text ? `“${s.run.text}”` : s.run.hint || s.run.said);

/** Settings → Voice: Bookworm using the phone's screen. Only in the Android app. */
const PhoneScreenSettings: React.FC = () => {
  const linked = useScreenLinked();
  const hands = useHandsOn();
  const list = useSchedules();
  const [note, setNote] = useState("");
  // Coming back from Android's settings.
  useEffect(() => {
    if (!linked) return;
    const look = () => { if (document.visibilityState === "visible") void checkHands(); };
    look();
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [linked]);
  if (!linked) return null;
  return (
    <div id="set-phone-screen" className="scroll-mt-4 space-y-4">
      <Group title="Use the phone's screen">
        <Row
          label="Screen control"
          description={hands ? "On: Bookworm can tap, type and read in your apps when you ask." : "Off. Android needs you to switch it on once: choose Bookworm there and turn it on."}
          more="Bookworm looks at the screen only while it is doing something you asked for. What it reads goes to the AI model you chose for Chat. A bar with Stop is on the screen the whole time, and holding the volume down button for two seconds stops it too. It never works in banks, wallets, password managers or Android's settings, and never types a password."
        >
          <button type="button" className="cc-widget-btn cc-widget-btn--main min-h-11" onClick={() => void screen.settings().then((a) => setNote(a.ok ? "" : a.error))}>{hands ? "Open" : "Turn on"}</button>
        </Row>
        {hands && (
          <Row
            stack
            label="Auto mode"
            description="It does what you ask without stopping to check. It still asks about money, and about anything you didn't mention. Or say “take over”, and “ask me first” to end it."
          >
            <AutoSwitch />
          </Row>
        )}
        {note && <p role="status" className="px-4 py-3 text-xs">{note}</p>}
      </Group>
      <Group title="Scheduled on this phone">
        {list.length === 0 && <p className="cc-prog-empty">Nothing yet. Say “every weekday at 6 pm run Morning post”, or “post this to Instagram tomorrow at 6 pm”.</p>}
        {list.map((s) => (
          <Row key={s.id} label={s.name} description={<><span className="block">{s.nextAt ? sayTime(s.when) : "Over"}</span><span className="block whitespace-pre-wrap">{does(s)}</span>{s.last && <span className="block">Last time: {s.last.line}</span>}</>}>
            <button type="button" className="cc-widget-btn min-h-11" aria-label={`${s.nextAt ? "Cancel" : "Clear"} ${s.name}`} onClick={() => schedules.cancel(s.id)}>{s.nextAt ? "Cancel" : "Clear"}</button>
          </Row>
        ))}
      </Group>
    </div>
  );
};

export default PhoneScreenSettings;
