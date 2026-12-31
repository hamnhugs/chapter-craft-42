// Rich notes + press-and-hold selection at phone, half-tile and desktop sizes,
// through the dev-only lab (#/arena-lab?richnotes). Writes PNGs + checks.json.
//
//   PORT=5199 node docs/rich-notes/shoot.mjs        (needs vite running on PORT)
import { spawn } from "node:child_process";
import fs from "node:fs";

const OUT = process.env.OUT || `${process.env.TMPDIR || "/tmp"}/rich-notes-shots`;
const PORT = Number(process.env.PORT || 5199);
const ORIGIN = `http://localhost:${PORT}`;
const cdpPort = 9335;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const chrome = spawn("chromium", ["--headless=new", `--remote-debugging-port=${cdpPort}`, "--no-first-run", "--hide-scrollbars", `--user-data-dir=${process.env.TMPDIR || "/tmp"}/rich-notes-chrome`, "about:blank"], { stdio: "ignore" });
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

const VIEWS = [
  { n: "phone-360", w: 360, h: 780, touch: true, dpr: 3 },
  { n: "tile-476", w: 476, h: 506, touch: false, dpr: 2 },
  { n: "desk-956", w: 956, h: 506, touch: false, dpr: 2 },
  { n: "desk-1280", w: 1280, h: 800, touch: false, dpr: 1 },
];
const setSize = async (v, h = v.h) => {
  await send("Emulation.setDeviceMetricsOverride", { width: v.w, height: h, deviceScaleFactor: v.dpr, mobile: v.touch });
  await send("Emulation.setTouchEmulationEnabled", { enabled: v.touch });
};
const center = async (sel) => JSON.parse(await ev(`(() => { const el = ${sel}; if (!el) return "null"; el.scrollIntoView({block:"center"}); const b = el.getBoundingClientRect(); return JSON.stringify({ x: b.left + b.width / 2, y: b.top + b.height / 2 }); })()`));
const noteRow = (title) => `[...document.querySelectorAll('li button')].find(b => b.textContent.includes(${JSON.stringify(title)}))`;
const hold = async (v, p, ms = 650) => {
  if (v.touch) {
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] });
    await sleep(ms);
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  } else {
    await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y });
    await send("Input.dispatchMouseEvent", { type: "mousePressed", x: p.x, y: p.y, button: "left", clickCount: 1 });
    await sleep(ms);
    await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: p.x, y: p.y, button: "left", clickCount: 1 });
  }
};
const tap = (v, p) => hold(v, p, 40);
const overflow = `(() => { const sc = document.querySelector('main') || document.body; const bad = [...document.querySelectorAll('.cc-rich *')].filter(el => { const b = el.getBoundingClientRect(); const r = document.querySelector('.cc-rich').getBoundingClientRect(); return b.right > r.right + 1 && !el.closest('.cc-code pre, .cc-math-display, .cc-table-scroll, .cc-diagram-full'); }).slice(0, 5).map(el => el.tagName + '.' + el.className); return JSON.stringify({ pageX: document.documentElement.scrollWidth > innerWidth, sticksOut: bad }); })()`;

