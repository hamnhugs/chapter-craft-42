// The real signed-in app with a scripted model: a streamed answer, and the crew
// (Director, Letterer, Animator) answering at believable speeds beside it.
//   npx vite build && node docs/living-bubbles/live.mjs <shots dir>
//   LEAVE=1200 goes to the Library and back while the reply is being written
//   W=956 H=506 THEME=aurora SCENES=0,1 CALM=1 CREW=off|broken CPU=6 AT=800,2000,4000
import fs from "node:fs";
import path from "node:path";
import { serve, launch, openTab, MIN, sleep } from "../screen-fit/browser.mjs";

const E = process.env, out = process.argv[2] ?? "."; fs.mkdirSync(out, { recursive: true });
const W = +(E.W ?? 390), H = +(E.H ?? 844), at = (E.AT ?? "700,1700,3000,4500,7000,10000").split(",").map(Number);
const read = (f) => JSON.parse(fs.readFileSync(new URL(f, import.meta.url))), lab = [...read("./films.json"), ...read("./lab.json")], scenes = (E.SCENES ?? "0").split(",").map((i) => lab[+i]);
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
  await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: fake + (E.CREW === "off" ? 'try { localStorage.setItem("chat_expression","off"); } catch {}' : "") });
  await tab.size(W, H, W < 500);
  await tab.goto("#/");
  await tab.until(`!!document.querySelector("[aria-label=Chat]")`, 8000);
  await tab.ev(`[...document.querySelectorAll("[aria-label=Chat]")].find((e) => e.offsetParent)?.click()`);
  if (!await tab.until(`!!document.querySelector("textarea")`, 8000)) throw new Error("no composer: " + tab.errors.join(" / "));
  await sleep(1500);
  if (E.CPU) await tab.send("Emulation.setCPUThrottlingRate", { rate: +E.CPU });
  if (E.CSS) await tab.ev(`document.head.insertAdjacentHTML("beforeend", "<style>" + ${JSON.stringify(E.CSS ?? "")} + "</style>")`);
  await tab.ev(`(() => { window.__gaps = []; let last = performance.now(); const f = () => { const n = performance.now(); window.__gaps.push([n, n - last]); last = n; requestAnimationFrame(f); }; requestAnimationFrame(f); window.__shift = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__shift += e.value; }).observe({ type: "layout-shift", buffered: false }); })()`);
  if (E.PROFILE) { await tab.send("Profiler.enable"); await tab.send("Profiler.setSamplingInterval", { interval: 500 }); await tab.send("Profiler.start"); }
  const trace = [];
  if (E.TRACE_KINDS) { tab.on("Tracing.dataCollected", (p) => trace.push(...p.value)); await tab.send("Tracing.start", { transferMode: "ReportEvents", categories: "devtools.timeline,disabled-by-default-devtools.timeline" }); }
  const m0 = E.PROFILE && (await tab.send("Performance.enable"), (await tab.send("Performance.getMetrics")).result.metrics);
  for (let n = 0; n < scenes.length; n++) {
    await tab.ev(`document.querySelector("textarea").focus()`);
    await tab.send("Input.insertText", { text: scenes[n].asked });
    await sleep(200);
    const t0 = Date.now(), from = await tab.ev("performance.now()");
    await tab.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    if (E.LEAVE) { // off to the Library half way through, and back
      const go = (name) => tab.ev(`[...document.querySelectorAll("[aria-label=${name}]")].find((e) => e.offsetParent)?.click()`);
      await sleep(+E.LEAVE); await go("Library"); await sleep(1200); await go("Chat"); await sleep(250);
      const got = await tab.ev(`[...document.querySelectorAll("[data-chat-log] .message-bubble-ai")].pop()?.textContent.length ?? 0`);
      check(got > 60, `back from the Library the words are still there (${got} characters)`);
    }
    for (const t of at) { await sleep(Math.max(0, t0 + t - Date.now())); await tab.shot(path.join(out, `${n}-${String(t).padStart(5, "0")}.png`)); }
    const r = await tab.ev(`(() => { const b = [...document.querySelectorAll("[data-chat-log] .message-bubble-ai")].pop(); const log = document.querySelector("[data-chat-log]"); const g = window.__gaps.filter(([t]) => t > ${from}).map((x) => x[1]).sort((a, b) => a - b);
      return { text: (() => { const c = b?.cloneNode(true); c?.querySelectorAll("[aria-hidden]").forEach((e) => e.remove()); return c?.textContent ?? ""; })(), words: document.querySelectorAll(".xw").length, skin: document.querySelectorAll("[data-living]").length, film: document.querySelectorAll(".lb-screen").length, sticker: document.querySelectorAll(".lb-sticker").length, calls: window.__calls.map((c) => c.who + "@" + c.model), atEnd: log ? Math.round(log.scrollHeight - log.scrollTop - log.clientHeight) : null, wide: document.documentElement.scrollWidth - innerWidth, p50: g[g.length >> 1], p95: g[Math.floor(g.length * .95)], max: g.at(-1), shift: window.__shift }; })()`);
    const plain = (s) => s.replace(/[*_#`]/g, "").replace(/\s+/g, " ").trim();
    check(plain(r.text).includes(plain(scenes[n].reply.split("\n")[0])), `reply ${n} says what the model wrote`);
    if (E.CREW !== "off" && E.CREW !== "broken") check(r.words > 0 && (r.sticker > 0 || (scenes[n].direction.sticker ?? "none") === "none"), `reply ${n} is staged (${r.words} words, ${r.sticker} stickers, ${r.film} films)`);
    check(r.wide <= 0, `nothing wider than the screen (${r.wide})`);
    console.log(JSON.stringify({ ...r, text: undefined }));
  }
  if (E.TRACE_KINDS) {
    const done = new Promise((r) => tab.on("Tracing.tracingComplete", r)); await tab.send("Tracing.end"); await done;
    const sum = {}; for (const e of trace) if (e.ph === "X" && e.dur) { const k = `${e.name}`; (sum[k] ??= [0, 0])[0] += e.dur / 1000; sum[k][1]++; }
    for (const [k, [ms, n]] of Object.entries(sum).sort((a, b) => b[1][0] - a[1][0]).slice(0, 26)) console.log(String(Math.round(ms)).padStart(8), "ms", String(n).padStart(6), k);
  }
  if (E.PROFILE) {
    const m1 = (await tab.send("Performance.getMetrics")).result.metrics, get = (m, k) => m.find((x) => x.name === k)?.value ?? 0;
    console.log("seconds:", ["TaskDuration", "ScriptDuration", "LayoutDuration", "RecalcStyleDuration"].map((k) => `${k} ${(get(m1, k) - get(m0, k)).toFixed(2)}`).join("  "));
    const { profile } = (await tab.send("Profiler.stop")).result, self = new Map(), byId = new Map(profile.nodes.map((x) => [x.id, x]));
    profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame, k = `${f.functionName || "?"} ${f.url.split("/").pop()}:${f.lineNumber}:${f.columnNumber}`; self.set(k, (self.get(k) ?? 0) + profile.timeDeltas[i] / 1000); });
    for (const [k, v] of [...self].sort((a, b) => b[1] - a[1]).slice(0, 18)) console.log(String(Math.round(v)).padStart(7), "ms", k);
  }
  const before = await tab.ev("window.__calls.length"), t1 = await tab.ev("performance.now()"); await sleep(4000);
  const idle = await tab.ev(`(() => { const g = window.__gaps.filter(([t]) => t > ${t1}).map((x) => x[1]).sort((a, b) => a - b); return { p50: g[g.length >> 1], p95: g[Math.floor(g.length * .95)] }; })()`);
  console.log("at rest", JSON.stringify(idle));
  check(await tab.ev("window.__calls.length") === before, "no more calls once it is done");
  check(tab.errors.length === 0, `no page errors ${tab.errors.join(" / ")}`);
  await tab.close();
} finally { await chrome.close(); site.close(); }
process.exit(bad ? 1 : 0);
