// The whole loop in the dev-only lab (#/arena-lab?wormholes): ask to read the
// library, really read seven books on this device, find a link, open the card,
// go through, come back. Writes screenshots and checks.json.
//   npx vite --port 5199 --strictPort   then   PORT=5199 node docs/wormholes/shoot.mjs
// Also: VIEW=phone, THEME=scriptorium, KEEP=1, GPU=1, OUT=dir.
import { spawn } from "node:child_process";
import fs from "node:fs";
const OUT = process.env.OUT || `${process.env.TMPDIR || "/tmp"}/wormhole-shots`;
const PORT = Number(process.env.PORT || 5199), CDP = Number(process.env.CDP_PORT || 9351);
// KEEP=1: the same browser profile again, so the model isn't downloaded twice.
if (!process.env.KEEP) fs.rmSync(`${OUT}/chrome-${CDP}`, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = spawn("chromium", ["--headless=new", `--remote-debugging-port=${CDP}`, "--no-first-run", "--hide-scrollbars", ...(process.env.GPU ? ["--enable-unsafe-webgpu", "--enable-features=Vulkan", "--use-angle=vulkan"] : []), `--user-data-dir=${OUT}/chrome-${CDP}`, "about:blank"], { stdio: "ignore" });
let targets;
for (let i = 0; i < 60 && !targets; i++) { await sleep(500); try { targets = await (await fetch(`http://127.0.0.1:${CDP}/json`)).json(); } catch { /* starting */ } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pending = new Map(), errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id) { pending.get(d.id)?.(d); pending.delete(d.id); }
  if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 300) ?? d.params.exceptionDetails.text);
  if (d.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(d.params.type)) { const t = d.params.args.map((a) => a.value ?? a.description).join(" "); if (/orm|onnx|worker/i.test(t)) errors.push(t.slice(0, 300)); }
};
const send = (method, params = {}) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
await send("Runtime.enable"); await send("Page.enable");
const ev = async (e) => (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result?.result?.value;
const waitFor = async (e, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(e)) return Date.now() - t; await sleep(100); } return 0; };
const shot = async (n) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${OUT}/${n}.png`, Buffer.from(r.result.data, "base64")); };
const click = (label) => ev(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.innerText.trim().toLowerCase().startsWith(${JSON.stringify(label.toLowerCase())}));b?.click();return !!b})()`);
const checks = []; const check = (view, step, ok, extra) => { checks.push({ view, step, ok: !!ok, extra }); console.log(view, ok ? "ok  " : "FAIL", step, extra ?? ""); };
const VIEWS = [{ n: "phone", w: 360, h: 780, t: true }, { n: "tile", w: 476, h: 506 }, { n: "desk", w: 956, h: 506 }].filter((v) => !process.env.VIEW || v.n === process.env.VIEW);
for (const v of VIEWS) {
  await send("Emulation.setDeviceMetricsOverride", { width: v.w, height: v.h, deviceScaleFactor: 2, mobile: !!v.t });
  await send("Emulation.setTouchEmulationEnabled", { enabled: !!v.t });
  await send("Page.navigate", { url: "about:blank" }); await sleep(200);
  await send("Page.navigate", { url: `http://localhost:${PORT}/#/arena-lab?wormholes` });
  // A reader who has never met the worm (the downloaded model stays cached).
  await sleep(1500);
  await ev(`Object.keys(localStorage).filter(k=>/^cc_(wormhole|reader_page)/.test(k)).forEach(k=>localStorage.removeItem(k))`);
  await ev(`localStorage.setItem(${JSON.stringify("cc-theme")}, ${JSON.stringify(process.env.THEME || "bookworm-studio")})`);
  await send("Page.reload");
  await sleep(800);
  check(v.n, "reader opens", await waitFor(`!!document.querySelector('.textLayer, .react-pdf__Page__textContent')`, 40000));
  if (await click("Got it")) await sleep(400);
  const hole = `document.querySelector('.wormhole')`;
  check(v.n, "worm is there", await waitFor(`!!${hole}`));
  await sleep(500); await shot(`${v.n}-1-worm`);
  await ev(`${hole}.click()`); await sleep(500); await shot(`${v.n}-2-ask`);
  if (await click("Read my library")) {
    const t0 = Date.now(); await sleep(1500); await shot(`${v.n}-3-reading`);
    const ok = await waitFor(`/checked this page|Checking|Nothing for/.test(document.querySelector('.wormhole-card')?.innerText||'')`, 240000);
    check(v.n, "library read", ok, `${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
  await ev(`document.querySelector('.wormhole-card [aria-label="Close"]')?.click()`);
  // The page with Epictetus's line.
  for (let i = 0; i < 6 && !(await ev(`/not by things/.test(document.querySelector('.textLayer, .react-pdf__Page__textContent')?.textContent.replace(/\\s+/g,' ')||'')`)); i++) { await ev(`document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`); await sleep(900); }
  const took = await waitFor(`!!document.querySelector('.wormhole-says')`, 40000);
  check(v.n, "comes up on its own", took, `${took}ms`);
  await sleep(700); await shot(`${v.n}-4-nudge`);
  await ev(`document.querySelector('.wormhole-says')?.click()`); await sleep(700); await shot(`${v.n}-5-card`);
  const card = await ev(`(()=>{const c=document.querySelector('.wormhole-card');if(!c)return null;const r=c.getBoundingClientRect();return {in:r.left>=0&&r.top>=0&&r.right<=innerWidth&&r.bottom<=innerHeight,scrolls:c.scrollHeight>c.clientHeight+1,text:c.innerText}})()`);
  check(v.n, "card fits the screen", card?.in, card && { scrolls: card.scrolls });
  check(v.n, "this page's words are lit", await ev(`document.querySelectorAll('.locate-hl').length>0`));
  await click("Go to that page"); await sleep(420); await shot(`${v.n}-6-tunnel`);
  await waitFor(`!document.querySelector('[data-wormhole-travel]')`);
  check(v.n, "arrives with the words lit", await waitFor(`document.querySelectorAll('.locate-hl').length>0 && /influenced by things/.test(document.querySelector('.textLayer, .react-pdf__Page__textContent').textContent.replace(/\\s+/g,' '))`));
  await sleep(900); await shot(`${v.n}-7-there`);
  check(v.n, "back button", await click("undo")); await sleep(1800);
  check(v.n, "home again", await waitFor(`/disturbed not by things/.test(document.querySelector('.textLayer, .react-pdf__Page__textContent')?.textContent.replace(/\\s+/g,' ')||'')`));
  await shot(`${v.n}-8-home`);
}
fs.writeFileSync(`${OUT}/checks.json`, JSON.stringify({ checks, errors }, null, 1));
console.log("errors", errors);
ws.close(); chrome.kill();
