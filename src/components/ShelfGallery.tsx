import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, useTransition } from "react";
import type { CardEntry } from "@/lib/bookCard";
import { seedOf } from "@/lib/bookProfile";
import { categoryColor } from "@/lib/categoryColors";
import type { ShelfMark } from "@/lib/shelfMarks";
import { playSound } from "@/lib/sounds";
import { landOn, layoutShelf, rowsFor, springStep } from "@/lib/shelfLayout";

/**
 * The library as a row of bookcases you swipe through.
 *
 * Each shelf is one bookcase in its own colour with its books standing on it;
 * the one in the middle is lit. Tap it and it opens (LibraryDeck and
 * lib/bookFlight.ts do that part).
 *
 * The swipe is the browser's own scrolling with snap points, so a finger gets
 * the phone's real momentum and the page never fights it. The turning and
 * dimming of the bookcases follow the scroll position in CSS
 * (styles/shelf-gallery.css). Script only steps in where the browser has no
 * answer: dragging with a mouse, arrow keys, and gliding to a shelf.
 */

export interface GalleryShelf {
  id: string;
  name: string;
  icon: string;
  mark?: ShelfMark;
  cards: CardEntry[];
  /** null while it is not known yet. */
  count: number | null;
  /** What to say on a bookcase with nothing on it. */
  empty?: string;
  inChat?: boolean;
}

export const NEW_ID = "__new__";

export interface GalleryHandle {
  scene: () => HTMLElement | null;
  cabinet: (id: string) => HTMLElement | null;
  /** Put a shelf in the middle at once, without the trip. */
  jump: (id: string) => void;
  focus: (id: string) => void;
}

/** Ids are uuids or our own __names__: nothing in them needs escaping. */
const byId = (id: string) => `[data-case="${id}"]`;

/** Bookcases drawn in full either side of the middle one. */
const NEAR = 2;
const GLIDE = { response: 0.42, damping: 0.88 };

const Spine: React.FC<{ card: CardEntry; face: boolean; w: number; h: number; lean: boolean; i: number; art: (c: CardEntry) => React.ReactNode }> = ({ card, face, w, h, lean, i, art }) => {
  const { book } = card;
  const c = categoryColor(book.category);
  return (
    <span
      className={face ? "cc-book-face" : "cc-book-spine"}
      data-seat={face ? "face" : "spine"}
      data-book-id={book.id}
      data-lean={lean || undefined}
      data-tier={card.tier.id}
      style={{
        width: w, height: h, "--i": i,
        ...(face ? {} : {
          backgroundColor: `color-mix(in srgb, ${c} 58%, #15111f)`,
          // The cover's own left edge, which is what a printed spine matches.
          ...(book.coverImageUrl ? { backgroundImage: `linear-gradient(rgb(0 0 0 / 0.42), rgb(0 0 0 / 0.42)), url(${JSON.stringify(book.coverImageUrl)})` } : {}),
        }),
      } as React.CSSProperties}
    >
      {face ? art(card) : w >= 15 && <span className="cc-book-spine-name">{book.title}</span>}
    </span>
  );
};

const Bookcase: React.FC<{
  shelf: GalleryShelf;
  w: number;
  h: number;
  drawn: boolean;
  active: boolean;
  art: (c: CardEntry) => React.ReactNode;
  onPick: (id: string) => void;
}> = React.memo(({ shelf, w, h, drawn, active, art, onPick }) => {
  const { cards, count, mark, name } = shelf;
  // The plaque on top, and the frame round the inside.
  const insideH = h - 66, insideW = w - 36;
  const rows = rowsFor(insideH), rowH = insideH / rows - 13;
  const placed = useMemo(
    () => (drawn ? layoutShelf(cards.slice(0, 90).map((c) => ({ id: c.book.id, pages: c.book.pageCount, seed: seedOf(c.book.id) })), insideW, rows, rowH) : []),
    [cards, drawn, insideW, rows, rowH],
  );
  const byId = useMemo(() => new Map(cards.map((c) => [c.book.id, c])), [cards]);
  let i = 0;
  return (
    <button
      type="button"
      className="cc-case"
      data-case={shelf.id}
      style={mark ? ({ "--mark": mark.color } as React.CSSProperties) : undefined}
      data-active={active || undefined}
      tabIndex={active ? 0 : -1}
      aria-label={`Open ${name}${count === null ? "" : `, ${count} book${count === 1 ? "" : "s"}`}${shelf.inChat ? ", Chat has this shelf" : ""}`}
      onClick={() => onPick(shelf.id)}
    >
      <span className="cc-case-plaque" data-plaque>
        <span className="cc-case-mark" style={mark ? { background: mark.color, color: mark.ink } : undefined} aria-hidden>
          <span className="material-symbols-outlined">{mark?.glyph ?? shelf.icon}</span>
        </span>
        <span className="cc-case-name">{name}</span>
        {shelf.inChat && <span className="material-symbols-outlined cc-case-chat" title="Chat has this shelf" aria-hidden>psychology</span>}
        {count !== null && <span className="cc-case-count">{count}</span>}
      </span>
      <span className="cc-case-inside">
        {Array.from({ length: rows }, (_, r) => (
          <span key={r} className="cc-case-row">
            {(placed[r] ?? []).map((p) => {
              const card = byId.get(p.id);
              return card ? <Spine key={p.id} card={card} {...p} i={i++} art={art} /> : null;
            })}
            <span className="cc-plank" aria-hidden />
          </span>
        ))}
        {cards.length === 0 && count !== null && <span className="cc-case-empty">{shelf.empty}</span>}
      </span>
      <span className="cc-case-dim" aria-hidden />
    </button>
  );
});
Bookcase.displayName = "Bookcase";

