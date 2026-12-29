import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { usePhoneLinked } from "@/lib/phone/phoneLink";
import { canPin, describeProgram, pinProgram, programStore } from "@/lib/phone/programs";
import { programRunner } from "@/lib/phone/programRunner";
import type { PhoneProgram, ProgramLine, ProgramRun } from "@/lib/phone/programTypes";

/**
 * The pieces a phone program is shown with, in Chat (ProgramCard) and in
 * Settings (ProgramList): its steps, how a run is going, and what can be done
 * with a saved one. docs/phone-programs/README.md
 */

const FIRST_LINES = 8;
const NONE: PhoneProgram[] = [];

export const usePrograms = (): PhoneProgram[] => useSyncExternalStore(programStore.subscribe, programStore.get, () => NONE);
export const useProgramRun = (): ProgramRun | null => useSyncExternalStore(programRunner.subscribe, programRunner.get, () => null);
export const isRunning = (run: ProgramRun | null | undefined): boolean =>
  !!run && (run.phase === "running" || run.phase === "waiting" || run.phase === "speaking");

/** Save becomes Run, Run becomes Stop: the button pressed is gone, so the
 *  keyboard moves to the one that took its place. Spread on their container. */
export function useFollowFocus<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const pressed = useRef(false);
  useEffect(() => {
    if (!pressed.current) return;
    pressed.current = false;
    if (document.activeElement === document.body) ref.current?.querySelector<HTMLElement>(".cc-widget-card-actions button, .cc-widget-btn")?.focus({ preventScroll: true });
  });
  return { ref, onClickCapture: (e: React.MouseEvent) => { pressed.current = !!(e.target as Element).closest("button"); } };
}

const clock = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return `${h ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s % 60).padStart(2, "0")}`;
};

/** What it does, one line a step. A long one is folded after the first eight. */
export const ProgramSteps: React.FC<{ lines: ProgramLine[]; uses: string[] }> = ({ lines, uses }) => {
  const [all, setAll] = useState(false);
  const id = useId();
  const long = lines.length > FIRST_LINES + 1;
  const shown = long && !all ? lines.slice(0, FIRST_LINES) : lines;
  return (
    <>
      <ol id={id} role="list" className="cc-prog-steps">
        {shown.map((l, i) => (
          <li key={i} data-depth={l.depth || undefined} data-else={l.text === "Otherwise:" || undefined} style={{ "--depth": Math.min(l.depth, 3) } as React.CSSProperties}>{l.text}{l.mark && <span className="cc-prog-mark">{l.mark[0].toUpperCase() + l.mark.slice(1)}, without asking again</span>}</li>
        ))}
      </ol>
      {long && (
        <button type="button" className="cc-widget-btn cc-prog-more" aria-expanded={all} aria-controls={id} onClick={() => setAll((v) => !v)}>
          {all ? "Show less" : `Show all ${lines.length} lines`}
        </button>
      )}
      {uses.length > 0 && <p className="cc-phone-why">Uses: {uses.join(", ")}</p>}
    </>
  );
};

const Countdown: React.FC<{ endsAt: number }> = ({ endsAt }) => {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => tick((n) => n + 1), 250);
    return () => window.clearInterval(t);
  }, [endsAt]);
  return <span className="cc-phone-clock" role="timer" aria-label="Time left">{clock(endsAt - Date.now())}</span>;
};

/** What did not work, or cannot be done, one line each. */
export const Problems: React.FC<{ lines: string[]; label?: string }> = ({ lines, label }) => (
  <ul role="list" className="cc-prog-problems" aria-label={label}>
    {lines.map((l, i) => <li key={i}><span className="material-symbols-outlined" aria-hidden>warning</span><span>{l}</span></li>)}
  </ul>
);

const ending = (run: ProgramRun): string => {
  if (run.phase === "stopped") return "Stopped";
  if (run.phase === "failed") return "It did not finish";
  return run.problems.length ? "Done, but not everything worked" : "Done";
};

/** How a run is going, or how it ended. The line is one element throughout, so
 *  a screen reader hears each new step and the ending, and never the clock. */
export const RunStatus: React.FC<{ run: ProgramRun }> = ({ run }) => {
  const on = isRunning(run);
  const part = run.total > 0 ? Math.min(1, run.done / run.total) : 0;
  return (
    <div className="cc-prog-run">
      <p className="cc-phone-step" aria-live="polite">{on ? run.line : ending(run)}</p>
      {on && (
        <div className="cc-phone-count">
          {run.endsAt ? <Countdown endsAt={run.endsAt} /> : null}
          <span className="cc-phone-track" role="progressbar" aria-label="Steps done" aria-valuemin={0} aria-valuemax={run.total} aria-valuenow={run.done}>
            <span style={{ transform: `scaleX(${part})` }} />
          </span>
          <span className="cc-phone-place">{run.done} of {run.total} done</span>
        </div>
      )}
      {run.problems.length > 0 && <Problems lines={run.problems} label="What did not work" />}
    </div>
  );
};

