// The one live widget view in Chat: which plugin it shows and how much room it
// takes. A plain store, so a chat tool can open it (tools cannot call React
// setters) and it survives Chat being unmounted while another tab is up.
//
// There is exactly ONE of these. Cards in the transcript are records of a
// moment; this is the only place the real, current data is drawn, which is what
// keeps an old card from ever being mistaken for the truth.

import { useSyncExternalStore } from "react";
import type { WidgetRest } from "@/plugins/types";

export interface WidgetSurfaceState {
  /** The plugin on show, or null when the surface is put away. */
  plugin: string | null;
  rest: WidgetRest;
}

const KEY = "cc.widget.surface";
export const WIDGET_RESTS: readonly WidgetRest[] = ["peek", "half", "full"];
const isRest = (v: unknown): v is WidgetRest => (WIDGET_RESTS as readonly unknown[]).includes(v);

function read(): WidgetSurfaceState {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || "null") as Partial<WidgetSurfaceState> | null;
    if (raw && (typeof raw.plugin === "string" || raw.plugin === null)) {
      // A reload never comes back covering the chat: "full" is for this visit.
      const rest = isRest(raw.rest) && raw.rest !== "full" ? raw.rest : "peek";
      return { plugin: raw.plugin ?? null, rest };
    }
  } catch {
    /* first visit, private window or a mangled value: all the same */
  }
  return { plugin: null, rest: "peek" };
}

let state: WidgetSurfaceState = read();
const listeners = new Set<() => void>();

function set(next: WidgetSurfaceState): void {
  if (next.plugin === state.plugin && next.rest === state.rest) return;
  state = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* still applies for this visit */
  }
  listeners.forEach((l) => l());
}

export const widgetSurface = {
  get: (): WidgetSurfaceState => state,
  /** Show a plugin. Without a size it opens to half, or stays as large as it is. */
  open(plugin: string, rest?: WidgetRest): void {
    set({ plugin, rest: rest ?? (state.plugin === plugin && state.rest !== "peek" ? state.rest : "half") });
  },
  setRest(rest: WidgetRest): void {
    if (state.plugin) set({ ...state, rest });
  },
  /** Put it away altogether. */
  close(): void {
    set({ plugin: null, rest: "peek" });
  },
  subscribe(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  /** Tests only. */
  reset(): void {
    state = { plugin: null, rest: "peek" };
    listeners.forEach((l) => l());
  },
};

export function useWidgetSurface(): WidgetSurfaceState {
  return useSyncExternalStore(widgetSurface.subscribe, widgetSurface.get, widgetSurface.get);
}

/** One stop larger or smaller, for the bar's buttons and arrow keys. */
export function stepRest(rest: WidgetRest, dir: 1 | -1): WidgetRest {
  const i = WIDGET_RESTS.indexOf(rest) + dir;
  return WIDGET_RESTS[Math.max(0, Math.min(WIDGET_RESTS.length - 1, i))];
}

/**
 * Where a dragged bar comes to rest. `bodyPx` is how tall the widget was when
 * the finger lifted; `roomPx` is the most it could be. It always lands on a
 * stop, so the bar is never left a few pixels from useful, and a quick short
 * flick (`velocity`, px per ms, up is positive) carries it to the next stop.
 */
export function restFromDrag(bodyPx: number, roomPx: number, from: WidgetRest, velocity = 0): WidgetRest {
  if (!(roomPx > 0)) return from;
  const share = bodyPx / roomPx;
  const byPlace: WidgetRest = share < 0.2 ? "peek" : share > 0.75 ? "full" : "half";
  // Where the bar was let go wins. Speed only decides a short flick that had
  // not yet travelled far enough to reach another stop.
  if (byPlace !== from) return byPlace;
  return Math.abs(velocity) > 0.5 ? stepRest(from, velocity > 0 ? 1 : -1) : from;
}

/** How tall the widget is at each stop, in px, inside a column `roomPx` tall. */
export function bodyPxFor(rest: WidgetRest, roomPx: number): number {
  if (rest === "peek") return 0;
  if (rest === "full") return Math.max(0, roomPx);
  // Half: enough for a week strip and four rows, and never more than leaves
  // the chat a couple of bubbles.
  return Math.round(Math.max(Math.min(roomPx * 0.5, 320), Math.min(roomPx - 96, 190)));
}

/**
 * Beside the chat, or above the composer? Width is the spare dimension on a
 * laptop (956x506 leaves a 250px calendar only two bubbles of chat if it is
 * stacked), height is the spare one on a phone or a half-tile.
 */
export function surfaceSide(viewportWidth: number, workspaceDocked: boolean): boolean {
  return viewportWidth >= (workspaceDocked ? 1280 : 820);
}

/** The column's width beside the chat. */
export function sidePxFor(rest: WidgetRest, viewportWidth: number): number {
  if (rest === "peek") return 0;
  const cap = Math.max(300, viewportWidth - 420);
  return Math.min(rest === "full" ? Math.round(viewportWidth * 0.5) : 340, cap);
}
