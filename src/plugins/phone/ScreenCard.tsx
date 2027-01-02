import React, { useState, useSyncExternalStore } from "react";
import type { WidgetCardProps, WidgetCardRecord } from "@/plugins/types";
import { dueNow } from "@/lib/phone/schedules";
import { screenAgent, type AgentRun } from "@/lib/phone/screenAgent";
import { autoMode, useAutoUntil } from "@/lib/phone/screenGrant";
import { screen, useHandsOn, useScreenLinked } from "@/lib/phone/screenLink";
import { approveSchedule, dropSchedule, dropTask, keepAs, setAuto, startTask, useOutcome, type ScreenDueData, type ScreenOfferData, type ScreenRunData, type ScreenScheduleData } from "@/lib/phoneScreenTool";
import ProgramCard from "./ProgramCard";
import { ProgramSteps } from "./ProgramList";

/**
 * Using the phone's screen: a task waiting to start, one going on, a question
 * it has, and something to be scheduled. Everything that will be posted is on
 * the card word for word. docs/screen-control/README.md
 */

const Icon: React.FC<{ name: string }> = ({ name }) => <span className="material-symbols-outlined cc-widget-card-icon" aria-hidden>{name}</span>;
const Line: React.FC<{ icon: string; kind: string; children: React.ReactNode }> = ({ icon, kind, children }) => (
  <div className="cc-widget-card cc-widget-card--line" data-kind={kind}><Icon name={icon} /><span className="cc-widget-card-line">{children}</span></div>
);
const Btn: React.FC<{ onClick: () => void; main?: boolean; stop?: boolean; children: React.ReactNode }> = ({ onClick, main, stop, children }) => (
  <button type="button" className={`cc-widget-btn${main ? " cc-widget-btn--main" : ""}${stop ? " cc-screen-stop" : ""}`} onClick={onClick}>{children}</button>
);
const Warnings: React.FC<{ lines: string[] }> = ({ lines }) => <>{lines.map((l) => <p key={l} className="cc-phone-why cc-phone-check">{l}</p>)}</>;
const lastSaid = (said: string) => said.split(" . ").pop() ?? said;

export const useScreenRun = (): AgentRun | null => useSyncExternalStore(screenAgent.subscribe, screenAgent.get, () => null);

export function screenSummary(record: WidgetCardRecord): string {
  switch (record.kind) {
    case "screen-offer": return `On the screen: ${lastSaid((record.data as ScreenOfferData).said)}`;
    case "screen-run": return `On the screen: ${lastSaid((record.data as ScreenRunData).said)}`;
    case "screen-schedule": { const d = record.data as ScreenScheduleData; return `${d.schedule.name}: ${d.time}`; }
    case "screen-due": return (record.data as ScreenDueData).due.line;
    default: return "Using the phone's screen";
  }
}

const Offer: React.FC<WidgetCardProps> = ({ record, host }) => {
  const d = record.data as ScreenOfferData;
  const run = useScreenRun();
  const outcome = useOutcome(d.offerId);
  const hands = useHandsOn();
  if (run?.task.id === d.offerId) return <Going run={run} host={host} />;
  if (outcome) return <Line icon="touch_app" kind="screen-offer">{outcome}</Line>;
  return (
    <div className="cc-widget-card" data-live data-kind="screen-offer">
      <div className="cc-widget-card-head"><Icon name="touch_app" /><span className="cc-widget-card-title cc-phone-wrap">{d.hint || lastSaid(d.said)}</span></div>
      {d.text && <blockquote className="cc-screen-text">{d.text}</blockquote>}
      <Warnings lines={d.warn} />
      {hands ? (
        <>
          <p className="cc-phone-why">I'll ask before anything is posted, sent or deleted. In auto mode I only ask about what you didn't mention, and about money.</p>
          <div className="cc-screen-actions">
            <Btn main onClick={() => startTask(d)}>Start</Btn>
            {!autoMode.on() && <Btn onClick={() => startTask(d, true)}>Start in auto mode</Btn>}
            <Btn onClick={() => dropTask(d)}>No</Btn>
          </div>
        </>
      ) : <TurnOn />}
    </div>
  );
};

