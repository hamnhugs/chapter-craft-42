import React, { useEffect, useRef, useState } from "react";
import "@/styles/themes/rooms.css";
import "@/styles/themes/desolate-lab-room.css";
import { reducedMotion, roomOverride } from "./roomPointer";
import {
  DUST, MOTES, PILE, SETTLE, STRIKE_AFTER_MS, WIPE_RADIUS,
  cleanness, dustTile, moteAlpha, motesFor, rng, strokeStamps, thickness,
} from "./desolateLabRoom";

/**
 * Desolate Lab's room — DUST.
 *
 * Annex 07 has been unattended for four years, and a film of dust lies over
 * the whole interface. The reader's hand wipes it off as it goes: the
 * pointer (or a finger) leaves a clean swipe through it, what was wiped
 * hangs in the air for a second or two, and once the hand is still the dust
 * settles back over about a minute.
 *
 * How it is drawn. Four canvases, one canvas pixel per CSS pixel (so half
 * resolution on the 2× screens this is mostly seen on; grain that fine does
 * not want more):
 *   settled — offscreen. The dust as it lies when nobody has touched it:
 *             a noise tile (desolateLabRoom.ts) times the room's thickness
 *             map. Built once per window size.
 *   mask    — offscreen, half that again. Where the hand has been, as alpha.
 *   live    — on screen: settled with the mask cut out of it. Only the
 *             rectangle a wipe touched is recomposed.
 *   air     — on screen: the motes a wipe lifts.
 *
 * Cost. Nothing runs unless something has changed: pointer moves are queued
 * and drawn on the next frame, the mote loop stops when the last mote dies,
 * the settling tick (every 2.5 s) exists only while something is wiped and
 * is dropped while the tab is hidden. No blend modes, nothing written to
 * :root, and the layer is gone entirely over an open book.
 *
 * Legibility. The thickest dust the canvases can show is DUST.peak, and the
 * test proves every text pair in the theme clears AA under it.
 *
 * `?room=thick` exaggerates the film for inspection; `?room=clean` removes
 * the dust (the rest of the room stays).
 */

interface Mote { x: number; y: number; vx: number; vy: number; r: number; born: number; life: number; seed: number }

/** Largest canvas the room will paint, in pixels; beyond it one canvas px covers more than one CSS px. */
const MAX_AREA = 2_400_000;

