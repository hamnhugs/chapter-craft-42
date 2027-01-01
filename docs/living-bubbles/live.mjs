// The real signed-in app with a scripted model: a streamed answer, and the crew
// (Director, Letterer, Animator) answering at believable speeds beside it.
//   npx vite build && node docs/living-bubbles/live.mjs <shots dir>
//   W=956 H=506 THEME=aurora SCENES=0,1 CALM=1 CREW=off|broken CPU=6 AT=800,2000,4000
import fs from "node:fs";
import path from "node:path";
import { serve, launch, openTab, MIN, sleep } from "../screen-fit/browser.mjs";

const E = process.env, out = process.argv[2] ?? "."; fs.mkdirSync(out, { recursive: true });
const W = +(E.W ?? 390), H = +(E.H ?? 844), at = (E.AT ?? "700,1700,3000,4500,7000,10000").split(",").map(Number);
const lab = JSON.parse(fs.readFileSync(new URL("./lab.json", import.meta.url))), scenes = (E.SCENES ?? "0").split(",").map((i) => lab[+i]);
const fake = `
  window.__calls = []; const scenes = ${JSON.stringify(scenes)}, mode = ${JSON.stringify(E.CREW ?? "on")}, real = window.fetch; let turn = -1;
  const enc = new TextEncoder(), wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const say = (text, first, gap, size) => new Response(new ReadableStream({ async start(c) {
    await wait(first);
    for (let i = 0; i < text.length; i += size) { c.enqueue(enc.encode("data: " + JSON.stringify({ choices: [{ index: 0, delta: { content: text.slice(i, i + size) } }] }) + "\\n\\n")); await wait(gap); }
    c.enqueue(enc.encode("data: " + JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] }) + "\\n\\ndata: [DONE]\\n\\n")); c.close();
  } }), { headers: { "content-type": "text/event-stream" } });
  window.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    if (!url.includes("chat/completions")) return real(input, init);
    const body = JSON.parse(init.body); if (!body.stream) return new Response("{}", { status: 500 });
    const sys = JSON.stringify(body.messages[0].content), who = /You are the (Director|Letterer|Animator)/.exec(sys)?.[1] ?? "Chat";
    window.__calls.push({ who, t: Math.round(performance.now()), model: body.model, auth: !!init.headers });
    if (who === "Chat") { turn++; return say(scenes[Math.min(turn, scenes.length - 1)].reply, 500, 45, 14); }
    if (mode === "broken") return new Response(JSON.stringify({ error: { message: "no credits", code: 402 } }), { status: 402 });
    const s = scenes[Math.min(turn, scenes.length - 1)];
    if (who === "Letterer") return say(s.lettering.map((l) => JSON.stringify(l)).join("\\n") + "\\n", 700, 30, 40);
    if (who === "Director") return say(JSON.stringify(s.direction), 1000, 15, 60);
    return s.flick ? say(JSON.stringify(s.flick), 1400, 25, 120) : new Response("{}", { status: 500 });
  };`;
Object.assign(MIN.user_settings[0], { openrouter_api_key: "sk-or-v1-test", selected_model: "google/gemini-3.5-flash" });
const site = await serve(path.resolve(E.DIST || "dist")), chrome = await launch();
let bad = 0; const check = (ok, what) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", what); };
try {
  const tab = await openTab(chrome.port, site.origin, { signedIn: true, theme: E.THEME ?? "bookworm-studio", seen: ["setup_wizard_done", "cc_reel_moved", "cc_reader_tap_hint"] });
  if (!E.CALM) await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: fake + (E.CREW === "off" ? 'localStorage.setItem("chat_expression","off");' : "") });
  await tab.size(W, H, W < 500);
  await tab.goto("#/");
  await tab.until(`!!document.querySelector("[aria-label=Chat]")`, 8000);
  await tab.ev(`[...document.querySelectorAll("[aria-label=Chat]")].find((e) => e.offsetParent)?.click()`);
  if (!await tab.until(`!!document.querySelector("textarea")`, 8000)) throw new Error("no composer: " + tab.errors.join(" / "));
  await sleep(1500);
  if (E.CPU) await tab.send("Emulation.setCPUThrottlingRate", { rate: +E.CPU });
  await tab.ev(`(() => { window.__gaps = []; let last = performance.now(); const f = () => { const n = performance.now(); window.__gaps.push([n, n - last]); last = n; requestAnimationFrame(f); }; requestAnimationFrame(f); window.__shift = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__shift += e.value; }).observe({ type: "layout-shift", buffered: false }); })()`);
  for (let n = 0; n < scenes.length; n++) {
    await tab.ev(`document.querySelector("textarea").focus()`);
    await tab.send("Input.insertText", { text: scenes[n].asked });
    await sleep(200);
    const t0 = Date.now(), from = await tab.ev("performance.now()");
    await tab.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    for (const t of at) { await sleep(Math.max(0, t0 + t - Date.now())); await tab.shot(path.join(out, `${n}-${String(t).padStart(5, "0")}.png`)); }
    const r = await tab.ev(`(() => { const b = [...document.querySelectorAll(".lb-reply")].pop(); const log = document.querySelector("[data-chat-log]"); const g = window.__gaps.filter(([t]) => t > ${from}).map((x) => x[1]).sort((a, b) => a - b);
      return { text: b?.innerText ?? "", words: document.querySelectorAll(".xw").length, skin: document.querySelectorAll("[data-living]").length, film: document.querySelectorAll(".lb-screen").length, sticker: document.querySelectorAll(".lb-sticker").length, calls: window.__calls.map((c) => c.who + "@" + c.model), atEnd: log ? Math.round(log.scrollHeight - log.scrollTop - log.clientHeight) : null, wide: document.documentElement.scrollWidth - innerWidth, p50: g[g.length >> 1], p95: g[Math.floor(g.length * .95)], max: g.at(-1), shift: window.__shift }; })()`);
    const plain = (s) => s.replace(/[*_#`]/g, "").replace(/\s+/g, " ").trim();
    check(plain(r.text).includes(plain(scenes[n].reply.split("\n")[0])), `reply ${n} says what the model wrote`);
    if (E.CREW !== "off" && E.CREW !== "broken") check(r.words > 0 && r.sticker > 0, `reply ${n} is staged (${r.words} words, ${r.sticker} stickers, ${r.film} films)`);
    check(r.wide <= 0, `nothing wider than the screen (${r.wide})`);
    console.log(JSON.stringify({ ...r, text: undefined }));
  }
  const before = await tab.ev("window.__calls.length"); await sleep(4000);
  check(await tab.ev("window.__calls.length") === before, "no more calls once it is done");
  check(tab.errors.length === 0, `no page errors ${tab.errors.join(" / ")}`);
  await tab.close();
} finally { await chrome.close(); site.close(); }
process.exit(bad ? 1 : 0);