/** The empty place at the end, where a new shelf goes. */
const NewCase: React.FC<{ active: boolean; onCreate: (name: string) => Promise<boolean> }> = ({ active, onCreate }) => {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const done = async () => {
    if (!name.trim()) { setNaming(false); return; }
    setBusy(true);
    const ok = await onCreate(name.trim());
    setBusy(false);
    if (ok) { setName(""); setNaming(false); }
  };
  if (!naming) {
    return (
      <button type="button" className="cc-case" data-new data-case={NEW_ID} data-active={active || undefined} tabIndex={active ? 0 : -1} onClick={() => setNaming(true)}>
        <span className="cc-case-add" aria-hidden><span className="material-symbols-outlined">add</span></span>
        <span className="cc-case-name">New shelf</span>
        <span className="cc-case-dim" aria-hidden />
      </button>
    );
  }
  return (
    <form className="cc-case" data-new data-case={NEW_ID} data-active onSubmit={(e) => { e.preventDefault(); void done(); }}>
      <input
        autoFocus
        value={name}
        disabled={busy}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") { setName(""); setNaming(false); } }}
        placeholder="Name this shelf"
        aria-label="New shelf name"
        className="h-11 w-full rounded-xl bg-surface-container-high border border-outline-variant/40 px-3 text-center text-foreground"
      />
      <span className="flex gap-2">
        <button type="button" className="cc-btn3d" data-tone="quiet" disabled={busy} onClick={() => { setName(""); setNaming(false); }}>Cancel</button>
        <button type="submit" className="cc-btn3d" data-tone="accent" disabled={busy || !name.trim()}>Make it</button>
      </span>
    </form>
  );
};

/** The room between here and the bottom of the page, for a stage that fills
 *  the window without making it scroll. */
