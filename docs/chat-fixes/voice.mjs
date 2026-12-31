// Modes by chat, and the "When I pause" setting, in the real signed-in app.
// The mic, the voice, the model and the database are stand-ins; the rest is
// the built app, driven the way a person would. Nothing leaves the machine.
//   npx vite build && node docs/chat-fixes/voice.mjs     (OUT=dir PORT=8177 ONLY=pause|modes|send)
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`)("playwright-core");

const OUT = process.env.OUT || "/tmp/voice-shots", PORT = Number(process.env.PORT || 8177), ORIGIN = `http://localhost:${PORT}`;
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (await fetch(ORIGIN).then(() => true, () => false)) { console.log(`Port ${PORT} is taken: set PORT.`); process.exit(1); } // or another build gets tested
const vite = spawn("node_modules/.bin/vite", ["preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore" });
for (let i = 0; i < 80; i++) { try { await fetch(ORIGIN); break; } catch { await sleep(200); } }
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--enable-unsafe-swiftshader"] });
let failed = 0;
const check = (ok, what) => { if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", what); };

const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
const UID = "00000000-0000-4000-8000-000000000001", MODEL = "google/gemini-3.5-flash";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const session = { access_token: `${b64({ alg: "HS256" })}.${b64({ sub: UID, exp: 4e9, role: "authenticated" })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user: { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" } };

const FAKE = ([s, host]) => {
  if (location.hostname !== host) return;
  localStorage.setItem("sb-ktzaysdkdkocqhewwtnn-auth-token", s);
  localStorage.setItem("setup_wizard_done", "1");
  window.__recs = []; window.__said = []; window.__deny = false; window.__open = null; window.__heardSelf = 0;
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() {
      window.__recs.push(this);
      setTimeout(() => {
        if (this.dead) return;
        if (window.__deny) { this.onerror?.({ error: "not-allowed" }); this.onend?.(); return; }
        window.__open = this; this.onstart?.();
      }, 20);
    }
    stop() { this.dead = true; if (window.__open === this) window.__open = null; this.onend?.(); }
    abort() { this.dead = true; if (window.__open === this) window.__open = null; }
  };
  window.__say = (t, isFinal = true) => { window.__at = performance.now(); window.__open.onresult({ results: [Object.assign([{ transcript: t, confidence: 0.9 }], { isFinal })] }); };
  const synth = { speaking: false, pending: false, paused: false, getVoices: () => [{ name: "x", lang: "en-US", default: true }], addEventListener() {}, removeEventListener() {}, cancel() {}, pause() {}, resume() {},
    speak(u) { this.speaking = true; window.__said.push(u.text); setTimeout(() => u.onstart?.({}), 10); const w = setInterval(() => { if (window.__open) window.__heardSelf++; }, 20); setTimeout(() => { clearInterval(w); this.speaking = false; u.onend?.({}); }, 500); } };
  Object.defineProperty(window, "speechSynthesis", { value: synth });
};

/** `script(body)` answers a model request: { text } or { tool, args }. */
async function app(name, script, size = [956, 506]) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] } });
  await ctx.addInitScript(FAKE, [JSON.stringify(session), "localhost"]);
  const db = { user_settings: [{ user_id: UID, openrouter_api_key: "sk-or-v1-test", selected_model: MODEL, saved_models: [MODEL] }] };
  const asked = [];
  await ctx.route(/^https:\/\//, (r) => {
    const q = r.request(), u = new URL(q.url());
    const send = (status, body, type = "application/json") => r.fulfill({ status, contentType: type, headers: { ...cors, "content-range": "0-0/0" }, body: typeof body === "string" ? body : JSON.stringify(body) });
    if (q.method() === "OPTIONS") return send(200, {});
    if (u.hostname === "openrouter.ai") {
      if (!u.pathname.endsWith("/chat/completions")) return send(200, u.pathname.endsWith("/models") ? { data: [{ id: MODEL, name: "Test", context_length: 1e6, supported_parameters: ["tools"], pricing: { prompt: "0", completion: "0" }, architecture: { input_modalities: ["text"], output_modalities: ["text"] } }] } : { data: {} });
      const b = q.postDataJSON();
      if (!b.stream) return send(200, { choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
      asked.push(b);
      const a = script(b), part = (x) => `data: ${JSON.stringify({ choices: [x] })}\n\n`;
      const delta = a.tool ? { tool_calls: [{ index: 0, id: `c${asked.length}`, type: "function", function: { name: a.tool, arguments: JSON.stringify(a.args) } }] } : { content: a.text };
      if (a.drop) return r.abort("connectionreset");
      return sleep(a.wait || 300).then(() => send(200, part({ delta }) + part({ delta: {}, finish_reason: a.tool ? "tool_calls" : "stop" }) + "data: [DONE]\n\n", "text/event-stream"));
    }
    if (!/supabase\.co$/.test(u.hostname)) return r.abort();
    const one = /pgrst\.object/.test(q.headers().accept || "");
    if (u.pathname.includes("/auth/")) return send(200, u.pathname.endsWith("/user") ? session.user : session);
    if (u.pathname.includes("/rpc/")) return send(200, u.pathname.endsWith("my_entitlements") ? [{ is_admin: false, plan: "pro", is_pro: true }] : u.pathname.endsWith("is_admin") ? false : []);
    if (!u.pathname.includes("/rest/")) return send(200, {});
    const table = (db[u.pathname.split("/").pop()] ??= []);
    if (q.method() === "GET" || q.method() === "HEAD") return one ? (table[0] ? send(200, table[0]) : send(406, { code: "PGRST116", message: "no rows" })) : send(200, table);
    if (q.method() === "POST") { for (const x of [q.postDataJSON()].flat()) { const at = table.findIndex((y) => (x.id ? y.id === x.id : u.searchParams.has("on_conflict"))); if (at >= 0) table[at] = { ...table[at], ...x }; else table.push({ created_at: new Date().toISOString(), ...x }); } return send(201, one ? table.at(-1) : table); }
    return send(200, one ? {} : []);
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => check(false, `${name} page error: ${e.message.slice(0, 160)}`));
  if (process.env.LOG) page.on("console", (m) => /error|warn/.test(m.type()) && console.log(name, m.text().slice(0, 300)));
  await page.goto(`${ORIGIN}/`);
  const tab = (n) => page.locator(`[aria-label="${n}"]:visible`).first().click();
  await page.locator('[aria-label="Chat"]:visible, [aria-label^="Chat"]:visible').first().waitFor({ timeout: 40000 });
  await tab("Chat");
  const box = page.locator("textarea:visible").first();
  await box.waitFor();
  const api = {
    page, db, asked, tab, box,
    ev: (f, a) => page.evaluate(f, a),
    until: (f, ms = 6000) => page.waitForFunction(f, null, { timeout: ms, polling: 20 }).then(() => true, () => false),
    type: async (t) => { await box.fill(t); await box.press("Enter"); },
    listening: (ms) => api.until(() => !!window.__open, ms),
    on: () => page.locator('[aria-label^="Stop hands-free"]:visible').count().then((n) => n > 0),
    mic: () => page.locator('[aria-label="Start hands-free conversation"]').click(),
    settings: async () => { await tab("Settings"); await page.getByRole("button", { name: /Voice/ }).first().click(); await page.getByRole("radiogroup", { name: "When I pause" }).waitFor(); },
    shot: (f) => page.screenshot({ path: `${OUT}/${f}.png` }),
    close: () => ctx.close(),
  };
  return api;
}

const LINE = "make a notebook about tree frogs";
/** From the last word to the send, in ms. */
async function pause(a, line = LINE) {
  await a.listening(9000);
  const n = a.asked.length;
  await a.ev((t) => window.__say(t), line);
  const at = Date.now();
  while (a.asked.length === n && Date.now() - at < 12000) await sleep(10);
  return Date.now() - at;
}

async function pauses() {
  const a = await app("pause", () => ({ text: "Okay." }));
  await a.mic(); await a.listening();
  const pick = (n) => a.page.getByRole("radiogroup", { name: "When I pause" }).getByRole("radio", { name: n }).click();
  await a.settings();
  // Someone who carried on after a send three times: the app has learned to wait.
  for (let i = 0; i < 3; i++) {
    await pause(a); await sleep(150);
    await a.ev((t) => window.__say(t), `${LINE} and also some toads`);
    await sleep(100); await a.listening(12000);
    const n = a.asked.length; for (let t = 0; t < 400 && a.asked.length === n; t++) await sleep(20);
    await sleep(2500);
  }
  const ms = {};
  for (const p of ["Patient", "Normal", "Quick"]) { await pick(p); ms[p] = await pause(a); await sleep(2500); }
  console.log("quiet before sending, after the app had learned to wait:", ms);
  check(ms.Quick < 2000 && ms.Normal > ms.Quick * 1.4 && ms.Patient > ms.Normal * 1.4, "the three choices are clearly different");
  // Changed while a pause is already running.
  await pick("Patient"); await a.listening(9000);
  let n = a.asked.length;
  await a.ev((t) => window.__say(t), LINE); await sleep(200);
  const at = Date.now(); await pick("Quick");
  while (a.asked.length === n && Date.now() - at < 12000) await sleep(10);
  const live = Date.now() - at;
  console.log("patient to quick in the middle of a pause:", live, "ms");
  check(live < 2000, "a change applies to the pause already running");
  await a.shot("settings"); await a.close();
}

const ONLY = process.env.ONLY;
try {
  if (!ONLY || ONLY === "pause") await pauses();
  if (!ONLY || ONLY === "send") await (await import("../hands-free-send/check.mjs")).default({ app, check, sleep });
  if (!ONLY || ONLY === "modes") await (await import("./voice-modes.mjs")).default({ app, check, sleep });
} catch (e) { failed++; console.log("FAIL", e.message.split("\n").slice(0, 5).join(" ")); }
await browser.close(); vite.kill();
process.exit(failed ? 1 : 0);
