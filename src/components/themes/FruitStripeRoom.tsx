import React, { useEffect, useRef } from "react";
import "@/styles/themes/rooms.css";
import "@/styles/themes/fruit-stripe-room.css";
import { reducedMotion, roomOverride, roomPointer } from "./roomPointer";
import { setRootFlag } from "@/lib/rootFlag";
import {
  CONTROL_SELECTOR, FLAVOR, FOIL, freshnessAt, isFreshStick, juiceBurst, type FlavorPhase,
} from "./fruitStripeRoomFlavor";

/**
 * Fruit Stripe's room — its law is FLAVOR (docs/theme-rooms.md).
 *
 * The whole app is a gum wrapper, so the room is about what a wrapper is
 * made of and what the gum inside is famous for:
 *
 *  - FOIL. The stickers that matter (the gum-stick buttons, the hour badges,
 *    the "5 FLAVORS" tag, the active tab's pill) are printed on holographic
 *    foil: bands of colour that slide as the pointer passes, the way foil
 *    does when you tilt the pack. The pointer's place is written, in each
 *    sticker's own coordinates, to the stickers within reach — never to
 *    :root. On a touch screen the foil turns to the last place touched.
 *  - STICKERS. Book cards peel up at a corner when you reach for them and
 *    buttons squash under a thumb. All CSS (fruit-stripe-room.css).
 *  - FLAVOR FADES. The printed stripes are full strength while the reader is
 *    doing things; left alone they fade, as one slow CSS transition, until
 *    the next thing the reader does — a fresh stick — snaps them back. Only
 *    decoration fades: never text, controls or covers.
 *  - JUICE. A press on a gum-stick button, or the fresh stick after a long
 *    fade, throws five flavour crystals from under the finger.
 *
 * Nothing here runs per frame except while the pointer is actually moving
 * (roomPointer stops when it arrives). The fade is two timers and one
 * attribute on this room's own layer; the stylesheet reads it with :has().
 * Under prefers-reduced-motion: no following, no fade, no burst.
 */

/** Every sticker fruit-stripe-room.css prints on foil (or whose pseudo-element is). */
const FOILED = [
  "button.bg-primary:not(:disabled)",
  "button.bg-primary-container:not(:disabled)",
  "button[data-sticker-btn]:not(:disabled)",
  ".cc-card-cost",
  "[data-wordmark]",
  "[data-mobile-nav] button[aria-current='page'] .bg-accent\\/15",
].join(",");
/** The gum-stick buttons: a press on one is worth a burst. */
const GUM_STICK = "button.bg-primary, button.bg-primary-container, button[data-sticker-btn]";
/** How long a list of foiled stickers is trusted before the page is asked again. */
const FOILED_TTL = 400;

