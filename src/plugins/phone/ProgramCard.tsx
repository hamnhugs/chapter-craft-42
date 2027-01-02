import React, { useState } from "react";
import type { WidgetCardProps } from "@/plugins/types";
import { useProgramsLinked } from "@/lib/phone/phoneLink";
import { describeProgram, programStore } from "@/lib/phone/programs";
import { programRunner } from "@/lib/phone/programRunner";
import type { PhoneProgram, ProgramCardData, ProgramRunCardData } from "@/lib/phone/programTypes";
import { useOutcome } from "@/lib/phoneScreenTool";
import { Going, useScreenRun } from "./ScreenCard";
import { isRunning, Problems, ProgramSteps, RunStatus, SavedButtons, StopButton, useFollowFocus, useProgramRun, usePrograms } from "./ProgramList";

/**
 * A program in the transcript: the saved one, one still to be saved, and a run.
 * Chat saves what it makes, except one with a step that would ask first.
 */

const Icon: React.FC<{ name: string }> = ({ name }) => <span className="material-symbols-outlined cc-widget-card-icon" aria-hidden>{name}</span>;
const same = (a: PhoneProgram, b: PhoneProgram) => a.name === b.name && JSON.stringify(a.steps) === JSON.stringify(b.steps);

const Offer: React.FC<WidgetCardProps> = ({ record, live }) => {
  const d = record.data as ProgramCardData;
  const linked = useProgramsLinked();
  const now = useProgramRun();
  const follow = useFollowFocus<HTMLDivElement>();
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState("");
  const stored = usePrograms().find((p) => p.id === d.program.id);
  // A new version of a saved program has its id, and is not saved until it is.
  const saved = stored && (!d.replaces || same(stored, d.program)) ? stored : null;
  const program = saved ?? d.program;
  const { lines, uses } = saved && !same(saved, d.program) ? describeProgram(saved) : d;
  const run = now?.program.id === program.id ? now : null;
  const on = isRunning(run);
  const start = () => programRunner.run(program);
  const save = () => {
    try {
      programStore.save(d.program);
      setFailed("");
    } catch (e) {
      setFailed(e instanceof DOMException ? "This phone has no room left to save it." : (e as Error).message);
    }
  };

  // An older card: one line. Saving needs the steps in view, so it opens first.
  if (!live && !open) {
    return (
      <div className="cc-widget-card cc-widget-card--line" data-kind="program" {...follow}>
        <Icon name="bolt" />
        <span className="cc-widget-card-line">{program.name}{saved ? "" : " (not saved)"}</span>
        {saved && linked && !on && <button type="button" className="cc-widget-btn" aria-label={`Run ${program.name}`} onClick={start}>Run</button>}
        <button type="button" className="cc-widget-btn" aria-label={`Show ${program.name}`} onClick={() => setOpen(true)}>Show</button>
      </div>
    );
  }
  return (
    <div className="cc-widget-card" data-live={live || undefined} data-kind="program" {...follow}>
      <div className="cc-widget-card-head">
        <Icon name="bolt" />
        <span className="cc-widget-card-title cc-phone-wrap">{program.name}</span>
        <span className="cc-phone-place" role="status">{saved ? "Saved" : ""}</span>
      </div>
      <ProgramSteps lines={lines} uses={uses} />
      {!!d.cannot?.length && <Problems lines={[`Not in your Bookworm app yet: ${d.cannot.join(", ")}. Update the app to add this.`]} />}
      {d.replaces && !saved && <p className="cc-phone-why">This replaces the one you have.</p>}
      {run && <RunStatus run={run} />}
      {failed && !saved && <p role="alert" className="cc-phone-why cc-phone-check">{failed}</p>}
      {!linked ? (
        <p className="cc-phone-why">Programs run on your phone, in the Bookworm app.</p>
      ) : on ? (
        <div className="cc-widget-card-actions cc-phone-controls"><StopButton /></div>
      ) : saved ? (
        <SavedButtons program={saved}>
          <button type="button" className="cc-widget-btn cc-widget-btn--main" onClick={start}>Run</button>
        </SavedButtons>
      ) : (
        <div className="cc-widget-card-actions cc-phone-controls">
          <button type="button" className="cc-widget-btn cc-widget-btn--main" onClick={save}>Save</button>
          <button type="button" className="cc-widget-btn" onClick={start}>{run ? "Try it again" : "Try it once"}</button>
        </div>
      )}
    </div>
  );
};

const Run: React.FC<WidgetCardProps> = ({ record, live, host }) => {
  const { runId, program } = record.data as ProgramRunCardData;
  const linked = useProgramsLinked();
  const now = useProgramRun();
  const follow = useFollowFocus<HTMLDivElement>();
  // The newest card also follows a run started again from its own button.
  const run = now && (now.runId === runId || (live && now.program.id === program.id)) ? now : null;
  const on = isRunning(run);
  // A step that no longer fitted went to the AI: what it does, asks and
  // reports belongs on this card, or the card would only say "did not finish".
  const agent = useScreenRun();
  const report = useOutcome(run?.fixing ?? "");
  const fixing = run?.fixing && agent?.task.id === run.fixing ? agent : null;
  // The saved one, as it is now. Gone since: nothing to run without its steps in view.
  const stored = usePrograms().find((p) => p.id === program.id);
  const again = linked && !on && stored && <button type="button" className="cc-widget-btn" aria-label={`Run ${program.name} again`} onClick={() => programRunner.run(stored)}>Run again</button>;
  if (fixing && !["done", "stopped", "failed"].includes(fixing.phase)) return <Going run={fixing} host={host} />;
  // A run still going stays whole, even with newer cards below it.
  if (!run || (!live && !on)) {
    return (
      <div className="cc-widget-card cc-widget-card--line" data-live={live || undefined} data-kind="program-run" {...follow}>
        <Icon name="bolt" />
        <span className="cc-widget-card-line">{program.name}</span>
        {again}
      </div>
    );
  }
  return (
    <div className="cc-widget-card" data-live data-kind="program-run" {...follow}>
      <div className="cc-widget-card-head">
        <Icon name={(run.phase === "done" && !run.problems.length) || fixing?.phase === "done" ? "task_alt" : "bolt"} />
        <span className="cc-widget-card-title cc-phone-wrap">{program.name}</span>
      </div>
      {fixing?.phase !== "done" && <RunStatus run={run} />}
      {report && <p className="cc-phone-step" role="status">{report}</p>}
      <div className="cc-widget-card-actions cc-phone-controls">{on ? <StopButton /> : again}</div>
    </div>
  );
};

const ProgramCard: React.FC<WidgetCardProps> = (p) => (p.record.kind === "program-run" ? <Run {...p} /> : <Offer {...p} />);
export default ProgramCard;
