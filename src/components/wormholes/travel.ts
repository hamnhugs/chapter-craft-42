/**
 * Going through a wormhole: a second or so of falling down a tunnel made of
 * the words themselves. This page's sentence rushes past first; the other
 * book's comes up to meet you. It covers the change of book, and it is over
 * whether or not the book has loaded.
 *
 * With reduced motion there is no tunnel; the book simply changes.
 */
const MS = 1250;

export function travel(fromWords: string, toWords: string, halfway: () => void): void {
  const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const canvas = document.createElement("canvas");
  const ctx = still ? null : canvas.getContext("2d");
  if (!ctx) { halfway(); return; }

  const css = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => { const v = css.getPropertyValue(name).trim(); return v ? `hsl(${v}` : `hsl(${fallback}`; };
  const paper = token("--background", "265 42% 10%");
  const ink = token("--foreground", "270 100% 93%");
  const glow = token("--primary", "286 100% 85%");
  const face = css.getPropertyValue("--font-headline") || "serif";

  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = window.innerWidth;
  const h = window.innerHeight;
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  canvas.setAttribute("aria-hidden", "true");
  canvas.dataset.wormholeTravel = "";
  Object.assign(canvas.style, { position: "fixed", inset: "0", width: "100%", height: "100%", zIndex: "90", pointerEvents: "none" });
  document.body.appendChild(canvas);

  // Each word sits on the tunnel wall, further down than the one before.
  const near = fromWords.split(/\s+/).filter(Boolean).slice(0, 26);
  const words = [...near, ...toWords.split(/\s+/).filter(Boolean).slice(0, 26)];
  const turn = 2.399963; // the golden angle: no two neighbours line up
  const reach = Math.hypot(w, h) / 2;
  const depth = 3.4;

  let start = 0;
  let turned = false;
  const change = () => { if (!turned) { turned = true; halfway(); } };
  const frame = (now: number) => {
    start ||= now;
    const t = Math.min(1, (now - start) / MS);
    // Slow in, fast through the middle, slow out.
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const cover = Math.min(1, t / 0.22) * Math.min(1, (1 - t) / 0.25);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = `${paper} / ${cover})`;
    ctx.fillRect(0, 0, w, h);
    ctx.translate(w / 2, h / 2);
    const at = e * (depth + 0.6);
    for (let i = 0; i < 14; i++) {
      const z = (((i / 14) * depth - at) % depth + depth) % depth;
      const r = (reach * 0.16) / (z + 0.08);
      if (r > reach * 1.6) continue;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.lineWidth = Math.min(3, r / 90 + 0.4);
      ctx.strokeStyle = `${glow} / ${(cover * 0.5 * Math.min(1, 1.2 - z / depth)).toFixed(3)})`;
      ctx.stroke();
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    words.forEach((word, i) => {
      const z = 0.25 + (i / words.length) * depth - at;
      if (z < 0.04 || z > depth) return;
      const r = (reach * 0.17) / z;
      const size = Math.min(120, 15 / z);
      if (r > reach * 1.5 || size < 4) return;
      const a = i * turn + e * 1.1;
      ctx.save();
      ctx.translate(Math.cos(a) * r, Math.sin(a) * r);
      ctx.font = `700 ${size}px ${face}`;
      ctx.fillStyle = `${i < near.length ? ink : glow} / ${(cover * Math.min(1, (depth - z) / 1.4) * Math.min(1, z / 0.12)).toFixed(3)})`;
      ctx.fillText(word, 0, 0);
      ctx.restore();
    });
    if (t >= 0.4) change();
    if (t < 1) requestAnimationFrame(frame);
    else canvas.remove();
  };
  requestAnimationFrame(frame);
  // A tab in the background gets no frames: arrive anyway.
  window.setTimeout(() => { change(); canvas.remove(); }, MS + 600);
}
