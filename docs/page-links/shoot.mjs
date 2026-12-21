// Page links in Chat → the reader, through the dev-only lab
// (#/arena-lab?reader&pagelinks). Taps each link, checks the page the reader
// lands on and that the words are lit, and screenshots it. Writes PNGs + checks.json.
//
//   PORT=5199 node docs/page-links/shoot.mjs        (needs vite running on PORT)
import { spawn } from "node:child_process";
import fs from "node:fs";

const OUT = process.env.OUT || `${process.env.TMPDIR || "/tmp"}/page-links-shots`;
const PORT = Number(process.env.PORT || 5199);
const URL_ = `http://localhost:${PORT}/#/arena-lab?reader&pagelinks`;
const cdpPort = 9337;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn("chromium", ["--headless=new", `--remote-debugging-port=${cdpPort}`, "--no-first-run", "--hide-scrollbars", `--user-data-dir=${process.env.TMPDIR || "/tmp"}/page-links-chrome`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
chrome.stderr.on("data", (d) => { if (process.env.DEBUG) process.stderr.write(d); });
let targets = null;
for (let i = 0; i < 60 && !targets; i++) { await sleep(500); try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); } catch { /* starting */ } }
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
await send("Page.enable");
const ev = async (expr) => (await send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, "base64")); };

const VIEWS = [
  { n: "phone-360", w: 360, h: 780, touch: true, dpr: 2 },
  { n: "tile-476", w: 476, h: 506, touch: false, dpr: 2 },
  { n: "desk-956", w: 956, h: 506, touch: false, dpr: 2 },
];
// Which link → which page the words are really on.
const CASES = [
  { label: "p. 1", expect: 3, lit: true },   // estimate 1, words on page 3
  { label: "p. 2", expect: 2, lit: true },
  { label: "page 4", expect: 4, lit: false }, // plain text: just the page
  { label: "p. 5", expect: 5, lit: false },
];

const checks = [];
const waitFor = async (expr, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(150); } return false; };
const readerPage = `(() => { const m = (document.body.innerText.match(/(\\d+)\\s*(?:\\/|of)\\s*5\\b/) || [])[1]; return m ? Number(m) : null; })()`;

for (const v of VIEWS) {
  await send("Emulation.setDeviceMetricsOverride", { width: v.w, height: v.h, deviceScaleFactor: v.dpr, mobile: v.touch });
  await send("Emulation.setTouchEmulationEnabled", { enabled: v.touch });
  for (const c of CASES) {
    await send("Page.navigate", { url: "about:blank" });
    await sleep(200);
    await send("Page.navigate", { url: URL_ });
    const ready = await waitFor(`[...document.querySelectorAll('.cc-page-link')].length >= 4`, 15000);
    if (!ready) { checks.push({ view: v.n, link: c.label, ok: false, why: "links never rendered" }); continue; }
    if (c === CASES[0]) {
      await ev(`document.querySelector('.cc-page-link')?.scrollIntoView({block:'center'})`);
      await sleep(300);
      await shot(`${v.n}-chat`);
    }
    const tapped = await ev(`(() => { const b = [...document.querySelectorAll('.cc-page-link')].find((x) => x.textContent.replace('menu_book','').trim() === ${JSON.stringify(c.label)}); if (!b) return false; b.click(); return true; })()`);
    if (!tapped) { checks.push({ view: v.n, link: c.label, ok: false, why: "link not found" }); continue; }
    const lit = c.lit ? await waitFor(`document.querySelectorAll('.locate-hl').length > 0`, 10000) : false;
    await sleep(c.lit ? 600 : 2500);
    const page = await ev(readerPage);
    const onReader = await ev(`!!document.querySelector('.react-pdf__Page')`);
    const ok = onReader && page === c.expect && (!c.lit || lit);
    checks.push({ view: v.n, link: c.label, expectPage: c.expect, page, onReader, lit, ok });
    await shot(`${v.n}-${c.label.replace(/[^a-z0-9]+/gi, "")}`);
  }
}
fs.writeFileSync(`${OUT}/checks.json`, JSON.stringify({ checks, errors }, null, 2));
console.log(JSON.stringify({ checks, errors }, null, 1));
chrome.kill();
process.exit(0);
