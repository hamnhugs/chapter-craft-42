// Drives the Library lab in headless Chromium, several sizes at once.
//   npx vite --port 8093 --strictPort      (in another shell)
//   OUT=<dir> node docs/shelf-gallery/drive.mjs <script.mjs> [view-filter] [theme]
// <script.mjs> exports default async (t, view) => {...}; `t` is the page.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const [script, filter = "", theme = ""] = process.argv.slice(2);
const OUT = process.env.OUT || "/tmp/shelf-gallery"; fs.mkdirSync(OUT, { recursive: true });
const URL_ = process.env.URL_ || "http://localhost:8093/#/arena-lab?library";
const VIEWS = [
  { n: "phone", w: 360, h: 740, touch: true, dpr: 2 },
  { n: "split", w: 360, h: 400, touch: true, dpr: 2 },
  { n: "land", w: 740, h: 360, touch: true, dpr: 2 },
  { n: "half", w: 476, h: 506, touch: false, dpr: 1 },
  { n: "desk", w: 956, h: 506, touch: false, dpr: 1 },
  { n: "wide", w: 1440, h: 900, touch: false, dpr: 1 },
].filter((v) => !filter || filter.split(",").includes(v.n));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const run = (await import(path.resolve(script))).default;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "sg-"));
const chrome = spawn("chromium", ["--headless=new", "--remote-debugging-port=0", "--no-first-run", "--hide-scrollbars", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
let port; for (let i = 0; i < 80 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { /* starting */ } }
const ver = await fetch(`http://localhost:${port}/json/version`).then((r) => r.json());
const ws = new WebSocket(ver.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let extra = null; let id = 0; const pending = new Map(), onEvent = new Map();
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { pending.get(d.id)?.(d); pending.delete(d.id); } else { onEvent.get(d.sessionId)?.(d); extra?.(d); } };
const raw = (method, params = {}, sessionId) => new Promise((res) => { const i = ++id; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
async function open(v) {
  // A context each: separate storage, so the sizes cannot disturb one another.
  const ctx = (await raw("Target.createBrowserContext")).result.browserContextId;
  const { targetId } = (await raw("Target.createTarget", { url: "about:blank", browserContextId: ctx, width: v.w, height: v.h })).result;
  const { sessionId } = (await raw("Target.attachToTarget", { targetId, flatten: true })).result;
  const errors = [];
  const send = (m, p) => raw(m, p, sessionId);
  onEvent.set(sessionId, (d) => { if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 300) ?? d.params.exceptionDetails.text); });
  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: v.w, height: v.h, deviceScaleFactor: v.dpr, mobile: v.touch });
  await send("Emulation.setTouchEmulationEnabled", { enabled: v.touch });
  if (v.reduce || process.env.REDUCE) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  const ev = async (e) => { const r = (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text); return r.result.value; };
  const t = {
    v, send, ev, raw, listen: (f) => { extra = f; }, sleep, errors, name: v.n,
    until: async (e, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await ev(`!!(${e})`).catch(() => false)) return true; await sleep(80); } console.log(`[${v.n}] never: ${e.slice(0, 120)}`); return false; },
    shot: async (k) => { const r = await send("Page.captureScreenshot", { format: "png" }); fs.writeFileSync(`${OUT}/${v.n}-${k}.png`, Buffer.from(r.result.data, "base64")); },
    at: async (e) => JSON.parse(await ev(`(() => { const e = ${e}; if (!e) return 'null'; const r = e.getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]); })()`)),
    tap: async (e) => {
      await t.ev(`(() => { const e = ${e}; if (!e) return; const r = e.getBoundingClientRect(); if (r.bottom > innerHeight - 70 || r.top < 60) e.scrollIntoView({ block: 'center', behavior: 'instant' }); })()`); await sleep(60);
      const p = await t.at(e); if (!p) { console.log(`[${v.n}] nothing to tap: ${e.slice(0, 120)}`); return false; }
      if (v.touch) { await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p[0], y: p[1] }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); }
      else for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 });
      return true;
    },
    key: async (key, code = key, vk = 0) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, ...(key === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); },
    // A finger (or the mouse) travelling; speed is distance over `ms`.
    drag: async (x, y, dx, dy = 0, ms = 160, hold = 0) => {
      const n = Math.max(4, Math.round(ms / 16)), at = (i) => ({ x: x + (dx * i) / n, y: y + (dy * i) / n });
      // Touches carry their own clock, so a busy computer cannot turn a flick into a slow drag.
      if (v.touch) { const t0 = Date.now() / 1000, touch = (type, i, pts) => send("Input.dispatchTouchEvent", { type, touchPoints: pts, timestamp: t0 + (i * ms) / n / 1000 }); await touch("touchStart", 0, [at(0)]); for (let i = 1; i <= n; i++) await touch("touchMove", i, [at(i)]); await touch("touchEnd", n + hold / (ms / n), []); }
      else { await send("Input.dispatchMouseEvent", { type: "mousePressed", ...at(0), button: "left", clickCount: 1 }); for (let i = 1; i <= n; i++) { await send("Input.dispatchMouseEvent", { type: "mouseMoved", ...at(i), button: "left", buttons: 1 }); await sleep(12); } await sleep(hold); await send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at(n), button: "left", clickCount: 1 }); }
    },
    btn: (label) => `[...document.querySelectorAll('button,[role=menuitem]')].find(b => ((b.getAttribute('aria-label') || '') + ' ' + b.textContent).includes(${JSON.stringify(label)}) && b.getClientRects().length)`,
  };
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.setItem('__seen','1'); ${theme ? `localStorage.setItem(${JSON.stringify(process.env.THEME_KEY || "app-theme")}, ${JSON.stringify(theme)});` : ""} } catch {}` });
  await send("Page.navigate", { url: URL_ });
  return t;
}
const started = Date.now();
const kill = setTimeout(() => { console.log("gave up after 60s"); chrome.kill("SIGKILL"); process.exit(1); }, 60000);
await Promise.all(VIEWS.map(async (v) => { const t = await open(v); try { await run(t, v); } catch (e) { console.log(`[${v.n}] ${e.message}`); } if (t.errors.length) console.log(`[${v.n}] page errors`, [...new Set(t.errors)].slice(0, 4)); }));
clearTimeout(kill); console.log(`${((Date.now() - started) / 1000).toFixed(1)}s`);
chrome.kill(); await sleep(200); fs.rmSync(profile, { recursive: true, force: true }); process.exit(0);
