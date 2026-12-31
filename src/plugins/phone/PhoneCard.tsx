import React, { useEffect, useState, useSyncExternalStore } from "react";
import type { WidgetCardProps, WidgetCardRecord } from "@/plugins/types";
import { doOnPhone, offers, type PhoneDoneData, type PhoneOfferData, type PhoneSource, type PhoneWalkData } from "@/lib/phoneTool";
import { walk, type WalkState } from "@/lib/phone/walk";
import type { ProgramCardData } from "@/lib/phone/programTypes";
import ProgramCard from "./ProgramCard";
import ScreenCard, { screenSummary } from "./ScreenCard";

/**
 * What the phone did, what it could do if you say so, and the steps being
 * walked through. The words on an offer come from lib/phoneTool.ts, never from
 * the model: it is the one thing between a line in a book and the phone.
 */

const ICON: Record<string, string> = {
  open_app: "open_in_new", directions: "directions", timer: "timer", alarm: "alarm", event: "event", call: "call", text: "sms",
  play: "music_note", media: "music_note", volume: "volume_up", flashlight: "flashlight_on", show_alarms: "alarm", status: "battery_full",
};
const UNDO_MS = 5 * 60_000;
const Icon: React.FC<{ name: string }> = ({ name }) => <span className="material-symbols-outlined cc-widget-card-icon" aria-hidden>{name}</span>;

export function phoneSummary(record: WidgetCardRecord): string {
  if (record.kind === "done") return (record.data as PhoneDoneData).line;
  if (record.kind === "offer") return (record.data as PhoneOfferData).line;
  if (record.kind.startsWith("screen")) return screenSummary(record);
  if (record.kind.startsWith("program")) {
    const { name } = (record.data as ProgramCardData).program;
    return record.kind === "program-run" ? `Ran “${name}”` : `Program “${name}”`;
  }
  const { plan } = record.data as PhoneWalkData;
  return `${plan.title}: ${plan.steps.length} ${plan.steps.length === 1 ? "step" : "steps"}`;
}

const BookButton: React.FC<{ source?: PhoneSource; open: (id: string) => void }> = ({ source, open }) =>
  source?.id ? <button type="button" className="cc-widget-btn" onClick={() => open(source.id!)}>Open book</button> : null;

const Done: React.FC<WidgetCardProps> = ({ record, live, host }) => {
  const d = record.data as PhoneDoneData;
  const [undone, setUndone] = useState("");
  const fresh = live && Date.now() - record.at < UNDO_MS;
  return (
    <div className="cc-widget-card cc-widget-card--line" data-live={live || undefined} data-kind="done">
      <Icon name={d.ok ? ICON[d.action] ?? "smartphone" : "error"} />
      <span className="cc-widget-card-line" role={d.ok ? undefined : "alert"}>{undone || d.line}</span>
      {live && d.ok && <BookButton source={d.source} open={host.openBook} />}
      {fresh && d.undo && !undone && (
        <button type="button" className="cc-widget-btn" onClick={() => void doOnPhone(d.undo!.action, d.undo!.fields).then((r) => setUndone(r.answer.ok ? `Put back. ${r.line}` : r.line))}>Undo</button>
      )}
    </div>
  );
};

const Offer: React.FC<WidgetCardProps> = ({ record, live, host }) => {
  const d = record.data as PhoneOfferData;
  const outcome = useSyncExternalStore(offers.subscribe, () => offers.outcome(d.offerId), () => undefined);
  if (!live || outcome) {
    return (
      <div className="cc-widget-card cc-widget-card--line" data-live={live || undefined} data-kind="offer">
        <Icon name={ICON[d.action] ?? "smartphone"} />
        <span className="cc-widget-card-line" aria-live="polite">{outcome || d.line}</span>
        {live && <BookButton source={d.source} open={host.openBook} />}
      </div>
    );
  }
  return (
    <div className="cc-widget-card" data-live data-kind="offer">
      <div className="cc-widget-card-head">
        <Icon name={ICON[d.action] ?? "smartphone"} />
        <span className="cc-widget-card-title cc-phone-wrap">{d.line}</span>
      </div>
      <p className="cc-phone-why">{d.why} Tap, or say “do it”.</p>
      <div className="cc-widget-card-actions">
        <button type="button" className="cc-widget-btn cc-widget-btn--main" disabled={outcome === ""} onClick={() => void offers.accept(d)}>{d.button}</button>
        <BookButton source={d.source} open={host.openBook} />
      </div>
    </div>
  );
};

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
};

