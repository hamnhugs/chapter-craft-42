// Drives the real shell (dev-only lab, signed out) by voice in headless
// Chromium: a scripted SpeechRecognition says the lines, everything else is
// the app. Checks hands-free survives every tab and writes screenshots.
//   OUT=some/dir node docs/hands-free-everywhere/drive.mjs      (~1 min)
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const OUT = process.env.OUT || "shots", PORT = Number(process.env.PORT || 8097), ORIGIN = `http://localhost:${PORT}`;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const up = async (u) => { for (let i = 0; i < 100; i++) { try { return await fetch(u); } catch { await sleep(200); } } throw new Error("no " + u); };
const FAKE = `
  localStorage.setItem("cc_reader_tap_hint", "seen");
  window.__recs = [];
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start(){ window.__recs.push(this); setTimeout(()=>this.onstart?.(),20); } stop(){ this.onend?.(); } abort(){ this.dead = true; } };
  window.__mic = () => { const r = window.__recs.at(-1); return !!r && !r.dead; };
  window.__say = (t) => { const r = Object.assign([{transcript:t,confidence:.9}],{isFinal:true}); window.__recs.at(-1).onresult({results:[r]}); };
  const synth = { speaking:false, pending:false, paused:false, getVoices:()=>[{name:"x",lang:"en-US"}], addEventListener(){}, removeEventListener(){}, cancel(){}, pause(){}, resume(){},
    speak(u){ this.speaking=true; setTimeout(()=>u.onstart?.({}),10); setTimeout(()=>{this.speaking=false;u.onend?.({})},400); } };
  Object.defineProperty(window,"speechSynthesis",{value:synth});
`;
const TAB = `document.querySelector('[data-mobile-nav] [aria-current=page]')?.getAttribute('aria-label')`;
const STRIP = `document.querySelector('[data-hands-free-strip]')`;
const PAGE = `[...document.querySelectorAll('.react-pdf__Page')].map(e=>e.dataset.pageNumber).join()`;
let failed = 0;

async function view([n, w, h, touch], i) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "hf-")), port = 9337 + i;
  const chrome = spawn("chromium", ["--headless=new", `--remote-debugging-port=${port}`, "--no-first-run", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  try {
    await up(`http://localhost:${port}/json`);
    const page = (await (await fetch(`http://localhost:${port}/json`)).json()).find((t) => t.type === "page");
    const ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
    let id = 0; const wait = new Map(), errors = new Set();
    ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); } if (d.method === "Runtime.exceptionThrown") errors.add(d.params.exceptionDetails.exception?.description?.slice(0, 160)); };
    const send = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const ev = async (e) => (await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true })).result.result?.value;
    const until = async (e, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(e)) return true; await sleep(80); } return false; };
    const check = async (name, e, ms) => { const ok = await until(e, ms); if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", n, name); };
    const say = (t) => ev(`window.__say(${JSON.stringify(t)})`);
    const shot = async (f) => fs.writeFileSync(`${OUT}/${n}-${f}.png`, Buffer.from((await send("Page.captureScreenshot", { format: "png" })).result.data, "base64"));
    await send("Runtime.enable"); await send("Page.enable");
    await send("Page.addScriptToEvaluateOnNewDocument", { source: FAKE });
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: touch });
    await send("Emulation.setTouchEmulationEnabled", { enabled: touch });
    for (const lab of ["library", "reader"]) {
      await send("Page.navigate", { url: "about:blank" });
      await send("Page.navigate", { url: `${ORIGIN}/#/arena-lab?${lab}` });
      const home = lab === "reader" ? "Read" : "Library";
      await until(`${TAB} === "${home}"`, 40000); await sleep(400);
      await ev(`document.querySelector('[data-mobile-nav] [aria-label=Chat]').click()`);
      await until(`!!document.querySelector('[aria-label="Start hands-free conversation"]')`);
      await ev(`document.querySelector('[aria-label="Start hands-free conversation"]').click()`);
      await until(`window.__mic()`);
      await say(lab === "reader" ? "go back to my book" : "show me my library");
      await check(`voice opens ${home}`, `${TAB} === "${home}" && !!${STRIP}`);
      await check(`still listening on ${home}`, `window.__mic() && /Listening/.test(${STRIP}?.textContent)`);
      if (lab === "reader") {
        await until(`!!${PAGE}`); await sleep(400);
        const before = await ev(PAGE);
        await say("next page");
        await check(`"next page" turns it (from ${before})`, `!!${PAGE} && ${PAGE} !== "${before}"`);
        await sleep(900); await until(`window.__mic()`);
      }
      await say("I was wondering about the");
      await sleep(1700);
      await check("half a sentence is still held after 1.7 s", `window.__mic() && ${STRIP}.textContent.includes("wondering")`, 100);
      await check("the strip is on top, inside the screen", `(() => { const r = ${STRIP}.getBoundingClientRect(); return r.top >= 0 && document.documentElement.scrollWidth <= innerWidth && ${STRIP}.contains(document.elementFromPoint(r.left + 60, r.top + r.height / 2)); })()`, 500);
      await shot(lab);
      await say("switch back to the chat tab");
      await check("back to Chat by voice, still on", `${TAB} === "Chat" && !!document.querySelector('[aria-label^="Stop hands-free"]') && window.__mic()`);
    }
    await ev(`document.querySelector('[data-app-header] [aria-label=Settings]').click()`);
    await until(`[...document.querySelectorAll('button')].some(b=>/Voice/.test(b.textContent))`);
    await ev(`[...document.querySelectorAll('button')].find(b=>/Voice/.test(b.textContent)).click()`);
    await check("the setting is there", `!!document.getElementById('patience') || /When I pause/.test(document.body.textContent)`);
    await ev(`[...document.querySelectorAll('*')].filter(e=>e.textContent.trim()==='When I pause').at(-1)?.scrollIntoView({block:'center'})`);
    await sleep(500); await shot("settings");
    if (errors.size) console.log(n, "page errors:", [...errors]);
  } catch (e) { failed++; console.log("FAIL", n, e.message); }
  finally { chrome.kill(); await sleep(300); fs.rmSync(profile, { recursive: true, force: true }); }
}

// Not strict: in a git worktree node_modules is a link to another folder.
const { createServer } = await import("vite");
const vite = await createServer({ server: { port: PORT, strictPort: true, fs: { strict: false }, hmr: false }, logLevel: "error" });
await vite.listen();
try {
  await up(ORIGIN);
  await Promise.all([["phone", 390, 844, true], ["laptop", 956, 506, false], ["half", 476, 506, false]].map(view));
} finally { await vite.close(); }
process.exit(failed ? 1 : 0);
