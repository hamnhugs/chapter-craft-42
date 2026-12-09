/**
 * The reader's hand in the room — shared by every theme room that answers to
 * the pointer (see docs/theme-rooms.md).
 *
 * It follows the pointer (or the last touch, or the field being typed in),
 * eased on rAF, and the loop STOPS the moment it arrives: a still pointer
 * costs nothing. Under prefers-reduced-motion it never follows at all — it
 * reports the resting place once and goes quiet.
 *
 * What a room does with the position is up to it, with one rule learned the
 * hard way in the Scriptorium: never write it to a custom property on :root.
 * An inherited property changing on the root restyles every element in the
 * document (19 ms a frame on the Library). Move a layer with a transform, or
 * write the property to the few elements that use it.
 */
export interface RoomPoint {
  /** Eased position, viewport px. */
  x: number;
  y: number;
  /** Where the pointer actually is (the target being eased toward). */
  tx: number;
  ty: number;
  /** Eased speed in px per frame — 0 when at rest. */
  speed: number;
  /** False while the pointer is outside the window (or has never been in it). */
  inside: boolean;
}

export interface RoomPointerOptions {
  /** 0..1 — how much of the remaining distance is covered each frame. 1 = no lag. */
  ease?: number;
  /** Where the hand rests when the pointer leaves the window. Default: upper centre. */
  rest?: () => { x: number; y: number };
  /** Follow keyboard focus into text fields. Default true. */
  followFocus?: boolean;
}

export const reducedMotion = (): boolean =>
  typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/**
 * Start following. `onMove` is called on each animation frame while the eased
 * point is travelling, and once at the start. Returns the stop function.
 */
export function roomPointer(onMove: (p: RoomPoint) => void, opts: RoomPointerOptions = {}): () => void {
  const ease = opts.ease ?? 0.16;
  const rest = opts.rest ?? (() => ({ x: window.innerWidth * 0.5, y: window.innerHeight * 0.3 }));
  const still = reducedMotion();
  const r0 = rest();
  const p: RoomPoint = { x: r0.x, y: r0.y, tx: r0.x, ty: r0.y, speed: 0, inside: false };
  let frame = 0;

  const step = () => {
    const dx = (p.tx - p.x) * ease;
    const dy = (p.ty - p.y) * ease;
    p.x += dx;
    p.y += dy;
    p.speed = Math.hypot(dx, dy);
    const arrived = Math.abs(p.tx - p.x) < 0.4 && Math.abs(p.ty - p.y) < 0.4;
    if (arrived) { p.x = p.tx; p.y = p.ty; p.speed = 0; }
    onMove(p);
    frame = arrived ? 0 : requestAnimationFrame(step);
  };
  const glide = (x: number, y: number) => {
    p.tx = x;
    p.ty = y;
    if (!frame) frame = requestAnimationFrame(step);
  };
  const move = (e: PointerEvent) => { p.inside = true; glide(e.clientX, e.clientY); };
  const focus = (e: FocusEvent) => {
    const el = e.target as HTMLElement | null;
    if (!el?.matches?.("input, textarea, [contenteditable='true']")) return;
    const r = el.getBoundingClientRect();
    glide(r.left + Math.min(r.width / 2, 260), r.top + r.height / 2);
  };
  const leave = () => { p.inside = false; const r = rest(); glide(r.x, r.y); };
  const resize = () => { const r = rest(); p.x = p.tx = r.x; p.y = p.ty = r.y; p.speed = 0; onMove(p); };

  onMove(p);
  if (!still) {
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerdown", move, { passive: true });
    if (opts.followFocus !== false) window.addEventListener("focusin", focus);
    document.documentElement.addEventListener("pointerleave", leave);
  }
  window.addEventListener("resize", resize);
  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerdown", move);
    window.removeEventListener("focusin", focus);
    document.documentElement.removeEventListener("pointerleave", leave);
    window.removeEventListener("resize", resize);
  };
}

/** `?room=<state>` on the query string pins a room's state for screenshots and tests. */
export function roomOverride(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return new URLSearchParams(window.location.search).get("room");
  } catch {
    return null;
  }
}