/** A run, while it goes and when it is over. */
export const Going: React.FC<{ run: AgentRun; host: WidgetCardProps["host"] }> = ({ run, host }) => {
  const [kept, setKept] = useState<ReturnType<typeof keepAs> | null>(null);
  const [name, setName] = useState<string | null>(null);
  const on = !["done", "stopped", "failed"].includes(run.phase);
  const q = run.question;
  const keep = () => { setKept(keepAs(name!.trim())); setName(null); };
  return (
    <div className="cc-widget-card" data-live data-kind="screen-run">
      <div className="cc-widget-card-head">
        <Icon name={run.phase === "done" ? "task_alt" : on ? "touch_app" : "error"} />
        <span className="cc-widget-card-title cc-phone-wrap">{lastSaid(run.task.said)}</span>
      </div>
      <p className="cc-phone-step" aria-live="polite">{q ? q.text : run.line}</p>
      {q?.kind === "open" && <p className="cc-phone-why">Say your answer, or type it in Chat.</p>}
      {on ? (
        <div className="cc-screen-actions">
          {q?.kind === "yesno" && <><Btn main onClick={() => screenAgent.answer("yes")}>Yes</Btn><Btn onClick={() => screenAgent.answer("no")}>No</Btn></>}
          <Btn stop onClick={() => screenAgent.stop()}>Stop</Btn>
        </div>
      ) : run.phase === "done" && run.steps.length > 0 && !run.cannotKeep && !run.task.repairs && !kept?.widget && (
        name === null ? (
          <div className="cc-widget-card-actions cc-phone-controls"><Btn onClick={() => setName("")}>Save as a program</Btn></div>
        ) : (
          <form className="cc-widget-card-actions cc-phone-controls" onSubmit={(e) => { e.preventDefault(); if (name.trim()) keep(); }}>
            <input autoFocus aria-label="Name of the program" placeholder="Its name" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-lg border border-outline-variant/40 bg-transparent px-3 text-base" />
            <button type="submit" className="cc-widget-btn cc-widget-btn--main" disabled={!name.trim()}>Next</button>
          </form>
        )
      )}
      {!on && kept && (kept.widget ? <ProgramCard record={kept.widget} live host={host} /> : <p role="alert" className="cc-phone-why cc-phone-check">{kept.line}</p>)}
      {run.log.length > 0 && (
        <details className="cc-screen-did">
          <summary>What I did ({run.log.length})</summary>
          <ol>{run.log.map((l, i) => <li key={i} data-failed={!l.worked || undefined}>{l.line}</li>)}</ol>
        </details>
      )}
    </div>
  );
};

const Run: React.FC<WidgetCardProps> = ({ record, host }) => {
  const d = record.data as ScreenRunData;
  const run = useScreenRun();
  const outcome = useOutcome(d.taskId);
  return run?.task.id === d.taskId ? <Going run={run} host={host} /> : <Line icon="touch_app" kind="screen-run">{lastSaid(d.said)}{outcome ? `. ${outcome}` : ""}</Line>;
};