const FruitStripeRoom: React.FC = () => {
  const room = useRef<HTMLDivElement>(null);

  // ── Foil ────────────────────────────────────────────────────────────────
  useEffect(() => {
    let foiled: { el: HTMLElement; box: DOMRect; lit: boolean }[] = [];
    let foiledAt = -Infinity;
    let last = { x: window.innerWidth * 0.5, y: window.innerHeight * 0.3 };
    const touched = new Set<HTMLElement>();

    const paint = (x: number, y: number) => {
      last = { x, y };
      const now = performance.now();
      if (now - foiledAt > FOILED_TTL) {
        // All rects are read here, together and before any write.
        const was = new Map(foiled.map((f) => [f.el, f.lit]));
        foiled = Array.from(document.querySelectorAll<HTMLElement>(FOILED), (el) => ({
          el, box: el.getBoundingClientRect(), lit: was.get(el) ?? true,
        }));
        foiledAt = now;
      }
      for (const f of foiled) {
        const dx = Math.max(f.box.left - x, 0, x - f.box.right);
        const dy = Math.max(f.box.top - y, 0, y - f.box.bottom);
        const near = dx * dx + dy * dy < FOIL.reach * FOIL.reach;
        // Foil out of reach is left alone — but told once more as the pointer leaves.
        if (!near && !f.lit) continue;
        f.lit = near;
        f.el.style.setProperty("--fx", `${(x - f.box.left).toFixed(1)}px`);
        f.el.style.setProperty("--fy", `${(y - f.box.top).toFixed(1)}px`);
        touched.add(f.el);
      }
    };
    const stop = roomPointer((p) => paint(p.x, p.y), { ease: 0.22 });
    // Rects go stale when the page scrolls or new stickers arrive (a menu opening).
    const stale = () => { foiledAt = -Infinity; };
    let late = 0;
    const settle = () => {
      window.clearTimeout(late);
      late = window.setTimeout(() => { stale(); paint(last.x, last.y); }, 260);
    };
    window.addEventListener("scroll", stale, { capture: true, passive: true });
    window.addEventListener("click", settle, { passive: true });
    return () => {
      stop();
      window.removeEventListener("scroll", stale, { capture: true });
      window.removeEventListener("click", settle);
      window.clearTimeout(late);
      for (const el of touched) { el.style.removeProperty("--fx"); el.style.removeProperty("--fy"); }
    };
  }, []);

  // ── Flavor and juice ────────────────────────────────────────────────────
  useEffect(() => {
    const el = room.current;
    if (!el) return;
    const still = reducedMotion();
    const pinned = roomOverride();
    const crystals = Array.from(el.querySelectorAll<HTMLElement>(".fsr-crystal"));
    let running: Animation[] = [];
    let since = performance.now();
    let holdTimer = 0;
    let fadeTimer = 0;
    let snapTimer = 0;

    // Each of these is also written to <html>, where the stylesheet reads
    // it (lib/rootFlag.tsx): the stripes and the wordmark are outside this
    // element, and finding it from the root with :has() re-styled the page.
    const setPhase = (p: FlavorPhase) => { el.dataset.flavor = p; setRootFlag("fsr-flavor", p); };
    setRootFlag("fsr-flavor", el.dataset.flavor ?? "fresh");

    const burst = (x: number, y: number) => {
      if (still || document.hidden || document.querySelector("[data-reader-bar]")) return;
      // One burst at a time: the five crystals are reused.
      for (const a of running) a.cancel();
      running = juiceBurst(Math.random()).map((c, i) => {
        const s = crystals[i];
        s.style.left = `${x}px`;
        s.style.top = `${y}px`;
        s.style.background = c.color;
        return s.animate(
          [
            { transform: "translate(-50%, -50%) scale(0.3) rotate(0deg)", opacity: 1 },
            { transform: `translate(calc(-50% + ${c.dx}px), calc(-50% + ${c.dy}px)) scale(1) rotate(${c.spin * 0.7}deg)`, opacity: 1, offset: 0.55, easing: "ease-in" },
            { transform: `translate(calc(-50% + ${Math.round(c.dx * 1.2)}px), calc(-50% + ${c.dy + 16}px)) scale(0.5) rotate(${c.spin}deg)`, opacity: 0 },
          ],
          { duration: 460, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)", fill: "none" },
        );
      });
    };

    const freshStick = (x: number, y: number) => {
      const was = freshnessAt(performance.now() - since);
      since = performance.now();
      window.clearTimeout(holdTimer);
      window.clearTimeout(fadeTimer);
      if (pinned === "stale" || pinned === "fresh") return;
      setPhase("fresh");
      if (was < FLAVOR.burstBelow) {
        // The stripes pop back; the tag does a little hop; juice.
        el.dataset.snapped = "";
        setRootFlag("fsr-snapped", "");
        window.clearTimeout(snapTimer);
        snapTimer = window.setTimeout(() => { delete el.dataset.snapped; setRootFlag("fsr-snapped", null); }, 700);
        burst(x, y);
      }
      if (still) return; // no decay animation: the flavour simply stays
      holdTimer = window.setTimeout(() => {
        setPhase("fading");
        fadeTimer = window.setTimeout(() => setPhase("gone"), FLAVOR.fade);
      }, FLAVOR.hold);
    };

    const control = (t: EventTarget | null) => (t as Element | null)?.closest?.(CONTROL_SELECTOR) ?? null;
    const onClick = (e: MouseEvent) => {
      const c = control(e.target);
      if (!isFreshStick({ type: "click", onControl: !!c, inField: false })) return;
      // A keyboard "click" has no place of its own: use the control's middle.
      const r = e.clientX || e.clientY ? null : c!.getBoundingClientRect();
      freshStick(r ? r.left + r.width / 2 : e.clientX, r ? r.top + r.height / 2 : e.clientY);
    };
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const inField = !!t?.matches?.("input, textarea, [contenteditable='true']");
      const c = control(t);
      // Enter on a control arrives as a click too; let that one count.
      if (c || !isFreshStick({ type: "keydown", key: e.key, onControl: false, inField, multiline: t?.tagName === "TEXTAREA", shift: e.shiftKey })) return;
      const r = t!.getBoundingClientRect();
      freshStick(r.right - 28, r.top + r.height / 2);
    };
    const onPress = (e: PointerEvent) => {
      const b = (e.target as Element | null)?.closest?.(GUM_STICK) as HTMLButtonElement | null;
      if (b && !b.disabled) burst(e.clientX, e.clientY);
    };

    if (pinned === "stale") { el.dataset.pinned = ""; setRootFlag("fsr-pinned", ""); setPhase("gone"); }
    else if (pinned === "fresh") { el.dataset.pinned = ""; setRootFlag("fsr-pinned", ""); setPhase("fresh"); }
    else freshStick(0, 0); // unwrapped on arrival
    window.addEventListener("click", onClick, { capture: true, passive: true });
    window.addEventListener("keydown", onKey, { capture: true, passive: true });
    window.addEventListener("pointerdown", onPress, { capture: true, passive: true });
    return () => {
      window.removeEventListener("click", onClick, { capture: true });
      window.removeEventListener("keydown", onKey, { capture: true });
      window.removeEventListener("pointerdown", onPress, { capture: true });
      window.clearTimeout(holdTimer);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(snapTimer);
      for (const a of running) a.cancel();
      setRootFlag("fsr-flavor", null);
      setRootFlag("fsr-snapped", null);
      setRootFlag("fsr-pinned", null);
    };
  }, []);

  return (
    <div className="cc-room fsr" data-over="" data-flavor="fresh" aria-hidden="true" ref={room}>
      <span className="fsr-crystal" /><span className="fsr-crystal" /><span className="fsr-crystal" />
      <span className="fsr-crystal" /><span className="fsr-crystal" />
    </div>
  );
};

export default FruitStripeRoom;
