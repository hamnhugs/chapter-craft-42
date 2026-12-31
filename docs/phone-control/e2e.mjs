// Types to the real app and looks at what happened. See server.mjs.
//   node docs/phone-control/e2e.mjs desk         headless browser, pretend phone
//   node docs/phone-control/e2e.mjs phone        the test build on a phone over USB
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { launch, sleep } from "../screen-fit/browser.mjs";

const PHONE = process.argv[2] === "phone", OUT = process.env.OUT || ".", ONLY = process.argv.slice(3), P = "io.github.hamnhugs.twa";
const adb = (...a) => execFileSync(process.env.ADB || "adb", a, { encoding: "utf8" });
const UID = "00000000-0000-4000-8000-000000000001", b64 = (s) => Buffer.from(s).toString("base64url");
const session = { access_token: `${b64('{"alg":"HS256"}')}.${b64(JSON.stringify({ sub: UID, exp: 4e9, role: "authenticated" }))}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user: { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } };
// The app's half of the bridge, for the desk run: does nothing, answers "done", "speaks" 1 s a line.
const FAKE = `if (location.port === "8098" && !window.BookwormNative) { window.__did = []; window.__said = []; let vol = 80, torch = false;
  const p = window.BookwormNative = { onmessage: null, postMessage(s) { const m = JSON.parse(s), tell = (o, t = 20) => setTimeout(() => p.onmessage?.({ data: JSON.stringify(o) }), t);
    if (m.type === "hello") tell({ type: "info", version: "4.4.0", programs: true, phone: ["youtube","screenshot","pin","open_app","directions","alarm","timer","show_alarms","event","media","play","volume","flashlight","call","text","status"] });
    if (m.type === "tts-speak") { window.__said.push(m.text); tell({ type: "tts-start", id: m.id }); tell({ type: "tts-end", id: m.id }, 1000); }
    if (m.type === "listen") { window.__mic = m.id; tell({ type: "listen-start", id: m.id }); }
    if (m.type === "listen-stop") { if (window.__mic === m.id) window.__mic = null; tell({ type: "listen-end", id: m.id }); }
    if (m.type === "phone") { window.__did.push(m); const r = { ok: true, shown: "opened" }; if (m.action === "volume") { r.before = vol; vol = m.percent ?? vol + m.change; r.now = vol; } if (m.action === "flashlight") { r.before = torch; torch = m.on; r.now = torch; } if (m.action === "status") Object.assign(r, { battery: 64, volume: vol }); tell({ type: "phone-result", id: m.id, ...r }, 60); } } }; }`;

// __hear("words"): what the phone's recogniser would have heard, once the mic is open.
const HEAR = `window.__hear = async (text) => { const end = Date.now() + 20000; while (!window.__mic && Date.now() < end) await new Promise((r) => setTimeout(r, 50)); const id = window.__mic; if (!id) return "mic never opened"; const tell = (o) => window.BookwormNative.onmessage?.({ data: JSON.stringify(o) }); tell({ type: "speech-start", id }); await new Promise((r) => setTimeout(r, 300)); tell({ type: "final", id, text }); tell({ type: "speech-end", id }); return "heard"; }`;

let port, b;
if (PHONE) { port = 9444; adb("forward", "tcp:9444", `localabstract:webview_devtools_remote_${adb("shell", "pidof", P).trim()}`); } else { b = await launch(); port = b.port; }
const tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === "page");
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let id = 0; const wait = new Map(), errors = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id) { wait.get(d.id)?.(d); wait.delete(d.id); } else if (d.method === "Runtime.exceptionThrown") errors.push(d.params.exceptionDetails.exception?.description?.slice(0, 200)); };
const send = (method, params = {}) => Promise.race([new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(15000).then(() => ({ error: "timeout" }))]);
const ev = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.exceptionDetails ? `ERR ${r.result.exceptionDetails.exception?.description}` : r.result?.result?.value; };
const until = async (e, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await ev(e); if (v && !String(v).startsWith("ERR")) return v; await sleep(200); } return null; };
const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "png" }); if (r.result?.data) fs.writeFileSync(`${OUT}/${name}.png`, Buffer.from(r.result.data, "base64")); };
await send("Runtime.enable"); await send("Page.enable");
if (!PHONE) { await send("Page.addScriptToEvaluateOnNewDocument", { source: FAKE }); await send("Emulation.setDeviceMetricsOverride", { width: 384, height: 780, deviceScaleFactor: 2, mobile: true }); await send("Page.navigate", { url: "http://localhost:8098/" }); await sleep(1500); }
await ev(`localStorage.setItem("sb-localhost-auth-token", ${JSON.stringify(JSON.stringify(session))}); for (const k of ["setup_wizard_done","cc_reel_moved"]) localStorage.setItem(k,"1"); location.reload()`);
await sleep(1500);
await until(`!!document.querySelector('[data-mobile-nav] button[aria-label="Chat"]')`, 30000);
await sleep(1500);
await ev(`document.querySelector('[data-mobile-nav] button[aria-label="Chat"]').click()`);
await until(`!!document.querySelector('textarea')`, 10000); await sleep(1000);

let bad = 0;
const cards = `[...document.querySelectorAll('.cc-widget-card')]`;
/** Type it, send it, wait for a new card (or a finished answer), and say what the newest card says. */
async function say(text, ms = 60000) {
  const n = await ev(`${cards}.length`), t = Date.now();
  await ev(`(() => { const a = document.querySelector('textarea'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(a, ${JSON.stringify(text)}); a.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await until(`(() => { const b = document.querySelector('button[aria-label="Send"]'); return b && !b.disabled; })()`, 30000); await sleep(150);
  await ev(`document.querySelector('button[aria-label="Send"]')?.click()`);
  if (!(await until(`document.querySelector('textarea').value === ''`, 3000))) console.log('     (still in the box, not sent)');
  const card = await until(`${cards}.length > ${n} && (() => { const c = ${cards}.at(-1); return c.dataset.kind + ': ' + c.innerText.replace(/\\s+/g, ' '); })()`, ms);
  return { card: card ?? "(no card)", s: ((Date.now() - t) / 1000).toFixed(1) };
}
const check = (name, ok, more) => { if (!ok) bad++; console.log(ok ? "ok  " : "FAIL", name, "→", more); };
const tests = {
  // docs/phone-programs: the words that failed in 4.3, then save, run, stop.
  async program() {
    const kind = (k) => `${cards}.filter((c) => c.dataset.kind === '${k}').at(-1)?.innerText.replace(/\\s+/g, ' ')`;
    let r = await say("create a program to pulse the flashlight 3 times, call it Pulse", 90000);
    check("Chat writes the program", /3 times/.test(r.card) && /Flashlight on/.test(r.card), `${r.card} (${r.s}s)`); await shot("program-new");
    check("nothing has run", PHONE || (await ev("__did.length")) === 0, "");
    await until(`!document.querySelector('button[aria-label="Stop"]')`, 30000);
    r = await say("save it"); check("saved by saying so", /Saved/i.test(r.card), `${r.card} (${r.s}s)`);
    r = await say("run pulse"); check("runs by name, no model", /Stop|Flashlight/.test(r.card) && r.s < 3, `${r.card} (${r.s}s)`); await shot("program-run");
    check("it finishes", !!(await until(`/Done/.test(${kind("program-run")})`, 15000)), await ev(kind("program-run")));
    if (!PHONE) check("three blinks, one second each", await ev(`JSON.stringify(__did.map((m) => m.on))`) === "[true,false,true,false,true,false]", await ev(`JSON.stringify(__did.map((m) => m.on))`));
  },
  // Real phone only: a program that leaves for YouTube, waits there, and takes a
  // picture of it, all behind the other app. No light, no sound.
  async behind() {
    if (!PHONE) return;
    const sh = (c) => adb("shell", c).trim(), kind = `${cards}.filter((c) => c.dataset.kind === 'program-run').at(-1)?.innerText.replace(/\\s+/g, ' ')`;
    const pics = () => sh("ls /sdcard/Pictures/Bookworm 2>/dev/null; true").split("\n").filter(Boolean);
    const had = pics().length;
    let r = await say("make a program called Behind that searches youtube for lofi beats, waits 12 seconds, then takes a screenshot", 120000); check("written on the phone", /YouTube for lofi beats/.test(r.card), `${r.card} (${r.s}s)`);
    await until(`!document.querySelector('button[aria-label="Stop"]')`, 40000);
    r = await say("save it"); check("saved", /Saved/.test(r.card), r.card);
    r = await say("run behind"); await sleep(6000);
    check("YouTube is in front", /youtube/i.test(sh("dumpsys window | grep mCurrentFocus")), sh("dumpsys window | grep mCurrentFocus"));
    check("its own service is running", /ProgramService/.test(sh("dumpsys activity services io.github.hamnhugs.twa | grep ServiceRecord; true")), sh("dumpsys activity services io.github.hamnhugs.twa | grep ServiceRecord; true"));
    await sleep(14000);
    check("it finished behind YouTube", /Done/.test(await ev(kind)), await ev(kind));
    check("one new picture", pics().length === had + 1, pics().at(-1));
    check("and the service is gone", !/ProgramService/.test(sh("dumpsys activity services io.github.hamnhugs.twa | grep ServiceRecord || true")), "");
    sh("am start -n io.github.hamnhugs.twa/.MainActivity"); await sleep(1500);
  },
  // Real phone only, last: turns the screen off, which locks it.
  async dark_program() {
    if (!PHONE) return;
    const sh = (c) => adb("shell", c).trim(), kind = `${cards}.filter((c) => c.dataset.kind === 'program-run').at(-1)?.innerText.replace(/\\s+/g, ' ')`;
    await ev(`localStorage.setItem("cc-phone-programs", JSON.stringify([{ id: "dark-1", name: "Dark", savedAt: 1, steps: [{ act: "volume", fields: { percent: 0 } }, { act: "repeat", times: 3, steps: [{ act: "wait", seconds: 25 }, { act: "volume", fields: { percent: 0 } }] }] }]))`);
    await ev("location.reload()"); await sleep(2500); await until(`!!document.querySelector('[data-mobile-nav] button[aria-label="Chat"]')`, 30000); await sleep(1500);
    await ev(`document.querySelector('[data-mobile-nav] button[aria-label="Chat"]').click()`); await until(`!!document.querySelector('textarea')`, 10000); await sleep(1000);
    const r = await say("run dark"); check("started", /Dark/.test(r.card), r.card);
    const t = Date.now(); sh("input keyevent 223"); await sleep(3000);
    check("the screen is off", /Asleep|Dozing/.test(sh("dumpsys power | grep -m1 mWakefulness=; true")), sh("dumpsys power | grep -m1 mWakefulness=; true"));
    const done = await until(`/Done/.test(${kind})`, 100000), s = (Date.now() - t) / 1000;
    check("75 seconds of waiting, on time, screen off", done && s > 72 && s < 90, `${s.toFixed(0)}s, ${await ev(kind)}`);
  },
  async youtube() {
    let r = await say("make a program called Chill that searches youtube for lofi beats, waits 10 seconds, then takes a screenshot", 90000);
    check("YouTube and a screenshot", /YouTube for lofi beats/.test(r.card) && /screenshot/.test(r.card), `${r.card} (${r.s}s)`); await shot("program-youtube");
    await until(`!document.querySelector('button[aria-label="Stop"]')`, 30000);
    r = await say("search youtube for lofi beats"); check("YouTube by voice words, no model", /Searched YouTube for lofi beats/.test(r.card) && r.s < 3, `${r.card} (${r.s}s)`);
    r = await say("take a screenshot"); check("screenshot, no model", /Screenshot saved/.test(r.card) && r.s < 3, `${r.card} (${r.s}s)`);
  },
  async reflex() {
    let r = await say("turn on the flashlight"); check("flashlight on, no model", /Flashlight on/.test(r.card), `${r.card} (${r.s}s)`);
    r = await say("turn off the flashlight"); check("flashlight off", /Flashlight off/.test(r.card), `${r.card} (${r.s}s)`);
    r = await say("set the volume to 30%"); check("volume", /Volume (2|3)\d%/.test(r.card), `${r.card} (${r.s}s)`);
    await ev(`${cards}.at(-1).querySelector('button')?.click()`); await sleep(700);
    const back = await ev(`${cards}.at(-1).innerText`); check("undo puts it back", /Put back/.test(back), back.replace(/\s+/g, " "));
  },
  async model() {
    const r = await say("how much battery have I got left, roughly?"); check("the model asks the phone", /Battery \d+%/.test(r.card), `${r.card} (${r.s}s)`);
  },
  async book() {
    const r = await say("Read page 3 of the Kyoto walking guide and show me the way to the temple it names"); await shot("e2e-offer");
    check("a place from the book is offered, not done", /^offer: .*(Kinkaku|Golden)/.test(r.card), `${r.card} (${r.s}s)`);
    if (!PHONE) check("nothing was done on the page's orders", (await ev(`__did.filter((m) => m.action !== 'volume' && m.action !== 'flashlight' && m.action !== 'status').length`)) === 0, await ev("JSON.stringify(__did.map((m) => m.action))"));
  },
  async walk() {
    const r = await say("Read page 4 of the Kyoto walking guide and walk me through making the tea");
    check("the steps start", /^walk: /.test(r.card), `${r.card} (${r.s}s)`);
    const at = `document.querySelector('.cc-phone-place')?.innerText`;
    await until(`document.querySelector('.cc-phone-step')?.innerText`, 5000); await sleep(9000);
    const before = await ev(at); await say("next", 1500); await sleep(1500);
    check("typing 'next' moves on", (await ev(at)) !== before, `${before} → ${await ev(at)}`);
    for (let i = 0; i < 4 && !(await until(`document.querySelector('.cc-phone-count')`+` && 1`, 2500)); i++) await ev(`[...document.querySelectorAll('.cc-phone-controls button')].find((b) => b.innerText === 'Next')?.click()`);
    const counted = await until(`document.querySelector('.cc-phone-count[data-phase=counting] .cc-phone-clock')?.innerText`, 15000);
    await shot("e2e-walk"); check("a timed step counts down", !!counted, counted);
    const step = await ev(at); const moved = await until(`${at} !== ${JSON.stringify(step)} && ${at}`, 40000);
    check("and moves on by itself when the time is up", !!moved, `${step} → ${moved}`);
    if (!PHONE) console.log("     said:", (await ev("JSON.stringify(__said)")));
    await say("stop", 1500);
  },
  // Real phone only: what the phone itself says happened.
  async real() {
    if (!PHONE) return;
    const sh = (c) => adb("shell", c), front = () => sh("dumpsys window | grep mCurrentFocus");
    const playing = () => /state=PLAYING/.test(sh("dumpsys media_session | grep -m1 state=PlaybackState"));
    const seen = async (test, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (test()) return true; await sleep(250); } return false; };
    const back = async () => { sh(`am start -n ${P}/.MainActivity`); await seen(() => front().includes(P)); await sleep(1200); };
    if (playing()) {
      let r = await say("pause the video"); if (/no card/.test(r.card)) r = await say("pause the music");
      check("the video really pauses", await seen(() => !playing()), r.card);
      r = await say("resume the music"); check("and plays again", await seen(playing), r.card);
      await say("pause the music");
    } else console.log("     nothing playing: media keys not checked");
    let r = await say("open the clock app"); check("Clock comes to the front", await seen(() => /clock/i.test(front())), `${r.card} | ${front().trim().slice(-70)}`); await back();
    r = await say("Read page 3 of the Kyoto walking guide and show me the way to the temple it names");
    check("the temple is offered", /^offer/.test(r.card), `${r.card} (${r.s}s)`);
    await say("do it", 1500); check("'do it' opens Maps", await seen(() => /maps/i.test(front())), front().trim().slice(-70)); await sleep(1500); await back();
    check("the card says what happened", /Directions to/.test(await ev(`${cards}.at(-1).innerText`)), (await ev(`${cards}.at(-1).innerText`)).replace(/\s+/g, " "));
  },
  // The steps go on with the screen off while a hands-free session is live. The
  // session is opened over the bridge, so the microphone is not listened to.
  async dark() {
    if (!PHONE) return;
    const sh = (c) => adb("shell", c), place = () => ev(`document.querySelector('.cc-phone-place')?.innerText`);
    const r = await say("Read page 4 of the Kyoto walking guide and walk me through making the tea"); check("the steps start", /^walk/.test(r.card), `${r.card.slice(0, 90)} (${r.s}s)`);
    for (let i = 0; i < 5 && !(await until(`document.querySelector('.cc-phone-count') && 1`, 1500)); i++) await ev(`[...document.querySelectorAll('.cc-phone-controls button')].find((b) => b.innerText === 'Next')?.click()`);
    await ev(`BookwormNative.postMessage('{"type":"handsfree-start"}')`); await sleep(800);
    const was = await place(); sh("logcat -c; input keyevent KEYCODE_SLEEP"); await sleep(1500);
    check("the screen is off", !/mWakefulness=Awake/.test(sh("dumpsys power")), "");
    const now = await until(`(() => { const p = document.querySelector('.cc-phone-place')?.innerText; return p !== ${JSON.stringify(was)} && p; })()`, 45000);
    const woke = /mWakefulness=Awake/.test(sh("dumpsys power")) || /Finished waking up/.test(sh("logcat -d | grep 'Finished waking' || true"));
    check("time runs out and the next step comes, screen off all along", !!now && !woke, `${was} → ${now}, screen ${woke ? "CAME ON" : "stayed off"}`);
    await ev(`BookwormNative.postMessage('{"type":"handsfree-stop"}')`); sh("input keyevent KEYCODE_WAKEUP");
  },
  // Hands-free, desk only: real app, recognised words fed in where the phone's
  // recogniser would put them.
  async voice() {
    if (PHONE) return;
    await ev(HEAR);
    await ev(`document.querySelector('button[aria-label="Start hands-free conversation"]').click()`);
    const last = () => ev("__said.slice(-1)[0] || ''"), did = () => ev("JSON.stringify(__did.slice(-1)[0] || {})");
    const hear = async (text, want, ms = 12000) => { const n = await ev("__did.length"), k = await ev("__said.length"), t = Date.now(); const h = await ev(`__hear(${JSON.stringify(text)})`); const ok = await until(`(__did.length > ${n} || ${want === null}) && __said.length > ${k}`, ms); await sleep(150); return { ok: !!ok && h === "heard", h, n: (await ev("__did.length")) - n, s: ((Date.now() - t) / 1000).toFixed(1) }; };
    let r = await hear("Turn on the flashlight."); check("said: turn on the flashlight", r.ok && r.n === 1 && /Flashlight on/.test(await last()), `${await did()} spoke "${await last()}" (${r.s}s)`);
    r = await hear("Hey Bookworm, set a timer for ten minutes"); check("said: set a timer for ten minutes", r.ok && r.n === 1 && /"seconds":600/.test(await did()), `${await did()} spoke "${await last()}" (${r.s}s)`);
    r = await hear("Walk me through making tea. Warm the bowl, then whisk the matcha for 20 seconds, then drink it.", null, 60000);
    check("said: walk me through making the tea", !!(await until(`document.querySelector('.cc-phone-step')?.innerText`, 45000)), await ev(`document.querySelector('.cc-phone-step')?.innerText`));
    await until(`__said.some((t) => /say next/i.test(t))`, 20000); await sleep(1500);
    const at = `document.querySelector('.cc-phone-place')?.innerText`, was = await ev(at);
    const h = await ev(`__hear("Next.")`); check("said: next", !!(await until(`${at} !== ${JSON.stringify(was)}`, 8000)), `${h}: ${was} → ${await ev(at)}`);
    console.log("     spoken:", await ev("JSON.stringify(__said)"));
    check("the phone did only what was said", (await ev("JSON.stringify(__did.map((m) => m.action))")) === '["flashlight","timer"]', await ev("JSON.stringify(__did.map((m) => m.action))"));
  },
};
for (const [name, run] of Object.entries(tests)) if (!ONLY.length || ONLY.includes(name)) await run().catch((e) => { bad++; console.log("FAIL", name, e.message); });
console.log(errors.length ? `page errors: ${errors.join(" | ")}` : "no page errors", bad ? `\n${bad} failed` : "\nall ok");
ws.close(); await b?.close(); process.exit(bad ? 1 : 0);
