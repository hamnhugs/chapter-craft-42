// The same question on a REAL phone over USB: leave the app mid-conversation,
// come back, is Chat where it was? Uses the side-by-side test app
// (gradlew assembleFullDebug -PsideBySide -PstartUrl=http://localhost:8098/), never
// the real one. Silent: speech goes in and out as messages. ~50 s.
//   node docs/hands-free-return/phone.mjs <local build dir> <shots dir>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { build } from "esbuild";
import { answer, sleep, MIN } from "../screen-fit/browser.mjs";
const dir = path.resolve(process.argv[2]), out = process.argv[3], PKG = "io.github.hamnhugs.twa.test", ADB = process.env.ADB || "adb", THEME = process.env.THEME || "bookworm-studio";
fs.mkdirSync(out, { recursive: true });
const adb = (...a) => execFileSync(ADB, a, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), sh = (c) => { try { return adb("shell", c); } catch (e) { return String(e.stdout) + e.stderr; } };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
const REPLY = "Here is **what the chapter says**.\n\n1. One idea about attention.\n2. Another idea about rest.\n\n" + "Attention is trained by returning it, again and again. ".repeat(8);
const UID = MIN.books[0].user_id;
MIN.chat_messages = Array.from({ length: 16 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(9000 + i).padStart(12, "0")}`, user_id: UID, role: i % 2 ? "assistant" : "user", content: i % 2 ? REPLY : `Question ${i / 2 + 1} about the book?`, created_at: new Date(Date.now() - (20 - i) * 6e4).toISOString() }));
// The card that broke it: a note saved in Chat, with its date (hidden label).
MIN.chat_messages[13].tool_events = [{ name: "create_memory_entry", ok: true, summary: "Saved", saved: { entryId: "e1", title: "Attention comes back", kind: "saved", notebookId: "n1", notebookName: "Stoicism", at: "2026-12-28T10:00:00Z" } }];
Object.assign(MIN.user_settings[0], { openrouter_api_key: "sk-or-test", voice_model: "google/gemini-3.5-flash" });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
const srv = http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://localhost:8098"), J = { ...cors, "content-type": "application/json" };
  if (q.method === "OPTIONS") { r.writeHead(200, cors); return r.end(); }
  let body = ""; for await (const c of q) body += c;
  if (/^\/(auth|rest|functions|storage|realtime)\/v1/.test(u.pathname)) { const [code, data, range] = q.method === "POST" && u.pathname.endsWith("chat_messages") ? [201, []] : answer(u.href, { method: q.method, headers: q.headers }, {}); r.writeHead(code, { ...J, ...(range ? { "content-range": range } : {}) }); return r.end(q.method === "HEAD" ? "" : JSON.stringify(data)); }
  if (u.pathname.startsWith("/or/")) {
    if (!u.pathname.endsWith("/chat/completions")) { r.writeHead(200, J); return r.end('{"data":[]}'); }
    if (!JSON.parse(body).stream) { r.writeHead(200, J); return r.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] })); }
    r.writeHead(200, { ...cors, "content-type": "text/event-stream" });
    for (const w of REPLY.match(/[\s\S]{1,40}/g)) { r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`); await sleep(60); }
    r.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`); return r.end("data: [DONE]\n\n");
  }
  const f = path.join(dir, path.normalize(u.pathname)), file = f.startsWith(dir) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(dir, "index.html"), type = TYPES[path.extname(file)] ?? "application/octet-stream";
  r.writeHead(200, { "content-type": type });
  if (type === "text/javascript") return r.end(fs.readFileSync(file, "utf8").replaceAll("https://openrouter.ai", "http://localhost:8098/or"));
  fs.createReadStream(file).pipe(r);
}).listen(8098, "127.0.0.1");
const b64 = (s) => Buffer.from(s).toString("base64url");
const session = { access_token: `${b64('{"alg":"HS256"}')}.${b64(JSON.stringify({ sub: UID, exp: 4e9, role: "authenticated" }))}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user: { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } };
const PATCH = `(() => { window.__tones = 0; const st = AudioScheduledSourceNode.prototype.start; AudioScheduledSourceNode.prototype.start = function (...a) { window.__tones++; return st.apply(this, a); }; const p = window.BookwormNative; if (!p || p.__t) return; p.__t = 1; const real = window.__real = p.postMessage.bind(p), tell = (o, t = 20) => setTimeout(() => p.onmessage?.({ data: JSON.stringify(o) }), t);
  const mine = (s) => { const m = JSON.parse(s); if (m.type === "tts-speak") { tell({ type: "tts-start", id: m.id }); tell({ type: "tts-end", id: m.id }, 250); return; } if (m.type === "listen") { window.__mic = m.id; tell({ type: "listen-start", id: m.id }); return; } if (m.type === "listen-stop") { if (window.__mic === m.id) window.__mic = null; tell({ type: "listen-end", id: m.id }); return; } real(s); };
  try { p.postMessage = mine; } catch {} if (p.postMessage !== mine) Object.defineProperty(p, "postMessage", { value: mine });
  window.__hear = async (text) => { const end = Date.now() + 8000; while (!window.__mic && Date.now() < end) await new Promise((r) => setTimeout(r, 50)); const id = window.__mic; if (!id) return "mic never opened"; const t = (o) => p.onmessage?.({ data: JSON.stringify(o) }); t({ type: "speech-start", id }); t({ type: "final", id, text }); t({ type: "speech-end", id }); return "heard"; }; })()`;
