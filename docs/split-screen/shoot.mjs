// Android split-screen size matrix: Chat, Library and Read through the
// dev-only lab routes, every phone size with touch emulation ON (without it
// the 85% mouse-screen root font makes everything look ~18% roomier than a
// real phone). Writes PNGs + metrics.json (header / dock / composer heights,
// horizontal overflow) and a keyboard check: focus the Chat composer, shrink
// the window the way `interactive-widget=resizes-content` does, and confirm
// the dock steps aside and the composer stays on screen.
//
//   npm run shoot:split                       (starts its own vite on 8094)
//   OUT=some/dir PORT=8094 node docs/split-screen/shoot.mjs [size-filter]
import { spawn } from "node:child_process";
import fs from "node:fs";

const OUT = process.env.OUT || "docs/split-screen/shots";
const PORT = Number(process.env.PORT || 8094);
const ORIGIN = `http://localhost:${PORT}`;
const cdpPort = 9334;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Our own dev server unless one is already answering on PORT.
let vite = null;
try { await fetch(ORIGIN); } catch {
  vite = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
  for (let i = 0; i < 60; i++) { try { await fetch(ORIGIN); break; } catch { await sleep(500); } }
}

const chrome = spawn("chromium", ["--headless=new", `--remote-debugging-port=${cdpPort}`, "--no-first-run", "--hide-scrollbars", `--user-data-dir=${process.env.TMPDIR || "/tmp"}/split-screen-chrome`, "about:blank"], { stdio: "ignore" });
await sleep(2500);
const targets = await (await fetch(`http://localhost:${cdpPort}/json`)).json();
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { pending.get(d.id)(d); pending.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 300) ?? d.params.exceptionDetails.text);
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Runtime.enable");
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, "base64")); };

const MEASURE = `(() => { const r = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); const cs = getComputedStyle(el); return { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height), shown: cs.opacity !== '0' && cs.display !== 'none' && b.bottom > 0 && b.top < innerHeight }; };
  return JSON.stringify({ vw: innerWidth, vh: innerHeight, header: r(document.querySelector('[data-app-header]')), dock: r(document.querySelector('[data-mobile-nav]')),
    composer: r(document.querySelector('.cc-counsel-composer')), log: r(document.querySelector('.cc-counsel-log')), keyboardOpen: document.documentElement.classList.contains('cc-keyboard-open'),
    overflowX: document.documentElement.scrollWidth > innerWidth }); })()`;

// Estimated Android window sizes (CSS px) — see the research report; Google
// publishes no measured split-screen sizes.
const VIEWS = [
  { n: "third-412x260", w: 412, h: 260, touch: true, dpr: 2.6 },
  { n: "half-360x350", w: 360, h: 350, touch: true, dpr: 3 },
  { n: "half-412x400", w: 412, h: 400, touch: true, dpr: 2.6 },
  { n: "land-half-450x300", w: 450, h: 300, touch: true, dpr: 2.6 },
  { n: "land-split-800x300", w: 800, h: 300, touch: true, dpr: 2 },
  { n: "tablet-third-280x650", w: 280, h: 650, touch: true, dpr: 2 },
  { n: "fold-half-490x1000", w: 490, h: 1000, touch: true, dpr: 2 },
  { n: "phone-land-915x412", w: 915, h: 412, touch: true, dpr: 2.6 },
  { n: "fold-802x802", w: 802, h: 802, touch: true, dpr: 2 },
  { n: "phone-360x780", w: 360, h: 780, touch: true, dpr: 3 },
  { n: "desk-956x506", w: 956, h: 506, touch: false, dpr: 2 },
  { n: "desk-476x506", w: 476, h: 506, touch: false, dpr: 2 },
];
const LABS = [
  { n: "chat", hash: "#/arena-lab?chat" },
  { n: "library", hash: "#/arena-lab?library" },
  { n: "read", hash: "#/arena-lab?reader&html" },
];
const only = process.argv[2];
const metrics = {};
const setSize = async (v, h = v.h) => {
  await send("Emulation.setDeviceMetricsOverride", { width: v.w, height: h, deviceScaleFactor: v.dpr, mobile: v.touch });
  await send("Emulation.setTouchEmulationEnabled", { enabled: v.touch });
};
for (const v of VIEWS) {
  if (only && !v.n.includes(only)) continue;
  for (const lab of LABS) {
    await setSize(v);
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: ORIGIN + "/" + lab.hash });
    await sleep(4000);
    // Tips would cover the first screen; this matrix is about the layout.
    await ev(`document.querySelector('[aria-label="Close tip"]')?.click()`);
    await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Got it')?.click()`);
    await sleep(300);
    metrics[`${v.n}-${lab.n}`] = JSON.parse(await ev(MEASURE));
    await shot(`${v.n}-${lab.n}`);
  }
  // Keyboard: phone sizes only — focus the composer, then shrink the window
  // by a keyboard's height the way Chrome does under resizes-content.
  if (v.touch && v.w < 640 || v.touch && v.h < 480) {
    await setSize(v);
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: ORIGIN + "/#/arena-lab?chat" });
    await sleep(4000);
    await ev(`document.querySelector('[aria-label="Close tip"]')?.click()`);
    await ev(`document.querySelector('.cc-counsel-composer textarea')?.focus()`);
    await sleep(200);
    await setSize(v, Math.max(120, Math.round(v.h * 0.55)));
    await sleep(600);
    metrics[`${v.n}-keyboard`] = JSON.parse(await ev(MEASURE));
    await shot(`${v.n}-keyboard`);
  }
}
fs.writeFileSync(`${OUT}/metrics.json`, JSON.stringify({ metrics, errors: [...new Set(errors)].slice(0, 20) }, null, 2));
console.log(JSON.stringify(metrics, null, 1).slice(0, 200), "…", Object.keys(metrics).length, "views;", errors.length, "page errors");
ws.close(); chrome.kill(); vite?.kill();
process.exit(0);
