// Screenshots of choosing books for Chat on a shelf, every theme, through the
// dev-only lab route. Start `npx vite --port 8094 --strictPort`, then:
//   OUT=docs/shelf-pick/shots node docs/shelf-pick/shoot.mjs
import { spawn } from "node:child_process";
import fs from "node:fs";
const OUT = process.env.OUT;
const BASE = "http://localhost:8094/#/arena-lab?library";
const port = 9336;
fs.mkdirSync(OUT, { recursive: true });
const chrome = spawn("chromium", ["--headless=new", `--remote-debugging-port=${port}`, "--no-first-run", "--hide-scrollbars", `--user-data-dir=${process.env.PROFILE}`, "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let targets;
for (let i = 0; i < 20 && !targets; i++) { await sleep(700); targets = await fetch(`http://localhost:${port}/json`).then((r) => r.json(), () => null); }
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
const click = async (expr) => {
  const p = await ev(`(() => { const e = ${expr}; if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]); })()`);
  if (!p) return false;
  const [x, y] = JSON.parse(p);
  await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
  await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
  return true;
};
const byText = (t) => `[...document.querySelectorAll('button')].find(b => (b.textContent || '').includes(${JSON.stringify(t)}) && b.offsetParent)`;
const THEMES = (process.env.THEMES || "bookworm-studio,aurora,desolate-lab,dexters-lab,fruit-stripe,scriptorium").split(",");
const VIEWS = [{ n: "956", w: 956, h: 506, touch: false, dpr: 1 }, { n: "phone", w: 390, h: 800, touch: true, dpr: 2 }];
const report = {};
for (const v of VIEWS) {
  await send("Emulation.setDeviceMetricsOverride", { width: v.w, height: v.h, deviceScaleFactor: v.dpr, mobile: v.touch });
  await send("Emulation.setTouchEmulationEnabled", { enabled: v.touch });
  for (const t of THEMES) {
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: BASE });
    await sleep(600);
    await ev(`localStorage.setItem('cc-theme', ${JSON.stringify(t)}); localStorage.removeItem('vault_deck_tab'); true`);
    await send("Page.reload");
    await sleep(2200);
    // Open a shelf with several books.
    await click(`document.querySelector('[data-shelf-picker]')`);
    await sleep(400);
    const best = await ev(`(() => { const rows = [...document.querySelectorAll('.cc-shelf-row')].slice(1); let b = null, n = -1; rows.forEach((r, i) => { const c = +(r.querySelector('.cc-deck-count')?.textContent || 0); if (c > n && c <= 8) { n = c; b = i + 1; } }); return b; })()`);
    await click(`document.querySelectorAll('.cc-shelf-row')[${best}]`);
    await sleep(500);
    await click(`[...document.querySelectorAll('.cc-deck-go button')].find(b => /Ask Chat|Open Chat/.test(b.textContent))`);
    await sleep(120);
    await shot(`${v.n}-${t}-1-dealing`);
    await sleep(500);
    // Leave two out.
    await click(`document.querySelectorAll('.cc-pick')[1]`);
    await click(`document.querySelectorAll('.cc-pick')[3]`);
    await sleep(700);
    await click(`document.querySelectorAll('.cc-pick')[3]`);
    await sleep(90);
    await shot(`${v.n}-${t}-2-repick-midflight`);
    await sleep(600);
    await ev(`document.querySelector('.cc-deck').scrollIntoView({block:'start'})`);
    await sleep(200);
    await shot(`${v.n}-${t}-3-chosen`);
    report[`${v.n}-${t}`] = JSON.parse(await ev(`JSON.stringify({ tiles: document.querySelectorAll('.cc-pick').length, picked: document.querySelectorAll('.cc-pick[data-picked]').length, count: document.querySelector('.cc-pick-count')?.textContent, overflowX: document.documentElement.scrollWidth > innerWidth, theme: document.documentElement.dataset.theme })`));
    await click(`document.querySelector('.cc-pick-go')`);
    await sleep(130);
    await shot(`${v.n}-${t}-4-launch`);
    await sleep(600);
    report[`${v.n}-${t}`].after = await ev(`location.hash`);
  }
}
fs.writeFileSync(`${OUT}/results.json`, JSON.stringify({ report, errors }, null, 2));
console.log(JSON.stringify({ report, errors }, null, 1));
chrome.kill();
process.exit(0);
