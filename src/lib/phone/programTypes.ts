// A phone program: a list of steps a person described once, approved once, and
// can run again by name. It is DATA, not code: this file is everything a
// program can say, so what one may do can be read off it before it is saved
// (docs/phone-programs/README.md).

/** One thing done on the phone. Fields are those of the `phone` tool
 *  (phoneTool.phoneFields checks them). Calls, texts and calendar events are
 *  left out on purpose: those need a person each time. */
export type PhoneAct =
  | "open_app" | "directions" | "timer" | "alarm" | "play" | "media" | "volume" | "flashlight" | "show_alarms"
  | "youtube" | "screenshot"
  /** On the screen of whatever app is open (docs/screen-control/README.md). */
  | ScreenAct;
export type ScreenAct = "tap" | "long_press" | "type" | "swipe" | "press" | "wait_for";

export type ProgramWhen =
  | { battery_below: number } | { battery_above: number } | { charging: boolean } | { playing: boolean }
  /** "HH:MM", the phone's own time. */
  | { before: string } | { after: string }
  /** 1 = Sunday … 7 = Saturday. */
  | { days: number[] };

export type ProgramStep =
  | { act: PhoneAct; fields: Record<string, unknown> }
  | { act: "say"; text: string }
  | { act: "wait"; seconds: number }
  | { act: "repeat"; times: number; steps: ProgramStep[] }
  | { act: "if"; when: ProgramWhen; then: ProgramStep[]; else: ProgramStep[] };

export interface PhoneProgram { id: string; name: string; steps: ProgramStep[]; savedAt: number; lastRunAt?: number }

export type RunPhase = "running" | "waiting" | "speaking" | "done" | "stopped" | "failed";
export interface ProgramRun {
  runId: string;
  program: PhoneProgram;
  phase: RunPhase;
  /** What it is doing now, in plain words ("Waiting 30 minutes"). */
  line: string;
  /** Steps finished, counting each time round a repeat. */
  done: number;
  total: number;
  /** When a wait ends (ms). */
  endsAt?: number;
  /** Steps that did not work, in plain words. */
  problems: string[];
  /** The screen task that took over a step that no longer fits. */
  fixing?: string;
}

/** Card data. `kind` on the widget record: "program" (offer to save, or a
 *  saved one) or "program-run". */
export interface ProgramCardData { program: PhoneProgram; /** Plain words, one per line; `depth` indents. */ lines: ProgramLine[]; uses: string[]; replaces?: boolean; cannot?: string[] }
export interface ProgramLine { text: string; depth: number; /** It reaches other people, or deletes: "posts it for others to see". */ mark?: string }
export interface ProgramRunCardData { runId: string; program: PhoneProgram }