const STATE = `(() => { const log = document.querySelector('[role=log]'); if (!log) return 'no chat'; const box = log.parentElement, b = box.getBoundingClientRect(), l = log.getBoundingClientRect(), svg = document.querySelector('[data-worm] svg')?.getBoundingClientRect(); const all = []; for (let e = box; e; e = e.parentElement) if (e.scrollTop || e.scrollHeight - e.clientHeight > 1) all.push(String(e.className || e.tagName).slice(0, 34) + ' ' + Math.round(e.scrollTop) + '/' + (e.scrollHeight - e.clientHeight)); const v = visualViewport; return JSON.stringify({ win: [innerWidth, innerHeight], vv: [Math.round(v.height), Math.round(v.offsetTop), v.scale], hidden: document.hidden, box: Math.round(b.height), chatOff: Math.round(l.top - b.top), worm: svg ? [Math.round(svg.left), Math.round(svg.bottom - b.bottom)] : null, toEnd: Math.round(log.scrollHeight - log.clientHeight - log.scrollTop), all }); })()`;
let ws, id = 0; const wait = new Map();
const attach = async () => { for (let i = 0; i < 40; i++) { try { adb("forward", "tcp:9455", `localabstract:webview_devtools_remote_${sh(`pidof ${PKG}`).trim()}`); const t = (await (await fetch("http://127.0.0.1:9455/json")).json()).find((x) => x.type === "page"); ws = new WebSocket(t.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; }); ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d); wait.delete(d.id); }; return; } catch { await sleep(300); } } throw new Error("no page"); };
const send = (method, params = {}) => Promise.race([new Promise((r) => { const i = ++id; wait.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); }), sleep(15000).then(() => ({}))]);
const ev = async (e) => { const r = await send("Runtime.evaluate", { expression: e, awaitPromise: true, returnByValue: true }); return r.result?.exceptionDetails ? "ERR " + r.result.exceptionDetails.exception?.description : r.result?.result?.value; };
const until = async (e, ms = 15000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await ev(e); if (v && !String(v).startsWith("ERR")) return true; await sleep(150); } return false; };
const step = async (n, photo = true) => { console.log(n, await ev(STATE)); if (photo) fs.writeFileSync(`${out}/${n.replace(/\W+/g, "-")}.png`, execFileSync(ADB, ["exec-out", "screencap", "-p"], { maxBuffer: 3e7 })); };
const front = () => sh(`am start -n ${PKG}/io.github.hamnhugs.twa.MainActivity`);
const wake = `(async () => { const p = document.querySelector('[aria-label^="Pocket screen"]'); if (!p) return 'no pocket'; for (let i = 0; i < 2; i++) { p.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, cancelable: true })); await new Promise(r => setTimeout(r, 150)); } return 'woken'; })()`;
try {
  adb("reverse", "tcp:8098", "tcp:8098");
  sh(`am force-stop ${PKG}; pm grant ${PKG} android.permission.RECORD_AUDIO; pm grant ${PKG} android.permission.POST_NOTIFICATIONS`); front();
  await attach(); await send("Page.enable"); await send("Runtime.enable");
  await ev(`localStorage.setItem("sb-localhost-auth-token", ${JSON.stringify(JSON.stringify(session))}); for (const k of ["setup_wizard_done","cc_reel_moved"]) localStorage.setItem(k,"1"); localStorage.setItem("cc-theme", ${JSON.stringify(THEME)}); setTimeout(() => location.reload(), 50)`);
  await sleep(1500);
  await until(`document.querySelectorAll('[data-bubble-id]').length > 8 || (document.querySelector('[data-mobile-nav] [aria-label=Chat]')?.click(), false)`, 20000); await sleep(1000);
  // Patched after the load: the page looks the port's function up on every call.
  await ev(PATCH); await step("0 before");
  await ev(`document.querySelector('[aria-label="Start hands-free conversation"]').click()`);
  console.log(await ev(`window.__hear("what is the first idea in this chapter")`)); await sleep(3000); await step("1 answered");
  sh("input keyevent KEYCODE_HOME"); await sleep(2000); await step("2 away", false);
  for (const q of ["and what about the second one then", "tell me how they fit together please"]) { console.log(await ev(`window.__hear(${JSON.stringify(q)})`)); await sleep(5000); }
  await step("3 away, answered twice", false);
  front(); await sleep(700); await step("4 back at once"); await sleep(1200);
  console.log(await ev(wake)); await sleep(1200); await step("5 woken");
  await ev(`document.querySelector('[aria-label^="Stop hands-free"]')?.click()`); await sleep(1200); await step("6 hands-free off");
  console.log("sounds played:", await ev("window.__tones"), "(two notes each)");
  // Does the phone's own ear take the sound for talking? Real mic, real speaker.
  const js = (await build({ entryPoints: ["src/lib/sendSound.ts"], bundle: true, write: false, format: "iife", globalName: "S", alias: { "@": "./src" } })).outputFiles[0].text;
  console.log("real mic:", await ev(`(async () => { ${js}; const p = window.BookwormNative, seen = [], old = p.onmessage, wait = (t) => new Promise((r) => setTimeout(r, t)); let phase = "quiet"; p.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === "probe") seen.push(phase + ":" + m.type); old?.(e); };
    window.__real(JSON.stringify({ type: "listen", id: "probe", continuous: true })); await wait(3000); phase = "sound"; const c = new AudioContext(); await c.resume(); for (let i = 0; i < 6; i++) { S.drawSendSound(c, c.currentTime + 0.02); await wait(700); } await wait(600);
    window.__real(JSON.stringify({ type: "listen-stop", id: "probe", flush: false })); await wait(200); p.onmessage = old; return JSON.stringify({ rate: c.sampleRate, latencyMs: Math.round((c.baseLatency + c.outputLatency) * 1000), seen }); })()`));
} catch (e) { console.log("FAILED", e.message); }
sh(`am force-stop ${PKG}`); try { adb("reverse", "--remove", "tcp:8098"); adb("forward", "--remove", "tcp:9455"); } catch { /* gone */ }
srv.close(); process.exit(0);
