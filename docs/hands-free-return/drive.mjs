// A whole hands-free conversation in the real app, with a pretend phone and a
// canned AI, watching whether Chat and the worm stay where they belong. ~50 s.
//   node docs/hands-free-return/drive.mjs <build dir> <shots dir>
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { launch, openTab, sleep, MIN } from "../screen-fit/browser.mjs";
const dir = path.resolve(process.argv[2]), out = process.argv[3];
fs.mkdirSync(out, { recursive: true });
const UID = MIN.books[0].user_id, now = Date.now();
export const REPLY = "Here is **what the chapter says**.\n\n1. One idea about attention.\n2. Another idea about rest.\n\n| Idea | Page |\n|---|---|\n| Breath | p. 12 |\n| Calm | p. 29 |\n\n" + "Attention is trained by returning it, again and again. ".repeat(6);
MIN.chat_messages = Array.from({ length: 16 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(9000 + i).padStart(12, "0")}`, user_id: UID, role: i % 2 ? "assistant" : "user", content: i % 2 ? REPLY : `Question ${i / 2 + 1} about the book?`, created_at: new Date(now - (20 - i) * 6e4).toISOString() }));
// The card that broke it: a note saved in Chat, with its date (hidden label).
MIN.chat_messages[13].tool_events = [{ name: "create_memory_entry", ok: true, summary: "Saved", saved: { entryId: "e1", title: "Attention comes back", kind: "saved", notebookId: "n1", notebookName: "Stoicism", at: "2026-12-28T10:00:00Z" } }];
Object.assign(MIN.user_settings[0], { openrouter_api_key: "sk-or-test", voice_model: "google/gemini-3.5-flash" });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
const srv = http.createServer(async (q, r) => {
  const u = new URL(q.url, "http://x");
  if (u.pathname.startsWith("/or/")) {
    if (!u.pathname.endsWith("/chat/completions")) { r.writeHead(200, { "content-type": "application/json" }); return r.end('{"data":[]}'); }
    let body = ""; for await (const c of q) body += c;
    if (!JSON.parse(body).stream) { r.writeHead(200, { "content-type": "application/json" }); return r.end(JSON.stringify({ choices: [{ message: { role: "assistant", content: "ok" }, finish_reason: "stop" }] })); }
    r.writeHead(200, { "content-type": "text/event-stream" });
    for (const w of REPLY.match(/[\s\S]{1,40}/g)) { r.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w } }] })}\n\n`); await sleep(60); }
    r.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\n`); return r.end("data: [DONE]\n\n");
  }
  const f = path.join(dir, path.normalize(u.pathname)), file = f.startsWith(dir) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(dir, "index.html");
  const type = TYPES[path.extname(file)] ?? "application/octet-stream";
  r.writeHead(200, { "content-type": type });
  if (type === "text/javascript") return r.end(fs.readFileSync(file, "utf8").replaceAll("https://openrouter.ai", `${origin}/or`));
  fs.createReadStream(file).pipe(r);
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r));
const origin = `http://127.0.0.1:${srv.address().port}`;
const FAKE = `if (location.port && !window.BookwormNative) { const p = window.BookwormNative = { onmessage: null, postMessage(s) { const m = JSON.parse(s), tell = (o, t = 20) => setTimeout(() => p.onmessage?.({ data: JSON.stringify(o) }), t);
    if (m.type === "hello") tell({ type: "info", version: "4.5.0", phone: [] });
    if (m.type === "tts-speak") { tell({ type: "tts-start", id: m.id }); tell({ type: "tts-end", id: m.id }, 250); }
    if (m.type === "listen") { window.__mic = m.id; tell({ type: "listen-start", id: m.id }); }
    if (m.type === "listen-stop") { if (window.__mic === m.id) window.__mic = null; tell({ type: "listen-end", id: m.id }); } } };
  window.__hear = async (text) => { const end = Date.now() + 15000; while (!window.__mic && Date.now() < end) await new Promise((r) => setTimeout(r, 50)); const id = window.__mic; if (!id) return "mic never opened"; const tell = (o) => p.onmessage?.({ data: JSON.stringify(o) }); tell({ type: "speech-start", id }); await new Promise((r) => setTimeout(r, 200)); tell({ type: "final", id, text }); tell({ type: "speech-end", id }); return "heard"; };
  // Every tone the page makes, for the send sound.
  window.__tones = []; const O = window.OscillatorNode?.prototype; if (O) { const s = AudioScheduledSourceNode.prototype.start; AudioScheduledSourceNode.prototype.start = function (...a) { window.__tones.push({ at: performance.now(), kind: this.constructor.name }); return s.apply(this, a); }; } }`;