export const StopButton: React.FC = () => (
  <button type="button" className="cc-widget-btn cc-widget-btn--main" onClick={() => programRunner.stop()}>Stop</button>
);

/** Add to home screen, and Delete, which asks once where it stands. */
export const SavedButtons: React.FC<{ program: PhoneProgram; onDeleted?: () => void; children?: React.ReactNode }> = ({ program, onDeleted, children }) => {
  usePhoneLinked(); // what the phone can do arrives after the page does
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const keep = useRef<HTMLButtonElement>(null);
  const del = useRef<HTMLButtonElement>(null);
  const asked = useRef(false);
  // The button pressed is replaced by another: the keyboard follows it.
  useEffect(() => {
    if (asking) keep.current?.focus();
    else if (asked.current) del.current?.focus();
    asked.current = asking;
  }, [asking]);

  const pin = () => {
    setBusy(true);
    setNote("");
    void pinProgram(program)
      .then(setNote, () => setNote("The phone did not add it. Try again."))
      .finally(() => setBusy(false));
  };

  return (
    <>
      <div className="cc-widget-card-actions cc-phone-controls">
        {asking ? (
          <div role="group" aria-label={`Delete ${program.name}?`} className="cc-prog-ask" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setAsking(false); } }}>
            <span>Delete this program?</span>
            <button type="button" className="cc-widget-btn cc-prog-danger" onClick={() => { programStore.remove(program.id); onDeleted?.(); }}>Delete</button>
            <button ref={keep} type="button" className="cc-widget-btn" onClick={() => setAsking(false)}>Keep</button>
          </div>
        ) : (
          <>
            {children}
            {canPin() && <button type="button" className="cc-widget-btn" disabled={busy} onClick={pin}>Add to home screen</button>}
            <button ref={del} type="button" className="cc-widget-btn" onClick={() => { setNote(""); setAsking(true); }}>Delete</button>
          </>
        )}
      </div>
      <p className="cc-phone-why cc-prog-note" role="status">{note}</p>
    </>
  );
};

const Item: React.FC<{ program: PhoneProgram; run: ProgramRun | null; onDeleted: () => void }> = ({ program, run, onDeleted }) => {
  const [open, setOpen] = useState(false);
  const id = useId();
  const { lines, uses } = describeProgram(program);
  const on = isRunning(run);
  const row = useFollowFocus<HTMLDivElement>();
  return (
    <li className="cc-prog-item">
      <div className="cc-prog-row" {...row}>
        <button type="button" data-no-sticker className="cc-prog-name" aria-expanded={open} aria-controls={id} onClick={() => setOpen((v) => !v)}>
          <span className="material-symbols-outlined" aria-hidden>chevron_right</span>
          <span className="cc-phone-wrap">{program.name}</span>
        </button>
        {on ? <StopButton /> : <button type="button" className="cc-widget-btn cc-widget-btn--main" aria-label={`Run ${program.name}`} onClick={() => programRunner.run(program)}>Run</button>}
      </div>
      {run && <RunStatus run={run} />}
      <div id={id} hidden={!open} className="cc-prog-inside">
        <ProgramSteps lines={lines} uses={uses} />
        <SavedButtons program={program} onDeleted={onDeleted} />
      </div>
    </li>
  );
};

/** The saved programs, or what to say to get the first one. */
const ProgramList: React.FC = () => {
  const programs = usePrograms();
  const run = useProgramRun();
  const [gone, setGone] = useState("");
  const said = useRef<HTMLParagraphElement>(null);
  return (
    <div className="cc-prog-list">
      <p ref={said} tabIndex={-1} role="status" className="cc-phone-why cc-prog-note">{gone}</p>
      {programs.length === 0 ? (
        <div className="cc-prog-empty">
          <p>A program does a few things on your phone, one after another. Tell Chat what you want, typed or out loud:</p>
          <ul role="list">
            <li>“Make a program that opens lofi on YouTube, waits 30 minutes, then turns the volume down.”</li>
            <li>“Make a bedtime program: volume to 10, flashlight off, alarm at 7.”</li>
          </ul>
          <p>Tap Save on the card. It then shows up here, and you can ask for it by name.</p>
        </div>
      ) : (
        <ul role="list">
          {programs.map((p) => (
            <Item key={p.id} program={p} run={run?.program.id === p.id ? run : null} onDeleted={() => { setGone(`Deleted “${p.name}”.`); said.current?.focus(); }} />
          ))}
        </ul>
      )}
    </div>
  );
};

export default ProgramList;