const Plan: React.FC<WidgetCardProps> = ({ record }) => {
  const d = record.data as ScreenScheduleData;
  const outcome = useOutcome(d.schedule.id);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const run = d.schedule.run;
  if (outcome) return <Line icon="schedule" kind="screen-schedule">{d.schedule.name}: {outcome}</Line>;
  return (
    <div className="cc-widget-card" data-live data-kind="screen-schedule">
      <div className="cc-widget-card-head"><Icon name="schedule" /><span className="cc-widget-card-title cc-phone-wrap">{d.schedule.name}</span></div>
      <p className="cc-phone-step">{d.time}</p>
      {"said" in run && <p className="cc-phone-why">{run.hint || lastSaid(run.said)}</p>}
      {"said" in run && run.text && <blockquote className="cc-screen-text">{run.text}</blockquote>}
      {d.lines && <ProgramSteps lines={d.lines} uses={[]} />}
      <Warnings lines={d.warn} />
      <p className="cc-phone-why">{"said" in run ? "Then I do it without asking, except for money and anything you didn't ask for. " : ""}The phone has to be unlocked. If it is locked, I wait until you unlock it.</p>
      <div className="cc-screen-actions">
        <button type="button" className="cc-widget-btn cc-widget-btn--main" disabled={busy} onClick={() => { setBusy(true); void approveSchedule(d).then(setNote).finally(() => setBusy(false)); }}>Schedule</button>
        <Btn onClick={() => dropSchedule(d)}>No</Btn>
      </div>
      <p className="cc-phone-why cc-prog-note" role="status">{note}</p>
    </div>
  );
};

const DueCard: React.FC<WidgetCardProps> = ({ record }) => {
  const d = (record.data as ScreenDueData).due;
  const now = useSyncExternalStore(dueNow.subscribe, dueNow.get, () => null);
  if (now?.item.id !== d.item.id || now.at !== d.at) return <Line icon="schedule" kind="screen-due">{d.item.name}</Line>;
  return (
    <div className="cc-widget-card" data-live data-kind="screen-due">
      <div className="cc-widget-card-head"><Icon name="schedule" /><span className="cc-widget-card-title cc-phone-wrap">{d.item.name}</span></div>
      <p className="cc-phone-step" aria-live="polite">{d.line}</p>
      <div className="cc-screen-actions">
        <Btn main onClick={() => dueNow.answer("yes")}>{d.phase === "ask" ? "Yes" : "Start now"}</Btn>
        <Btn stop={d.phase === "notice"} onClick={() => dueNow.answer("no")}>{d.phase === "ask" ? "No" : "Stop"}</Btn>
      </div>
    </div>
  );
};

/** The one switch that is Android's to turn. */
export const TurnOn: React.FC = () => {
  const [note, setNote] = useState("");
  return (
    <>
      <p className="cc-phone-why">First switch it on in Android, once: open the settings, choose Bookworm, and turn it on.</p>
      <div className="cc-screen-actions"><Btn main onClick={() => void screen.settings().then((a) => setNote(a.ok ? "" : a.error))}>Open Android settings</Btn></div>
      <p className="cc-phone-why cc-prog-note" role="status">{note}</p>
    </>
  );
};

export const AutoSwitch: React.FC = () => {
  const until = useAutoUntil();
  return (
    <>
      <p className="cc-phone-step" role="status">{until ? `Auto mode is on until ${new Date(until).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : "Auto mode is off"}</p>
      <div className="cc-screen-actions">
        {until ? <Btn stop onClick={() => setAuto(false)}>Turn off</Btn> : [1, 2, 4].map((h) => <Btn key={h} main={h === 1} onClick={() => setAuto(true, h * 60)}>{h} {h === 1 ? "hour" : "hours"}</Btn>)}
      </div>
    </>
  );
};

const Auto: React.FC<WidgetCardProps> = ({ live }) => {
  const linked = useScreenLinked();
  const hands = useHandsOn();
  if (!live || !linked) return <Line icon="touch_app" kind="screen-auto">Using the phone's screen</Line>;
  return <div className="cc-widget-card" data-live data-kind="screen-auto">{hands ? <AutoSwitch /> : <TurnOn />}</div>;
};

const CARDS: Record<string, React.FC<WidgetCardProps>> = { "screen-offer": Offer, "screen-run": Run, "screen-schedule": Plan, "screen-due": DueCard, "screen-auto": Auto };
const ScreenCard: React.FC<WidgetCardProps> = (p) => { const C = CARDS[p.record.kind] ?? Auto; return <C {...p} />; };
export default ScreenCard;