const useWalk = (): WalkState | null => useSyncExternalStore(walk.subscribe, walk.get, () => null);

const Count: React.FC<{ s: WalkState }> = ({ s }) => {
  const [, tick] = useState(0);
  useEffect(() => {
    if (s.phase !== "counting") return;
    const t = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(t);
  }, [s.phase, s.endsAt]);
  const total = (s.plan.steps[s.index].seconds ?? 0) * 1000;
  const left = s.phase === "counting" && s.endsAt ? s.endsAt - Date.now() : s.left ?? total;
  if (!total) return null;
  return (
    <div className="cc-phone-count" data-phase={s.phase}>
      <span className="cc-phone-clock" role="timer">{clock(left)}</span>
      <span className="cc-phone-track" aria-hidden><span style={{ transform: `scaleX(${Math.min(1, Math.max(0, 1 - left / total))})` }} /></span>
    </div>
  );
};

const Walk: React.FC<WidgetCardProps> = ({ record, live, host }) => {
  const { walkId, plan } = record.data as PhoneWalkData;
  const now = useWalk();
  const s = now?.id === walkId ? now : null;
  const on = !!s && s.phase !== "ready" && s.phase !== "done";
  const from = plan.book ? `${plan.book.title}${plan.page ? `, page ${plan.page}` : ""}` : "";
  const start = () => (s ? walk.start() : walk.load(walkId, plan, true));
  // Still talking you through it: the card stays whole even with newer ones below.
  if (!live && !on) {
    return (
      <div className="cc-widget-card cc-widget-card--line" data-kind="walk">
        <Icon name="directions_walk" />
        <span className="cc-widget-card-line">{phoneSummary(record)}</span>
        <button type="button" className="cc-widget-btn" onClick={start}>Again</button>
      </div>
    );
  }
  if (!on) {
    return (
      <div className="cc-widget-card" data-live data-kind="walk">
        <div className="cc-widget-card-head">
          <Icon name={s?.phase === "done" ? "task_alt" : "directions_walk"} />
          <span className="cc-widget-card-title cc-phone-wrap">{plan.title}</span>
        </div>
        <p className="cc-phone-why">{plan.steps.length} {plan.steps.length === 1 ? "step" : "steps"}{from ? ` from ${from}` : ""}.</p>
        <div className="cc-widget-card-actions">
          <button type="button" className="cc-widget-btn cc-widget-btn--main" onClick={start}>{s?.phase === "done" ? "Again" : "Start"}</button>
          {plan.book && <button type="button" className="cc-widget-btn" onClick={() => host.openBook(plan.book!.id)}>Open book</button>}
        </div>
      </div>
    );
  }
  const step = plan.steps[s!.index];
  const next = plan.steps[s!.index + 1];
  return (
    <div className="cc-widget-card" data-live data-kind="walk">
      <div className="cc-widget-card-head">
        <Icon name="directions_walk" />
        <span className="cc-widget-card-title cc-phone-wrap">{plan.title}</span>
        <span className="cc-phone-place">{s!.index + 1} of {plan.steps.length}</span>
      </div>
      <p className="cc-phone-step" aria-live="polite">{step.say}</p>
      {plan.check?.includes(s!.index + 1) && <p className="cc-phone-why cc-phone-check">This time is not on the page. Check it first.</p>}
      <Count s={s!} />
      {next && <p className="cc-phone-why">Then: {next.say}</p>}
      <div className="cc-widget-card-actions cc-phone-controls">
        <button type="button" className="cc-widget-btn" aria-label="Step back" onClick={() => walk.command("back")}><span className="material-symbols-outlined" aria-hidden>skip_previous</span></button>
        <button type="button" className="cc-widget-btn" onClick={() => walk.command(s!.phase === "paused" ? "resume" : "pause")}>{s!.phase === "paused" ? "Resume" : "Pause"}</button>
        <button type="button" className="cc-widget-btn cc-widget-btn--main" onClick={() => walk.command("next")}>{next ? "Next" : "Finish"}</button>
        <button type="button" className="cc-widget-btn" onClick={() => walk.command("stop")}>Stop</button>
      </div>
    </div>
  );
};

const PhoneCard: React.FC<WidgetCardProps> = (p) => (p.record.kind.startsWith("screen") ? <ScreenCard {...p} /> : p.record.kind.startsWith("program") ? <ProgramCard {...p} /> : p.record.kind === "walk" ? <Walk {...p} /> : p.record.kind === "offer" ? <Offer {...p} /> : <Done {...p} />);
export default PhoneCard;
