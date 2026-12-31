// The "Found in a book" loop through the dev-only lab (#/arena-lab?reader&found):
// the answer and the save card in Chat, Details opened, the card → the note,
// the note's "Open page 3" → the reader lit on the words. Screenshots each
// step at phone and tile sizes and writes checks.json.
//
//   PORT=5199 node docs/found-in-a-book/shoot.mjs     (needs vite running on PORT)
import { spawn } from "node:child_process";
import fs from "node:fs";

const OUT = process.env.OUT || `${process.env.TMPDIR || "/tmp"}/found-shots`;
const PORT = Number(process.env.PORT || 5199);
const URL_ = `http://localhost:${PORT}/#/arena-lab?reader&found`;
const cdpPort = Number(process.env.CDP_PORT || 9341);
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn("chromium", ["--headless=new", `--remote-debugging-port=${cdpPort}`, "--no-first-run", "--hide-scrollbars", `--user-data-dir=${process.env.TMPDIR || "/tmp"}/found-chrome-${cdpPort}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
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
const waitFor = async (expr, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr)) return true; await sleep(120); } return false; };

const VIEWS = [
  { n: "phone-360", w: 360, h: 780, touch: true, dpr: 2 },
  { n: "tile-476", w: 476, h: 506, touch: false, dpr: 2 },
  { n: "desk-956", w: 956, h: 506, touch: false, dpr: 2 },
];
const checks = [];
const check = (view, step, ok, extra = {}) => checks.push({ view, step, ok: !!ok, ...extra });

for (const v of VIEWS) {
  await send("Emulation.setDeviceMetricsOverride", { width: v.w, height: v.h, deviceScaleFactor: v.dpr, mobile: v.touch });
  await send("Emulation.setTouchEmulationEnabled", { enabled: v.touch });
  await send("Page.navigate", { url: "about:blank" });
  await sleep(200);
  await send("Page.navigate", { url: URL_ });
  const card = await waitFor(`!!document.querySelector('[data-testid=saved-note-card]')`, 20000);
  check(v.n, "card shows", card);
  await sleep(900);
  // Ask: the answer with its pages, nothing technical above it.
  await ev(`document.querySelector('.cc-page-link')?.scrollIntoView({block:'start'})`);
  await sleep(300);
  await shot(`${v.n}-1-ask`);
  const visibleText = await ev(`document.querySelector('[data-bubble-id]')?.closest('div.overflow-y-auto, main')?.innerText || document.body.innerText`);
  check(v.n, "no plumbing up front", !/Searched \d|failed:|violates|Prompt:|in context/.test(visibleText.replace(/Details[\s\S]*/g, "")), {});
  // Save: the card.
  await ev(`document.querySelector('[data-testid=saved-note-card]').scrollIntoView({block:'center'})`);
  await sleep(400);
  await shot(`${v.n}-2-save`);
  const cardText = await ev(`document.querySelector('[data-testid=saved-note-card]').innerText`);
  check(v.n, "card says title, notebook, book, page", /life extension/i.test(cardText) && /Network rules/.test(cardText) && /p\. 3/.test(cardText) && !/Lab Press/.test(cardText), { cardText });
  const redBoxes = await ev(`[...document.querySelectorAll('.text-destructive')].filter((e) => e.offsetParent && !e.closest('details')).map((e) => e.innerText.slice(0, 80))`);
  check(v.n, "no red error for the retried save", redBoxes.length === 0, { redBoxes });
  // Details, opened.
  await ev(`[...document.querySelectorAll('details.reply-details')].pop().open = true`);
  await sleep(300);
  await ev(`[...document.querySelectorAll('details.reply-details')].pop().scrollIntoView({block:'center'})`);
  await sleep(200);
  await shot(`${v.n}-3-details`);
  const det = await ev(`[...document.querySelectorAll('details.reply-details')].pop().innerText`);
  check(v.n, "details keep the steps", /retried/.test(det) && /link_memory_entries failed/.test(det), {});
  await ev(`[...document.querySelectorAll('details.reply-details')].pop().open = false`);
  // Card → note.
  await ev(`document.querySelector('[data-testid=saved-note-card]').click()`);
  const note = await waitFor(`!!document.querySelector('[data-testid=note-page-link]')`, 10000);
  check(v.n, "card opens the note", note);
  await sleep(500);
  await shot(`${v.n}-4-note`);
  const noteText = await ev(`document.body.innerText`);
  check(v.n, "note is for people", note && !/8d4e18a1|Book ID|Pointer:/.test(noteText) && /Open page 3/.test(noteText), {});
  // Note → the reader, lit.
  await ev(`document.querySelector('[data-testid=note-page-link]')?.click()`);
  const lit = await waitFor(`document.querySelectorAll('.locate-hl').length > 0`, 15000);
  // First visit only: the reader's tap-zone tips. A real reader has seen them.
  await ev(`[...document.querySelectorAll('button')].find((b) => b.innerText.trim() === 'Got it')?.click()`);
  await sleep(250);
  await shot(`${v.n}-5-open-a`);
  await sleep(900);
  await shot(`${v.n}-5-open-b`);
  const state = await ev(`(() => {
    const hl = document.querySelector('.locate-hl'); const r = hl?.getBoundingClientRect();
    const pill = document.querySelector('.found-pill')?.innerText || null;
    const page = (document.body.innerText.match(/(\\d+)\\s*(?:\\/|of)\\s*5\\b/) || [])[1];
    const fs = [...document.querySelectorAll('.textLayer span')].map((s) => parseFloat(getComputedStyle(s).fontSize) * (s.getBoundingClientRect().height / (s.offsetHeight || 1))).filter(Boolean);
    return { rect: r ? [Math.round(r.left), Math.round(r.top), Math.round(r.right), Math.round(r.bottom)] : null, inView: r ? r.top >= 0 && r.bottom <= innerHeight && r.left >= -2 && r.left < innerWidth * 0.25 : false, pill, page: Number(page), lines: document.querySelectorAll('.locate-hl').length, textPx: fs.length ? fs.sort((a,b)=>a-b)[Math.floor(fs.length/2)] : null };
  })()`);
  check(v.n, "reader lands lit on p. 3, first words in view", lit && state.inView && state.page === 3 && /Found on p\. 3/.test(state.pill || ""), state);
  await sleep(2600);
  await shot(`${v.n}-5-open-c`);
  const stays = await ev(`document.querySelectorAll('.locate-hl').length > 0 && !document.querySelector('.found-pill')`);
  check(v.n, "highlight stays, pill gone", stays);
}
fs.writeFileSync(`${OUT}/checks.json`, JSON.stringify({ checks, errors }, null, 2));
console.log(JSON.stringify({ checks, errors }, null, 1));
chrome.kill();
process.exit(0);
