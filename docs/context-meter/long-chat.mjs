// Does a long chat cut people off in hands-free? The real signed-in app (the
// stand-in backend from docs/screen-fit), a chat of N messages, a phone-speed
// CPU, and a voice that talks from a Worker: like the browser's recogniser, it
// keeps going while the page is busy.
//   npx vite build && node docs/context-meter/long-chat.mjs [N,N] [slowdown]
import path from "node:path";
import { serve, launch, openTab, MIN, sleep } from "../screen-fit/browser.mjs";
const sizes = (process.argv[2] || "10,200").split(",").map(Number), slow = Number(process.argv[3] || 6);
const LINE = "tell me about the way the river moves past the old town in chapter nine and then explain why the miller decides to leave his house before the winter comes and what his brother says to him at the gate".split(" ");
const REPLY = (i) => `## Chapter ${i}\n\nThe miller **leaves** because the water is rising, see p. ${i}.\n\n- First, the flood\n- Second, the debt\n\n| Who | Why |\n|---|---|\n| Miller | debt |\n| Brother | pride |\n\n` + "He walks to the gate and says nothing for a long while. ".repeat(8);
const FAKE = `
  window.__recs = []; window.__long = []; window.__sent = [];
  new PerformanceObserver((l) => l.getEntries().forEach((e) => window.__long.push(e.duration))).observe({ entryTypes: ["longtask"] });
  window.SpeechRecognition = window.webkitSpeechRecognition = class { start(){ window.__recs.push(this); setTimeout(()=>this.onstart?.(),20); } stop(){ this.onend?.(); } abort(){ this.dead = true; window.__cut ??= window.__heard; } };
  window.__talk = (words, gap) => { window.__cut = undefined; window.__heard = 0; window.__long = [];
    const w = new Worker(URL.createObjectURL(new Blob(["onmessage=e=>{let i=0;const t=setInterval(()=>{postMessage(++i);if(i>=e.data.n)clearInterval(t)},e.data.gap)}"])));
    w.onmessage = (e) => { window.__heard = e.data; const r = window.__recs.at(-1); if (!r || r.dead) return; r.onresult?.({ results: [Object.assign([{ transcript: words.slice(0, e.data).join(" "), confidence: .9 }], { isFinal: false })] }); };
    w.postMessage({ n: words.length, gap }); };`;
const site = await serve(path.resolve(process.env.DIST || "dist")), chrome = await launch();
try {
  for (const n of sizes) {
    MIN.chat_messages = Array.from({ length: n }, (_, i) => ({ id: `m${String(i).padStart(6, "0")}`, user_id: "00000000-0000-4000-8000-000000000001", role: i % 2 ? "assistant" : "user", content: i % 2 ? REPLY(i) : `Question ${i} about the miller?`, created_at: new Date(Date.now() - (n - i) * 6e4).toISOString() })).reverse();
    const tab = await openTab(chrome.port, site.origin, { signedIn: true, seen: ["setup_wizard_done", "cc_reel_moved", "cc_reader_tap_hint"] });
    await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: FAKE });
    await tab.size(390, 844, true);
    await tab.goto("#/");
    await tab.until(`!!document.querySelector("[data-mobile-nav] [aria-label=Chat]")`, 6000); await tab.ev(`document.querySelector("[data-mobile-nav] [aria-label=Chat]")?.click()`);
    const mic = `document.querySelector('[aria-label="Start hands-free conversation"]')`;
    if (!await tab.until(`!!${mic}`, 6000)) { throw new Error("no mic button: " + tab.errors.join(" / ") + await tab.ev("document.body.innerText.slice(0,300)")); }
    await sleep(2500);
    const bubbles = await tab.ev(`document.querySelector('[role=log]').children.length`);
    await tab.ev(`${mic}.click()`);
    await tab.until(`window.__recs.length > 0`); await sleep(1500);
    await tab.send("Emulation.setCPUThrottlingRate", { rate: slow });
    await tab.ev(`window.__talk(${JSON.stringify(LINE)}, 330)`);
    await sleep(LINE.length * 330 + 1000);
    const r = await tab.ev(`({ cut: window.__cut, heard: window.__heard, long: window.__long })`) ?? {};
    const l = (r.long ?? []).sort((a, b) => a - b);
    console.log(`${n} messages (${bubbles} on screen), CPU 1/${slow}: ${r.cut === undefined ? "whole sentence kept" : `CUT OFF after word ${r.cut} of ${LINE.length}`}; page stalled ${(l.reduce((a, b) => a + b, 0) / 1000).toFixed(1)} s of ${(LINE.length * .33).toFixed(1)} s, median stall ${Math.round(l[l.length >> 1] ?? 0)} ms, worst ${Math.round(l.at(-1) ?? 0)} ms`);
    await tab.close();
  }
} finally { await chrome.close(); site.close(); }
