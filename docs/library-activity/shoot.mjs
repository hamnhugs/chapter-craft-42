// The Library's use states, filters, tidy-up and profile, plus a real timed
// read, through the dev-only lab route. Start `npx vite --port 8095 --strictPort`, then:
//   VIEW=phone PROFILE=/tmp/ccshoot OUT=docs/library-activity/shots node docs/library-activity/shoot.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
const { OUT, PROFILE, VIEW = "phone" } = process.env; // VIEW: phone | 956
const PORT = VIEW === "phone" ? 9341 : 9342;
const BASE = "http://localhost:8095/#/arena-lab";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(OUT, { recursive: true });
const chrome = spawn("chromium", ["--headless=new", `--remote-debugging-port=${PORT}`, "--no-first-run", "--hide-scrollbars", `--user-data-dir=${PROFILE}`, "about:blank"], { stdio: "ignore" });
let ready;
for (let i = 0; i < 40 && !ready; i++) { await sleep(250); ready = await fetch(`http://localhost:${PORT}/json/version`).then((r) => r.ok, () => false); }
const errors = [], report = {};
async function page(w, h, touch, theme, hash) {
  const t = await fetch(`http://localhost:${PORT}/json/new?about:blank`, { method: "PUT" }).then((r) => r.json());
  const ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); } if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 200)); };
  const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (e) => (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `localStorage.setItem('cc-theme', ${JSON.stringify(theme)}); localStorage.removeItem('cc_library_tidy_anon')` });
  await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: touch ? 2 : 1, mobile: touch });
  await send("Emulation.setTouchEmulationEnabled", { enabled: touch });
  await send("Page.navigate", { url: BASE + hash });
  return {
    ev, send,
    until: async (e) => { for (let i = 0; i < 80; i++) { if (await ev(`!!(${e})`)) return true; await sleep(250); } errors.push(`${theme} ${w}: never saw ${e}`); return false; },
    shot: async (n) => fs.writeFileSync(`${OUT}/${n}.png`, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64")),
    close: () => fetch(`http://localhost:${PORT}/json/close/${t.id}`),
  };
}
const btn = (t) => `[...document.querySelectorAll('button')].find(b => b.offsetParent && b.textContent.toLowerCase().includes(${JSON.stringify(t)}))`;
const THEMES = ["bookworm-studio", "aurora", "desolate-lab", "dexters-lab", "fruit-stripe", "scriptorium"];
for (const [n, w, h, touch] of [["phone", 390, 800, true], ["956", 956, 506, false]].filter((v) => v[0] === VIEW)) for (const t of THEMES) {
  const p = await page(w, h, touch, t, "?library");
  await p.until(`document.querySelector('.cc-use-row')`); await sleep(500);
  await p.ev(`document.querySelector('.cc-tidy').scrollIntoView({block:'start'})`); await sleep(350);
  await p.shot(`${n}-${t}-cards`);
  report[`${n}-${t}`] = await p.ev(`({chips:[...document.querySelectorAll('.cc-use-chip')].map(c=>c.innerText.replace(/\\s+/g,' ')), overflow: document.documentElement.scrollWidth>innerWidth})`);
  if (t === "bookworm-studio" || t === "scriptorium") {
    await p.ev(`${btn("take a look")}.click()`); await sleep(600); await p.shot(`${n}-${t}-tidy`);
    const count = `document.querySelectorAll('.cc-tidy-book').length`;
    const before = await p.ev(count);
    await p.ev(`document.querySelector('[aria-label^="Keep "]').click()`); await sleep(150);
    const kept = await p.ev(count);
    await p.ev(`document.querySelector('[aria-label^="Move to Trash"], [aria-label^="Delete:"]').click()`); await sleep(300);
    report[`${n}-${t}`].tidy = [before, kept, await p.ev(count)];
    await p.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(500);
    await p.ev(`[...document.querySelectorAll('section[aria-label="Collection"] [data-deck-card]')].find(c=>c.dataset.use==='active').click()`); await sleep(250);
    await p.ev(`${btn("info")}.click()`); await sleep(500); await p.shot(`${n}-${t}-profile`);
  }
  await p.close();
}
// A real read: the clock runs, a page turn is kept, and the time is written.
const p = await page(956, 506, false, "bookworm-studio", "?reader");
await p.until(`document.querySelector('.react-pdf__Page__canvas')`);
await sleep(17000);
report.read = await p.ev(`JSON.parse(localStorage.getItem('cc_reading_log_anon')).books['lab-reader-book']`);
console.log(JSON.stringify({ report, errors }, null, 1));
chrome.kill(); process.exit(0);