const DesolateLabRoom: React.FC = () => {
  const live = useRef<HTMLCanvasElement>(null);
  const air = useRef<HTMLCanvasElement>(null);
  const [strike, setStrike] = useState(0);
  const override = roomOverride();
  const clean = override === "clean";

  // Emergency power: the tubes strike when the room is entered, and again
  // when the reader comes back after long enough for them to have gone cold.
  useEffect(() => {
    let hiddenAt = 0;
    const onVisible = () => {
      if (document.visibilityState === "hidden") { hiddenAt = Date.now(); return; }
      if (hiddenAt && Date.now() - hiddenAt >= STRIKE_AFTER_MS) setStrike((n) => n + 1);
      hiddenAt = 0;
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    if (clean) return;
    const liveEl = live.current!;
    const airEl = air.current!;
    const ctx = liveEl.getContext("2d")!;
    const airCtx = airEl.getContext("2d")!;
    // `?room=thick` multiplies the whole film so its grain can be inspected.
    const gain = override === "thick" ? DUST.thick / DUST.film : 1;
    const still = reducedMotion();
    const rand = rng(1496);
    const tile = dustTile();
    const TILE_N = Math.round(Math.sqrt(tile.length));

    const settled = document.createElement("canvas");
    const mask = document.createElement("canvas");
    const pile = document.createElement("canvas");
    const maskCtx = mask.getContext("2d")!;
    const pileCtx = pile.getContext("2d")!;
    let k = 1;              // canvas px per CSS px
    let W = 0, H = 0;       // canvas px
    const M = 0.5;          // mask px per canvas px

    // ── The settled layer ────────────────────────────────────────────────
    const build = () => {
      const vw = window.innerWidth, vh = window.innerHeight;
      k = Math.min(1, Math.sqrt(MAX_AREA / Math.max(1, vw * vh)));
      W = Math.max(1, Math.round(vw * k));
      H = Math.max(1, Math.round(vh * k));
      for (const c of [liveEl, airEl, settled]) { c.width = W; c.height = H; }
      mask.width = Math.ceil(W * M); mask.height = Math.ceil(H * M);
      pile.width = W; pile.height = H;
      const bar = document.querySelector("[data-app-header]")?.getBoundingClientRect().height ?? 56;
      const dockBox = document.querySelector("[data-mobile-nav]")?.getBoundingClientRect();
      const dock = dockBox && dockBox.bottom >= vh - 2 ? dockBox.height : 0;
      const sctx = settled.getContext("2d")!;
      const img = sctx.createImageData(W, H);
      const d = img.data;
      const [r, g, b] = DUST.color;
      const grain = rng(7);
      for (let y = 0; y < H; y++) {
        // Each row of tiles is slid sideways, so the drifts never line up
        // into a visible grid.
        const slide = Math.floor(y / TILE_N) * 197;
        for (let x = 0; x < W; x++) {
          const alpha = tile[(y % TILE_N) * TILE_N + ((x + slide) % TILE_N)];
          const a = Math.min(1, alpha * gain) * thickness(x / k, y / k, vw, vh, bar, dock) * 255;
          // Dithered: at an alpha this low, rounding alone would posterise
          // the drifts into contour lines.
          const whole = Math.floor(a);
          const i = (y * W + x) * 4;
          d[i] = r; d[i + 1] = g; d[i + 2] = b;
          d[i + 3] = Math.min(255, whole + (grain() < a - whole ? 1 : 0));
        }
      }
      sctx.putImageData(img, 0, 0);
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(settled, 0, 0);
      airCtx.clearRect(0, 0, W, H);
      motes.length = 0;
      wipedAt = 0;
      applied = 1;
      last = null;
    };

    /** Recompose a rectangle (canvas px) of the live layer: settled, minus the wipes, plus what they piled up. */
    const compose = (x: number, y: number, w: number, h: number) => {
      // Snapped to even canvas px so the half-resolution mask maps exactly.
      const x0 = Math.max(0, Math.floor(x / 2) * 2), y0 = Math.max(0, Math.floor(y / 2) * 2);
      const x1 = Math.min(W, Math.ceil((x + w) / 2) * 2), y1 = Math.min(H, Math.ceil((y + h) / 2) * 2);
      const cw = x1 - x0, ch = y1 - y0;
      if (cw <= 0 || ch <= 0) return;
      ctx.clearRect(x0, y0, cw, ch);
      ctx.drawImage(settled, x0, y0, cw, ch, x0, y0, cw, ch);
      ctx.globalCompositeOperation = "destination-out";
      ctx.drawImage(mask, x0 * M, y0 * M, cw * M, ch * M, x0, y0, cw, ch);
      ctx.globalCompositeOperation = "source-over";
      ctx.globalAlpha = Math.min(1, PILE.alpha * gain);
      ctx.drawImage(pile, x0, y0, cw, ch, x0, y0, cw, ch);
      ctx.globalAlpha = 1;
    };

    // ── Wiping ───────────────────────────────────────────────────────────
    let last: { x: number; y: number } | null = null;
    let queue: { x: number; y: number; r: number; lift: boolean }[] = [];
    let frame = 0;
    let wipedAt = 0;        // when the hand last moved through the dust; 0 = nothing wiped
    let applied = 1;        // the cleanness() the mask has been faded to since then

    const [cr, cg, cb] = DUST.color;
    const stamp = (x: number, y: number, radius: number) => {
      // In mask px. Ragged: every stamp is a slightly different finger.
      const r = radius * k * M * (0.84 + rand() * 0.32);
      const mx = x * k * M + (rand() - 0.5) * 1.4, my = y * k * M + (rand() - 0.5) * 1.4;
      const g = maskCtx.createRadialGradient(mx, my, 0, mx, my, r);
      g.addColorStop(0, "rgba(0,0,0,0.6)");
      g.addColorStop(0.55, "rgba(0,0,0,0.5)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      maskCtx.fillStyle = g;
      maskCtx.fillRect(mx - r, my - r, r * 2, r * 2);
      // What the finger pushes aside: scraped out of its path, and a few
      // grains of it left lying at the rim (PILE). The pile is at full
      // resolution — a grain is one pixel.
      const px = x * k, py = y * k, pr = radius * k;
      const scrape = pileCtx.createRadialGradient(px, py, 0, px, py, pr * PILE.outer);
      scrape.addColorStop(0, "rgba(0,0,0,1)");
      scrape.addColorStop(PILE.inner / PILE.outer - 0.08, "rgba(0,0,0,1)");
      scrape.addColorStop(PILE.inner / PILE.outer, `rgba(0,0,0,${1 - PILE.keep})`);
      scrape.addColorStop(1, `rgba(0,0,0,${1 - PILE.keep})`);
      pileCtx.globalCompositeOperation = "destination-out";
      pileCtx.fillStyle = scrape;
      pileCtx.beginPath();
      pileCtx.arc(px, py, pr * PILE.outer, 0, 6.283);
      pileCtx.fill();
      pileCtx.globalCompositeOperation = "source-over";
      pileCtx.fillStyle = `rgb(${cr},${cg},${cb})`;
      for (let i = 0; i < PILE.specks; i++) {
        const at = rand() * 6.283, far = pr * (PILE.inner + rand() * (PILE.outer - PILE.inner));
        pileCtx.fillRect(Math.round(px + Math.cos(at) * far), Math.round(py + Math.sin(at) * far), 1, 1);
      }
    };

    const flush = () => {
      frame = 0;
      const pts = queue;
      queue = [];
      // Over an open book the layer is display:none — the page is not the
      // room's to dust.
      if (!pts.length || liveEl.getClientRects().length === 0) { last = null; return; }
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, wiped = false;
      const now = performance.now();
      for (const p of pts) {
        if (p.lift) { last = p.r ? { x: p.x, y: p.y } : null; continue; }
        if (!last) { last = { x: p.x, y: p.y }; continue; }
        const stamps = strokeStamps(last.x, last.y, p.x, p.y, p.r);
        if (!stamps.length) continue;
        const dist = Math.hypot(p.x - last.x, p.y - last.y);
        for (const s of stamps) stamp(s.x, s.y, p.r);
        const pad = p.r * PILE.outer + 4;
        minX = Math.min(minX, last.x - pad, p.x - pad); maxX = Math.max(maxX, last.x + pad, p.x + pad);
        minY = Math.min(minY, last.y - pad, p.y - pad); maxY = Math.max(maxY, last.y + pad, p.y + pad);
        if (!still) lift(last.x, last.y, p.x, p.y, p.r, dist, now);
        last = { x: p.x, y: p.y };
        wiped = true;
      }
      if (!wiped) return;
      compose(minX * k, minY * k, (maxX - minX) * k, (maxY - minY) * k);
      wipedAt = Date.now();
      applied = 1;
      settleSoon();
    };
    const enqueue = (x: number, y: number, r: number, liftHand = false) => {
      queue.push({ x, y, r, lift: liftHand });
      if (!frame) frame = requestAnimationFrame(flush);
    };

    // ── Settling ─────────────────────────────────────────────────────────
    let settleTimer = 0;
    const settle = () => {
      if (!wipedAt) { stopSettling(); return; }
      const want = cleanness(Date.now() - wipedAt);
      if (want >= applied) return;
      if (want <= 0) {
        maskCtx.clearRect(0, 0, mask.width, mask.height);
        pileCtx.clearRect(0, 0, pile.width, pile.height);
        wipedAt = 0;
        stopSettling();
      } else {
        // Canvas can only multiply what is there: fade by the ratio between
        // where the mask is and where the schedule says it should be.
        const fade = 1 - want / applied;
        for (const c of [maskCtx, pileCtx]) {
          c.globalCompositeOperation = "destination-out";
          c.fillStyle = `rgba(0,0,0,${fade})`;
          c.fillRect(0, 0, c.canvas.width, c.canvas.height);
          c.globalCompositeOperation = "source-over";
        }
        applied = want;
      }
      compose(0, 0, W, H);
    };
    const stopSettling = () => { window.clearInterval(settleTimer); settleTimer = 0; };
    const settleSoon = () => {
      if (!settleTimer && wipedAt && document.visibilityState === "visible") {
        settleTimer = window.setInterval(settle, SETTLE.tick);
      }
    };

    // ── What the wipe throws into the air ────────────────────────────────
    const motes: Mote[] = [];
    let airFrame = 0;
    let airBox: [number, number, number, number] | null = null;
    const lift = (x0: number, y0: number, x1: number, y1: number, r: number, dist: number, now: number) => {
      const n = motesFor(dist, MOTES.max - motes.length);
      for (let i = 0; i < n; i++) {
        const t = rand();
        const side = (rand() - 0.5) * 2 * r;
        const dx = (x1 - x0) / dist, dy = (y1 - y0) / dist;
        motes.push({
          x: x0 + (x1 - x0) * t - dy * side,
          y: y0 + (y1 - y0) * t + dx * side,
          // Thrown along the wipe, then it is only air: a slow rise and drift.
          vx: dx * (8 + rand() * 26) + (rand() - 0.5) * 14,
          vy: dy * (8 + rand() * 26) - 4 - rand() * 12,
          r: 0.5 + rand() * 0.8,
          born: now,
          life: MOTES.life[0] + rand() * (MOTES.life[1] - MOTES.life[0]),
          seed: rand() * 6.283,
        });
      }
      if (motes.length && !airFrame) { airLast = now; airFrame = requestAnimationFrame(drift); }
    };
    let airLast = 0;
    const drift = (now: number) => {
      const dt = Math.min(0.05, (now - airLast) / 1000);
      airLast = now;
      if (airBox) airCtx.clearRect(...airBox);
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      airCtx.fillStyle = `rgb(${cr},${cg},${cb})`;
      for (let i = motes.length - 1; i >= 0; i--) {
        const m = motes[i];
        const age = now - m.born;
        if (age >= m.life) { motes.splice(i, 1); continue; }
        // The throw dies away in the first third of a second; the drift does not.
        const drag = Math.exp(-dt * 3.2);
        m.vx = m.vx * drag + Math.sin(now / 700 + m.seed) * 9 * dt;
        m.vy = m.vy * drag - 5 * dt;
        m.x += m.vx * dt;
        m.y += m.vy * dt;
        const px = m.x * k, py = m.y * k;
        airCtx.globalAlpha = moteAlpha(age, m.life) * MOTES.alpha;
        airCtx.beginPath();
        airCtx.arc(px, py, m.r, 0, 6.283);
        airCtx.fill();
        minX = Math.min(minX, px - 3); maxX = Math.max(maxX, px + 3);
        minY = Math.min(minY, py - 3); maxY = Math.max(maxY, py + 3);
      }
      airCtx.globalAlpha = 1;
      airBox = motes.length ? [minX, minY, maxX - minX, maxY - minY] : null;
      airFrame = motes.length ? requestAnimationFrame(drift) : 0;
    };

    // ── The hand ─────────────────────────────────────────────────────────
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType === "touch") return; // fingers come through the touch events below
      enqueue(e.clientX, e.clientY, WIPE_RADIUS.mouse);
    };
    const onLeave = () => enqueue(0, 0, 0, true);
    // Passive, both of them: a finger wipes the dust as it scrolls the page,
    // and the page scrolls exactly as it did.
    const onTouchStart = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) enqueue(t.clientX, t.clientY, WIPE_RADIUS.touch, true);
    };
    const onTouchMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (t) enqueue(t.clientX, t.clientY, WIPE_RADIUS.touch);
    };
    let resizeTimer = 0;
    const onResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => { stopSettling(); build(); }, 160);
    };
    const onVisible = () => {
      if (document.visibilityState === "hidden") { stopSettling(); return; }
      // Catch up on whatever settled while nobody was looking.
      if (wipedAt) { settle(); settleSoon(); }
    };

    build();
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);
    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(airFrame);
      stopSettling();
      window.clearTimeout(resizeTimer);
      window.removeEventListener("pointermove", onPointer);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [clean, override]);

  return (
    <div className="cc-room dl-room" data-over="" aria-hidden="true">
      {!clean && <canvas ref={live} className="dl-room-dust" />}
      {!clean && <canvas ref={air} className="dl-room-air" />}
      <div key={strike} className="dl-room-strike" />
    </div>
  );
};

export default DesolateLabRoom;