export const STATE = `(() => { const log = document.querySelector('[role=log]'); if (!log) return 'no chat'; const box = log.parentElement, b = box.getBoundingClientRect(), l = log.getBoundingClientRect(), w = document.querySelector('[data-worm-stand]')?.getBoundingClientRect(), svg = document.querySelector('[data-worm] svg')?.getBoundingClientRect();
  const shoved = []; for (let e = box; e; e = e.parentElement) if (e.scrollTop || e.scrollLeft) shoved.push(String(e.className || e.tagName).slice(0, 40) + ' ' + Math.round(e.scrollTop) + '/' + (e.scrollHeight - e.clientHeight));
  const room = []; for (let e = box; e; e = e.parentElement) if (e.scrollHeight - e.clientHeight > 1) room.push(String(e.className || e.tagName).slice(0, 40) + ' +' + (e.scrollHeight - e.clientHeight));
  return JSON.stringify({ chatOff: Math.round(l.top - b.top), stand: w ? Math.round(w.bottom - b.bottom) : null, worm: svg ? [Math.round(svg.left), Math.round(svg.bottom - b.bottom), Math.round(svg.width)] : null, toEnd: Math.round(log.scrollHeight - log.clientHeight - log.scrollTop), seen: [...log.querySelectorAll('[data-bubble-id]')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > b.top && r.top < b.bottom; }).length, shoved, room, tones: window.__tones.length }); })()`;
const b = await launch(); let bad = 0;
const run = async (theme) => {
  const t = await openTab(b.port, origin, { signedIn: true, theme, seen: ["setup_wizard_done", "cc_reel_moved"] });
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: FAKE });
  await t.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await t.size(384, 748, true); await t.goto("");
  await t.until(`!!document.querySelector('[data-mobile-nav] [aria-label=Chat]')`, 9000);
  await t.ev(`document.querySelector('[data-mobile-nav] [aria-label=Chat]').click()`);
  await t.until(`document.querySelectorAll('[data-bubble-id]').length > 8`, 9000); await sleep(900);
  const step = async (name) => { const s = await t.ev(STATE); if (/"shoved":\["/.test(s) || /"seen":0/.test(s)) bad++; console.log(theme.slice(0, 9), "|", name, s); await t.shot(`${out}/${theme}-${name.replace(/\W+/g, "-")}.png`); };
  const pocket = `!!document.querySelector('[aria-label^="Pocket screen"]')`;
  await step("0 before");
  // A real tap: a browser lets no page make a sound before one.
  const mic = JSON.parse(await t.ev(`(() => { const r = document.querySelector('[aria-label="Start hands-free conversation"]').getBoundingClientRect(); return JSON.stringify([r.left + r.width / 2, r.top + r.height / 2]); })()`));
  await t.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: mic[0], y: mic[1] }] }); await t.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  console.log(theme.slice(0, 9), await t.ev(`window.__hear("what is the first idea in this chapter")`)); await sleep(3500);
  await step("1 first answer");
  await t.until(pocket, 16000);
  await step("2 pocket down");
  await t.ev(`window.__hear("and what about the second one then")`); await sleep(4500);
  await step("3 answered under pocket");
  await t.ev(`(async () => { const p = document.querySelector('[aria-label^="Pocket screen"]'); for (let i = 0; i < 2; i++) { p.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, isPrimary: true, cancelable: true })); await new Promise(r => setTimeout(r, 150)); } })()`);
  await sleep(120); await step("4 woken at once"); await sleep(1200); await step("5 woken settled");
  await t.ev(`document.querySelector('[aria-label^="Stop hands-free"]')?.click()`); await sleep(1500);
  await step("6 hands-free off");
  const tones = await t.ev("window.__tones.length"); if (tones !== 4) { bad++; console.log(theme, "BAD: two messages should make two sounds of two notes, got", tones); }
  if (t.errors.length) console.log(theme, "page errors", t.errors);
  await t.close();
};
await Promise.all((process.env.THEMES ?? "bookworm-studio,dexters-lab,scriptorium").split(",").map((x) => run(x).catch((e) => { bad++; console.log(x, "FAILED", e.message); })));
console.log(bad ? `${bad} BAD` : "all in place"); await b.close(); srv.close(); process.exit(bad ? 1 : 0);