const checks = {};
const NOTES = ["The three Stoics compared", "Compound interest in Seneca", "How a Stoic judges an event", "A diagram that will not draw"];
const themes = [["bookworm-studio", null], ["scriptorium", "day"]];
for (const v of VIEWS) {
  for (const [theme, face] of themes) {
    if (face && v.n !== "phone-360" && v.n !== "desk-1280") continue;
    const tag = `${v.n}-${theme}${face ? "-" + face : ""}`;
    await setSize(v);
    await send("Page.navigate", { url: ORIGIN + "/" });
    await sleep(800);
    await ev(`localStorage.setItem("cc-theme", ${JSON.stringify(theme)}); ${face ? `localStorage.setItem("cc-face:${theme}", "${face}");` : ""} true`);
    await send("Page.navigate", { url: "about:blank" });
    await send("Page.navigate", { url: ORIGIN + "/#/arena-lab?richnotes" });
    await sleep(4000);
    await ev(`document.querySelector('[aria-label="Close tip"]')?.click()`);
    await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Got it')?.click()`);
    await sleep(300);
    await shot(`${tag}-list`);
    for (const t of NOTES) {
      await ev(`${noteRow(t)}?.click()`);
      await sleep(2500);
      await setSize(v, 2200); await sleep(600);
      checks[`${tag}-${t}`] = JSON.parse(await ev(overflow));
      await shot(`${tag}-note-${NOTES.indexOf(t)}`);
      await setSize(v); await sleep(200);
      await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Meditations') && b.querySelector('.material-symbols-outlined'))?.click()`);
      await sleep(600);
    }
  }
  // Undo Chat's last change (lab saved a snapshot for the math note)
  await ev(`${noteRow("Compound interest in Seneca")}?.click()`); await sleep(1500);
  const undoBar = await ev(`document.querySelector('[role="status"]')?.textContent || ""`);
  await ev(`[...document.querySelectorAll('[role="status"] button')].find(b => b.textContent.trim() === 'Undo')?.click()`); await sleep(600);
  const afterUndo = await ev(`document.querySelector('.cc-rich')?.textContent || ""`);
  const codeColoured = await ev(`document.querySelectorAll('.cc-code code span[style*="--shiki"]').length`);
  checks[`${v.n}-undo`] = { undoBar, afterUndo, barGone: !(await ev(`!!document.querySelector('[role="status"] button')`)) };
  await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Meditations') && b.querySelector('.material-symbols-outlined'))?.click()`);
  await sleep(600);
  // Ticking a box saves the note
  await ev(`${noteRow("The three Stoics compared")}?.click()`); await sleep(1500);
  const before = await ev(`[...document.querySelectorAll('.cc-task-box')].map(b => b.checked).join(',')`);
  await ev(`document.querySelectorAll('.cc-task-box')[1]?.click()`); await sleep(300);
  const after = await ev(`[...document.querySelectorAll('.cc-task-box')].map(b => b.checked).join(',')`);
  checks[`${v.n}-tick`] = { before, after };
  await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.includes('Meditations') && b.querySelector('.material-symbols-outlined'))?.click()`);
  await sleep(600);
  // Footnote link stays on the page (hash route untouched)
  // Press and hold → pick; tap another → two picked; Forget → confirm
  const p1 = await center(noteRow("Memento mori"));
  await hold(v, p1); await sleep(300);
  const opened = await ev(`!!document.querySelector('article')`);
  const p2 = await center(noteRow("A diagram that will not draw"));
  await tap(v, p2); await sleep(300);
  const picked = await ev(`document.querySelector('[role="toolbar"][aria-label="Picked notes"]')?.textContent || ""`);
  await shot(`${v.n}-picked`);
  await ev(`[...document.querySelectorAll('[role="toolbar"] button')].find(b => b.textContent.trim() === 'Forget')?.click()`);
  await sleep(500);
  await shot(`${v.n}-confirm`);
  const dialog = await ev(`document.querySelector('[role="alertdialog"]')?.textContent || ""`);
  await ev(`[...document.querySelectorAll('[role="alertdialog"] button')].find(b => /Forget/.test(b.textContent))?.click()`);
  await sleep(800);
  const left = await ev(`[...document.querySelectorAll('li button')].filter(b => b.querySelector('.truncate')).map(b => b.querySelector('.truncate').textContent)`);
  checks[`${v.n}-select`] = { holdOpenedNote: opened, picked, dialog, left };

  // Rich Chat replies, incl. one still streaming
  await send("Page.navigate", { url: "about:blank" });
  await send("Page.navigate", { url: ORIGIN + "/#/arena-lab?richchat" + (v.touch ? "&tab=Chat" : "") });
  await sleep(6000);
  await ev(`document.querySelector('[aria-label="Close tip"]')?.click()`);
  await ev(`[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Got it')?.click()`);
  await sleep(2500);
  checks[`${v.n}-chat`] = JSON.parse(await ev(`JSON.stringify({
    callout: !!document.querySelector('.cc-rich-chat .cc-callout'),
    diagram: !!document.querySelector('.cc-rich-chat .cc-diagram-art svg'),
    math: document.querySelectorAll('.cc-rich-chat .katex').length,
    colouredTokens: document.querySelectorAll('.cc-rich-chat .cc-code code span[style*="--shiki"]').length,
    waitingDiagram: [...document.querySelectorAll('.cc-block-bar span')].some(s => s.textContent.includes('drawing when the reply finishes')),
    pageX: document.documentElement.scrollWidth > innerWidth,
  })`));
  await ev(`document.querySelector('.cc-rich-chat')?.scrollIntoView()`);
  await sleep(300);
  await shot(`${v.n}-chat`);
}
checks.errors = errors;
fs.writeFileSync(`${OUT}/checks.json`, JSON.stringify(checks, null, 2));
console.log(JSON.stringify(checks, null, 1));
chrome.kill();
process.exit(0);
