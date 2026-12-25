/**
 * THE STAGE — the picture at the top of a model's page in the picker.
 *
 * It draws one true thing, the model's last 30 days of use on OpenRouter, in
 * the physics of the room you are standing in (docs/theme-rooms/README.md):
 * a neon tube, a curtain of aurora, a scope trace, sticks of gum, plates under
 * dust, a line of ink. With no usage to draw (no key yet, or a model outside
 * the daily top 50) the room is there and the chart is not; nothing is made up.
 *
 * RULES
 * 1. A painter is a pure function of the frame: no state between calls. So any
 *    moment can be drawn on its own, reduced motion is just one late frame, and
 *    a painter can be tested without waiting.
 * 2. IT STOPS. `clock` is time that slows down and halts ~4.8 s after the last
 *    event (WCAG 2.2.2); the host stops asking for frames then.
 * 3. Words are never drawn here except labels the page also says in text.
 */

export interface StageColors {
  bg: string; fg: string; muted: string; primary: string; accent: string; ring: string; tertiary: string; border: string;
}

export interface StageFrame {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** Where the chart goes; the model's name sits outside it. */
  plot: { x: number; y: number; w: number; h: number };
  /** Seconds since this model came on stage. */
  t: number;
  /** Seconds of ambient motion; slows to a stop. */
  clock: number;
  /** Seconds since it was chosen, or -1. */
  chosen: number;
  /** 0..1 of its own peak, oldest first; null = no chart. */
  series: number[] | null;
  /** What the peak was, already in words ("11.5T"). */
  peak: string;
  ageDays: number;
  colors: StageColors;
  dark: boolean;
  labelFont: string;
}

export type StagePainter = (f: StageFrame) => void;

export const LIVE_S = 4;
export const STOP_S = 4.8;

/** Ambient time: runs normally, eases to a halt between LIVE_S and STOP_S. */
export function ambientClock(sinceEvent: number): number {
  if (sinceEvent <= LIVE_S) return sinceEvent;
  const u = Math.min(1, (sinceEvent - LIVE_S) / (STOP_S - LIVE_S));
  return LIVE_S + (STOP_S - LIVE_S) * (u - (u * u) / 2);
}

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const ease = (u: number) => 1 - Math.pow(1 - clamp(u), 3);
/** Overshoots once and lands on 1. */
export const spring = (u: number) => (u <= 0 ? 0 : u >= 1 ? 1 : 1 - Math.exp(-6 * u) * Math.cos(9 * u));
/** The same "random" number for the same seed, every frame. */
export const hash = (n: number) => { const s = Math.sin(n * 127.1 + 11.7) * 43758.5453; return s - Math.floor(s); };

export function points(f: StageFrame, pad = 0): Array<[number, number]> {
  const s = f.series!;
  const { x, y, w, h } = f.plot;
  return s.map((v, i) => [x + (s.length === 1 ? 0.5 : i / (s.length - 1)) * w, y + h - pad - v * (h - pad)] as [number, number]);
}

/** A smooth path through the points, up to `upTo` (0..1) of the way across. */
export function trace(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, upTo = 1): [number, number] {
  const last = (pts.length - 1) * clamp(upTo);
  const n = Math.floor(last);
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  let end = pts[0];
  for (let i = 1; i <= n; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i];
    const mx = (ax + bx) / 2;
    ctx.bezierCurveTo(mx, ay, mx, by, bx, by);
    end = pts[i];
  }
  const rest = last - n;
  if (rest > 0 && n + 1 < pts.length) {
    const [ax, ay] = pts[n], [bx, by] = pts[n + 1];
    end = [ax + (bx - ax) * rest, ay + (by - ay) * rest];
    ctx.lineTo(end[0], end[1]);
  }
  return end;
}