function useStageSize(ref: React.RefObject<HTMLElement>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    let scroller: HTMLElement | null = el.parentElement;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    const main = el.closest<HTMLElement>("main");
    const measure = () => {
      if (!scroller?.clientHeight || !el.clientWidth) return;
      const top = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
      const foot = main ? parseFloat(getComputedStyle(main).paddingBottom) || 0 : 0;
      const next = { w: el.clientWidth, h: Math.round(Math.min(600, Math.max(180, scroller.clientHeight - top - Math.min(foot, 24)))) };
      setSize((s) => (Math.abs(s.w - next.w) < 1 && Math.abs(s.h - next.h) < 2 ? s : next));
    };
    measure();
    if (typeof ResizeObserver === "undefined" || !scroller) return;
    const ro = new ResizeObserver(measure);
    ro.observe(scroller);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

const ShelfGallery = forwardRef<GalleryHandle, {
  shelves: GalleryShelf[];
  /** The shelf to start on. */
  at: string;
  onAt: (id: string) => void;
  onOpen: (id: string) => void;
  onCreate: (name: string) => Promise<boolean>;
  onList: () => void;
  art: (c: CardEntry) => React.ReactNode;
  tick: (ms?: number) => void;
  /** An open shelf covers the gallery: out of reach, still in place. */
  covered: boolean;
}>(({ shelves, at, onAt, onOpen, onCreate, onList, art, tick, covered }, handle) => {
  const stage = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const { w: stageW, h: stageH } = useStageSize(stage);
  const ids = useMemo(() => [...shelves.map((s) => s.id), NEW_ID], [shelves]);
  const [active, setActive] = useState(() => Math.max(0, ids.indexOf(at)));
  const idx = Math.min(active, ids.length - 1);

  // Filling a bookcase with books is the heavy part, so it follows the swipe
  // in spare moments instead of holding it up. Filled ones stay filled.
  const [, whenFree] = useTransition();
  const [drawn, setDrawn] = useState<ReadonlySet<string>>(() => new Set(ids.slice(Math.max(0, idx - 1), idx + 2)));
  useEffect(() => {
    const want = ids.slice(Math.max(0, idx - NEAR), idx + NEAR + 1);
    const t = window.setTimeout(() => whenFree(() => setDrawn((d) => (want.every((id) => d.has(id)) ? d : new Set([...Array.from(d).slice(-24), ...want])))), 30);
    return () => window.clearTimeout(t);
  }, [idx, ids]);

  const caseH = Math.max(136, stageH - 64);
  const caseW = Math.round(Math.min(stageW * 0.76 || 280, Math.max(caseH * 1.15, Math.min(stageW * 0.4, 380), 230), 480));
  const gap = Math.round(Math.min(26, caseW * 0.06));
  const step = caseW + gap;

  // Everything the listeners need, always current.
  const live = useRef({ idx, ids, step, onAt, tick });
  live.current = { idx, ids, step, onAt, tick };

  // ── Moving ─────────────────────────────────────────────────────────────
  const glide = useRef<{ raf: number; to: number; v: number; then?: () => void } | null>(null);
  const still = useCallback(() => {
    if (!glide.current) return;
    cancelAnimationFrame(glide.current.raf);
    glide.current = null;
    if (track.current) track.current.style.scrollSnapType = "";
  }, []);
  const glideTo = useCallback((i: number, v?: number, then?: () => void) => {
    const el = track.current;
    if (!el) { then?.(); return; }
    const to = i * live.current.step;
    const speed = v ?? glide.current?.v ?? 0;
    still();
    const calm = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (calm || Math.abs(el.scrollLeft - to) < 2) { el.scrollLeft = to; then?.(); return; }
    el.style.scrollSnapType = "none";
    let x = el.scrollLeft, last = performance.now();
    const g = { raf: 0, to, v: speed, then };
    const frame = (t: number) => {
      const dt = (t - last) / 1000;
      last = t;
      const s = springStep(x, g.v, to, GLIDE, Math.max(dt, 0));
      x = s.x; g.v = s.v;
      if (Math.abs(x - to) < 0.5 && Math.abs(g.v) < 12) {
        el.scrollLeft = to;
        still();
        g.then?.();
        return;
      }
      el.scrollLeft = x;
      // Close enough to act: what comes next should not wait for the last pixel.
      if (g.then && Math.abs(x - to) < 6) { el.scrollLeft = to; still(); const f = g.then; g.then = undefined; f(); return; }
      g.raf = requestAnimationFrame(frame);
    };
    g.raf = requestAnimationFrame(frame);
    glide.current = g;
  }, [still]);
  useEffect(() => still, [still]);

  const go = useCallback((i: number) => {
    const n = Math.max(0, Math.min(live.current.ids.length - 1, i));
    glideTo(n);
    return n;
  }, [glideTo]);

  // Which one is in the middle, and (where CSS cannot) how far each is turned.
  useEffect(() => {
    const el = track.current;
    if (!el) return;
    const byHand = typeof CSS === "undefined" || !CSS.supports?.("animation-timeline: view()");
    let raf = 0, settle = 0;
    const read = () => {
      raf = 0;
      const { step: s, ids: all, idx: was } = live.current;
      if (!s || !el.clientWidth) return;
      const x = el.scrollLeft / s;
      const i = Math.max(0, Math.min(all.length - 1, Math.round(x)));
      if (byHand) Array.from(el.children).forEach((c, k) => (c as HTMLElement).style.setProperty("--p", String(Math.max(0, Math.min(1, 0.5 - (k - x) / 4)))));
      if (i !== was) { live.current.idx = i; setActive(i); live.current.tick(5); playSound("pass", { place: i, way: Math.sign(i - was) }); }
      window.clearTimeout(settle);
      el.querySelector("[data-rest]")?.removeAttribute("data-rest");
      settle = window.setTimeout(() => {
        // Only the shelf you stop on says hello, not the ones you pass.
        el.children[live.current.idx]?.querySelector(".cc-case")?.setAttribute("data-rest", "");
        live.current.onAt(live.current.ids[live.current.idx]);
      }, 110);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(read); };
    if (byHand) { el.dataset.byHand = ""; read(); }
    el.addEventListener("scroll", onScroll, { passive: true });
    // A finger or a wheel takes over from a glide at once.
    const take = () => { if (!glide.current?.then) still(); };
    // A light, quick flick must always reach the next shelf. Left alone the
    // browser sometimes calls a short one a nudge and snaps back, so for those
    // the landing is ours. (Not on iOS, where a page may not stop a scroll
    // that is coasting; its own snapping is generous enough.)
    const ios = typeof CSS !== "undefined" && CSS.supports?.("-webkit-touch-callout", "none");
    let trail: { x: number; y: number; t: number }[] = [], start = 0;
    const note = (e: TouchEvent) => { const p = e.touches[0]; if (p) trail = [...trail.filter((q) => e.timeStamp - q.t < 90), { x: p.clientX, y: p.clientY, t: e.timeStamp }]; };
    let x0 = 0, y0 = 0;
    const down = (e: TouchEvent) => { take(); trail = []; note(e); x0 = e.touches[0]?.clientX ?? 0; y0 = e.touches[0]?.clientY ?? 0; start = live.current.idx; };
    const lift = (e: TouchEvent) => {
      const a = trail[0], b = trail[trail.length - 1];
      if (ios || e.touches.length > 0 || !a || b.t === a.t || e.timeStamp - b.t > 60) return;
      const dx = b.x - x0, v = (-(b.x - a.x) / (b.t - a.t)) * 1000;
      if (Math.abs(dx) < 14 || Math.abs(dx) < Math.abs(b.y - y0) || Math.abs(dx) > live.current.step / 2 || Math.abs(v) < 250) return;
      glideTo(landOn(el.scrollLeft, v, live.current.step, start, live.current.ids.length), v);
    };
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchmove", note, { passive: true });
    el.addEventListener("touchend", lift, { passive: true });
    el.addEventListener("wheel", take, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(settle);
      el.removeEventListener("scroll", onScroll);
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchmove", note);
      el.removeEventListener("touchend", lift);
      el.removeEventListener("wheel", take);
    };
  }, [still, glideTo]);

  // Keep the same shelf in the middle through a resize or a new shelf.
  const held = useRef(ids[idx]);
  useLayoutEffect(() => { held.current = ids[idx] ?? held.current; }, [idx]); // eslint-disable-line react-hooks/exhaustive-deps
  const jump = useCallback((id: string) => {
    const i = live.current.ids.indexOf(id);
    if (i < 0) return;
    still();
    live.current.idx = i;
    held.current = id;
    setActive(i);
    if (track.current) track.current.scrollLeft = i * live.current.step;
  }, [still]);
  useLayoutEffect(() => { jump(ids.includes(held.current) ? held.current : ids[Math.min(idx, ids.length - 1)]); }, [ids.join("|"), step, stageW]); // eslint-disable-line react-hooks/exhaustive-deps

  useImperativeHandle(handle, () => ({
    scene: () => stage.current?.querySelector<HTMLElement>(".cc-gallery-scene") ?? null,
    cabinet: (id) => stage.current?.querySelector<HTMLElement>(byId(id)) ?? null,
    jump,
    focus: (id) => stage.current?.querySelector<HTMLElement>(byId(id))?.focus({ preventScroll: true }),
  }), [jump]);

  // ── Dragging with a mouse ──────────────────────────────────────────────
  const dragged = useRef(false);
  const onPointerDown = (e: React.PointerEvent) => {
    dragged.current = false;
    if (e.pointerType !== "mouse" || e.button !== 0 || (e.target as Element).closest("form")) return;
    const el = track.current!;
    still();
    const x0 = e.clientX, from = el.scrollLeft, start = live.current.idx;
    let trail: { x: number; t: number }[] = [{ x: x0, t: e.timeStamp }];
    const move = (m: PointerEvent) => {
      const dx = m.clientX - x0;
      if (!dragged.current && Math.abs(dx) < 6) return;
      if (!dragged.current) { dragged.current = true; el.style.scrollSnapType = "none"; el.dataset.grabbed = ""; }
      el.scrollLeft = from - dx;
      trail = [...trail.filter((p) => m.timeStamp - p.t < 90), { x: m.clientX, t: m.timeStamp }];
    };
    const up = (m: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      delete el.dataset.grabbed;
      if (!dragged.current) return;
      const a = trail[0], dt = m.timeStamp - a.t;
      // Held still before letting go is a placement, not a throw.
      const v = dt > 0 && m.timeStamp - trail[trail.length - 1].t < 60 ? (-(m.clientX - a.x) / dt) * 1000 : 0;
      glideTo(landOn(el.scrollLeft, v, live.current.step, start, live.current.ids.length), v);
      // The click that follows a drag belongs to the drag.
      setTimeout(() => { dragged.current = false; }, 0);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  };

  const pick = useCallback((id: string) => {
    const i = live.current.ids.indexOf(id);
    if (i < 0) return;
    glideTo(i, undefined, () => onOpen(id));
  }, [glideTo, onOpen]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    const from = glide.current ? Math.round(glide.current.to / step) : idx;
    const to = e.key === "ArrowRight" ? from + 1 : e.key === "ArrowLeft" ? from - 1 : e.key === "Home" ? 0 : e.key === "End" ? ids.length - 1 : null;
    if (to === null) return;
    e.preventDefault();
    const n = go(to);
    stage.current?.querySelector<HTMLElement>(byId(ids[n]))?.focus({ preventScroll: true });
  };

  // ── The row of marks under the gallery: where you are, and a handle ────
  const scrub = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget, r = el.getBoundingClientRect();
    const to = (x: number) => Math.max(0, Math.min(ids.length - 1, Math.floor(((x - r.left) / r.width) * ids.length)));
    let last = to(e.clientX);
    go(last);
    try { el.setPointerCapture(e.pointerId); } catch { /* gone already */ }
    const move = (m: PointerEvent) => { const n = to(m.clientX); if (n !== last) { last = n; go(n); } };
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const here = shelves[idx];
  const glow = here?.mark?.color ?? "hsl(var(--accent))";
  return (
    <div
      ref={stage}
      className="cc-gallery"
      role="region"
      aria-roledescription="carousel"
      aria-label="Shelves"
      aria-hidden={covered || undefined}
      data-covered={covered || undefined}
      {...(covered ? { inert: "" } : {})}
      style={{ "--case-w": `${caseW}px`, "--case-h": `${caseH}px`, "--case-gap": `${gap}px`, "--turn-r": `${stageW ? ((2 * step) / (stageW + caseW)) * 100 : 50}%` } as React.CSSProperties}
      onKeyDown={onKeyDown}
    >
      <div className="cc-gallery-scene">
        <div className="cc-gallery-glow" style={{ "--glow": glow } as React.CSSProperties} aria-hidden />
        <div
          ref={track}
          className="cc-gallery-track"
          onPointerDown={onPointerDown}
          onDragStart={(e) => e.preventDefault()}
          onClickCapture={(e) => { if (dragged.current) { e.preventDefault(); e.stopPropagation(); } }}
        >
          {shelves.map((s, i) => (
            <div key={s.id} className="cc-gallery-stop" data-far={Math.abs(i - idx) > 4 || undefined} role="group" aria-roledescription="slide" aria-label={`${s.name}, ${i + 1} of ${shelves.length}`}>
              <Bookcase
                shelf={s}
                w={caseW}
                h={caseH}
                drawn={i === idx || drawn.has(s.id)}
                active={i === idx}
                art={art}
                onPick={pick}
              />
            </div>
          ))}
          <div className="cc-gallery-stop" role="group" aria-roledescription="slide" aria-label="New shelf">
            <NewCase active={idx === ids.length - 1} onCreate={onCreate} />
          </div>
        </div>
        <div className="cc-gallery-foot">
          <button type="button" className="cc-gallery-step" aria-label="Previous shelf" disabled={idx === 0} onClick={() => go(idx - 1)}>
            <span className="material-symbols-outlined" aria-hidden>chevron_left</span>
          </button>
          <div className="cc-gallery-pips" onPointerDown={scrub} aria-hidden>
            {ids.map((id, i) => (
              <span key={id} data-on={i === idx || undefined} style={{ "--pip": shelves[i]?.mark?.color ?? "hsl(var(--accent))" } as React.CSSProperties} />
            ))}
          </div>
          <button type="button" className="cc-gallery-step" aria-label="Next shelf" disabled={idx === ids.length - 1} onClick={() => go(idx + 1)}>
            <span className="material-symbols-outlined" aria-hidden>chevron_right</span>
          </button>
          {shelves.length > 6 && (
            <button type="button" className="cc-gallery-step" data-list aria-label="All shelves as a list" title="All shelves" onClick={onList}>
              <span className="material-symbols-outlined" aria-hidden>apps</span>
            </button>
          )}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">{here ? here.name : "New shelf"}</p>
    </div>
  );
});
ShelfGallery.displayName = "ShelfGallery";

export default ShelfGallery;
