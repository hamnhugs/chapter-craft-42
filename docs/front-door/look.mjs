// The front door in a real browser, against a stand-in backend: what a stranger
// sees, the way in, the plain pages, a forgotten password, free questions and
// leaving for good. Build first (npx vite build). About 40 seconds.
//   node docs/front-door/look.mjs [picture folder]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`)("playwright-core");
const OUT = process.argv[2] || "/tmp/front-door-shots", DIST = path.resolve(process.env.DIST || "dist");
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm", ".svg": "image/svg+xml", ".mp3": "audio/mpeg" };
const server = http.createServer((q, r) => {
  const f = path.join(DIST, path.normalize(decodeURIComponent(new URL(q.url, "http://x").pathname)));
  const file = f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(DIST, "index.html");
  // Jumping into a recording asks for a part of the file, as on the real host.
  const part = /^bytes=(\d+)-(\d*)/.exec(q.headers.range ?? "");
  if (part) {
    const size = fs.statSync(file).size, from = Number(part[1]), to = part[2] ? Number(part[2]) : size - 1;
    r.writeHead(206, { "content-type": TYPES[path.extname(file)], "content-range": `bytes ${from}-${to}/${size}`, "content-length": to - from + 1, "accept-ranges": "bytes" });
    return fs.createReadStream(file, { start: from, end: to }).pipe(r);
  }
  r.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "accept-ranges": "bytes" });
  fs.createReadStream(file).pipe(r);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const ORIGIN = process.env.ORIGIN || `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const problems = [];
const check = (name, ok, more = "") => { console.log(ok ? "ok  " : "FAIL", name, ok ? "" : more); if (!ok) problems.push(name); };
const UID = "00000000-0000-4000-8000-000000000001", b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-12-31T00:00:00Z" };
const session = { access_token: `${b64({ alg: "HS256" })}.${b64({ sub: UID, exp: 4e9, role: "authenticated" })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };

/** A browser of its own. `net` records what was asked for and holds the little backend. */
async function visit({ signedIn = false, size = [956, 506], net = {}, reduced = true } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, reducedMotion: reduced ? "reduce" : "no-preference", hasTouch: size[0] < 500 });
  Object.assign(net, { calls: [], left: 20, free: true, settings: [], books: [], chapters: [], ...net });
  if (signedIn) await ctx.addInitScript((s) => { if (location.protocol.startsWith("http") && window.name !== "seeded") { window.name = "seeded"; localStorage.setItem("sb-ktzaysdkdkocqhewwtnn-auth-token", s); } }, JSON.stringify(session));
  await ctx.route(/^https:\/\/(?!fonts\.)/, async (r) => {
    const q = r.request(), u = new URL(q.url());
    if (u.origin === ORIGIN) return r.continue();
    if (!u.hostname.endsWith("supabase.co")) return r.abort();
    const send = (status, body, type = "application/json") => r.fulfill({ status, contentType: type, headers: { ...cors, "content-range": "0-0/0" }, body: typeof body === "string" ? body : JSON.stringify(body) });
    if (q.method() === "OPTIONS") return send(200, {});
    const name = u.pathname.split("/").pop();
    let body = null; try { body = q.postDataJSON(); } catch { /* a file */ }
    net.calls.push({ name, path: u.pathname, method: q.method(), body, search: u.search });
    if (name === "starter-chat") {
      if (net.left <= 0) return send(402, { error: { message: "You have used your free questions.", code: "credits" } });
      if (!body.stream) return send(200, { choices: [{ message: { content: "Hi! I just woke up and I want to read." }, finish_reason: "stop" }] });
      net.left--;
      return send(200, `data: ${JSON.stringify({ choices: [{ delta: { content: "He was in a good mood, so he let her go." } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, "text/event-stream");
    }
    if (u.pathname.includes("/auth/")) return send(200, name === "user" ? user : name === "recover" ? {} : session);
    if (u.pathname.includes("/storage/")) return send(200, u.pathname.includes("/list/book-pdfs") && !net.gone ? [{ id: "f1", name: "a.pdf" }] : []);
    if (u.pathname.includes("/rpc/")) {
      if (name === "starter_status") return net.free ? send(200, [{ is_open: net.left > 0, questions_left: net.left, questions_each: 20 }]) : send(404, { code: "PGRST202", message: "no function" });
      if (name === "send_contact_message") return net.contactFails ? send(400, { code: "22023", message: "Please check your email address." }) : send(204, "");
      if (name === "delete_my_account") return net.noDelete ? send(400, { code: "P0001", message: "Please cancel your monthly plan first, so you are not charged again." }) : send(204, "");
      return send(200, name === "my_entitlements" ? [{ is_admin: false, plan: "free", is_pro: false }] : name === "is_admin" ? false : []);
    }
    if (!u.pathname.includes("/rest/")) return send(200, {});
    const one = /pgrst\.object/.test(q.headers().accept || ""), table = ({ user_settings: net.settings, books: net.books, chapters: net.chapters })[name] ?? [];
    if (q.method() === "GET" || q.method() === "HEAD") {
      const id = /^eq\.(.+)/.exec(u.searchParams.get("id") || "")?.[1];
      const rows = table.filter((x) => (!id || x.id === id) && !u.searchParams.get("file_name"));
      return one ? (rows[0] ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "no rows" })) : send(200, rows);
    }
    if (q.method() === "POST") {
      const rows = [body].flat().map((x) => ({ created_at: new Date().toISOString(), ...x }));
      for (const x of rows) { const at = table.findIndex((y) => (x.id ? y.id === x.id : u.searchParams.has("on_conflict"))); if (at >= 0) table[at] = { ...table[at], ...x }; else table.push(x); }
      return send(201, one ? rows[0] : rows);
    }
    if (q.method() === "PATCH") for (const x of table) Object.assign(x, body);
    return send(200, one ? table[0] ?? {} : table);
  });
  // FONTS=0 when Google Fonts can't be reached: every page load would wait for it.
  if (process.env.FONTS === "0") await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const page = await ctx.newPage();
  const errors = [], loaded = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && /Content.Security|Refused/i.test(m.text())) errors.push(m.text().slice(0, 200)); });
  page.on("response", async (r) => { if (r.url().startsWith(ORIGIN)) loaded.push(new URL(r.url()).pathname); });
  page.setDefaultTimeout(9000);
  return { ctx, page, net, errors, loaded };
}
const shot = (page, name, full = false) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: full });
// The front page clips what sticks out, so its parts are measured too.
const scrollsSideways = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1 || [...document.querySelectorAll("#front :is(.fd-leaf, .fd-leaf *, .fd-stage *, h1, .fd-cta)")].some((e) => !e.closest("svg, .fd-hole") && e.getBoundingClientRect().right > innerWidth + 1));

const jobs = {
  async stranger() {
    for (const [n, size] of [["wide", [956, 506]], ["desk", [1440, 900]], ["half", [476, 506]], ["phone", [390, 844]], ["small", [320, 568]]]) {
      const v = await visit({ size });
      await v.page.goto(ORIGIN + "/");
      await v.page.waitForTimeout(300);
      await shot(v.page, `front-${n}`);
      if (n === "phone" || n === "desk") await shot(v.page, `front-${n}-full`, true);
      check(`front ${n}: nothing spills sideways`, !(await scrollsSideways(v.page)));
      const cta = await v.page.locator("#front .fd-cta").first().boundingBox();
      check(`front ${n}: the way in is on the first screen`, cta && cta.y + cta.height <= size[1], JSON.stringify(cta));
      if (n === "wide") {
        check("a stranger downloads only the small entry", v.loaded.filter((f) => f.endsWith(".js")).length <= 2, v.loaded.join(" "));
        await v.page.getByLabel("Tell this page what to do").first().fill("does it cost money"); await v.page.keyboard.press("Enter"); await v.page.locator("#fd-reply").waitFor();
        check("it answers, and lights the words on the right page", (await v.page.locator("#fd-answer").textContent()).includes("page 5") && (await v.page.locator("#p5 .fd-lit").count()) === 1);
        await shot(v.page, "front-asked");
        await v.page.getByRole("link", { name: "Add your book" }).first().click();
        await v.page.getByRole("button", { name: "Create account" }).waitFor();
        check("Add your book lands on making an account", !(await v.page.locator("#front").isVisible()));
        await v.page.waitForTimeout(500); await shot(v.page, "auth-new");
        await v.page.goBack(); await v.page.locator("#front h1").waitFor();
        check("Back returns to the front page", await v.page.locator("#front h1").isVisible());
      }
      check(`front ${n}: no errors`, !v.errors.length, v.errors.join(" | "));
      await v.ctx.close();
    }
  },
  // Five books by voice: each keeps its place, two disagree, and that is saved.
  async desk() {
    for (const [n, size] of [["wide", [956, 506]], ["phone", [390, 844]], ["small", [320, 568]], ["desk", [1440, 900]]]) {
      const v = await visit({ size });
      await v.ctx.addInitScript(() => {
        window.__said = [];
        const speech = { cancel() { clearInterval(this.t); }, speak(u) { window.__said.push(u.text); const ws = [...u.text.matchAll(/\S+/g)]; let i = 0; setTimeout(() => { u.onstart?.(); this.t = setInterval(() => { if (i < ws.length) u.onboundary?.({ name: "word", charIndex: ws[i++].index }); else { clearInterval(this.t); u.onend?.(); } }, 40); }, 10); } };
        window.Audio = function () { return { play: () => Promise.reject(new Error("no")), pause() {} }; }; // the device's voice
        Object.defineProperty(window, "speechSynthesis", { value: speech, configurable: true });
        window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
      });
      await v.page.goto(ORIGIN + "/");
      const say = (t) => v.page.getByRole("link", { name: t }).click(), now = () => v.page.locator("[data-open] .fd-now").first().textContent();
      await say("Save that"); check(`desk ${n}: nothing to save before an answer`, /Nothing to save/.test(await v.page.locator("#fd-hi").textContent()) && await v.page.locator("#fd-slip").isHidden());
      await say("Back to Walden"); await v.page.waitForTimeout(520); await shot(v.page, `desk-${n}-reading`);
      await v.page.locator('[data-book="war"] button').click(); await v.page.waitForTimeout(150);
      await v.page.evaluate(() => { window.__said.length = 0; });
      await say("Back to Walden"); await v.page.waitForTimeout(60);
      const back = await v.page.evaluate(() => window.__said[0]);
      check(`desk ${n}: it goes on from the word it was stopped at`, !!back && !back.startsWith("I find") && (await v.page.locator("#fd-hi").textContent()).includes("where you stopped"), back);
      await say("Who disagrees"); await v.page.waitForTimeout(350);
      check(`desk ${n}: two books open`, (await v.page.locator(".fd-vol[data-open]").count()) === 2);
      await say("Save that"); await v.page.waitForTimeout(350); await shot(v.page, `desk-${n}-saved`);
      check(`desk ${n}: saved, and fits`, await v.page.locator("#fd-slip").isVisible() && !(await scrollsSideways(v.page)));
      check(`desk ${n}: no errors`, !v.errors.length, v.errors.join(" | "));
      await v.ctx.close();
    }
  },
  // The recordings: is the lit word the one being heard? Measured on every frame.
  async recorded() {
    if (!fs.existsSync(path.join(DIST, "voice"))) return console.log("--   no recordings in this build");
    const watch = async (slow) => {
      const v = await visit({ size: [390, 844] });
      await v.ctx.addInitScript(() => {
        const A = window.Audio; window.Audio = function () { return (window.__player = new A()); };
        window.__spoke = 0; if (window.speechSynthesis) speechSynthesis.speak = (u) => { window.__spoke++; setTimeout(() => u.onend?.(), 50); };
        window.__log = []; const f = () => { const p = window.__player, w = [...document.querySelectorAll("[data-open] .fd-w")], n = w.findIndex((x) => x.classList.contains("fd-now")); if (p && !p.paused && !p.seeking && n >= 0) window.__log.push([p.currentTime, n, p.src]); requestAnimationFrame(f); }; f();
      });
      if (slow) await v.ctx.route(/voice\//, async (r) => { await new Promise((ok) => setTimeout(ok, 1200)); await r.continue(); });
      await v.page.goto(ORIGIN + "/");
      return v;
    };
    const off = (log) => { const first = new Map(); for (const [t, n] of log) if (!first.has(n)) first.set(n, t); return first; };
    for (const slow of [false, true]) {
      const v = await watch(slow), name = slow ? "recorded, slow network" : "recorded";
      await v.page.getByRole("link", { name: "Back to Walden" }).click();
      await v.page.waitForFunction(() => window.__log.at(-1)?.[1] >= 9, null, { timeout: 15000 });
      const { log, file } = await v.page.evaluate(() => ({ log: window.__log, file: window.__player.src.split("/").pop().split("#")[0] }));
      const clip = Object.values(JSON.parse(fs.readFileSync(process.env.CLIPS || "src/front/clips.json", "utf8"))).find((c) => c.file === file);
      const late = [...off(log)].slice(1).map(([n, t]) => Math.round(t * 1000 - clip.at[n * 2 + 1]));
      check(`${name}: every word lights within 60 ms of being said`, late.length > 5 && late.every((x) => x >= -5 && x <= 60), late.join(" "));
      console.log(`     ms late per word: ${late.join(" ")}`);
      if (!slow) {
        await v.page.locator('[data-book="war"] button').click(); await v.page.waitForTimeout(500);
        await v.page.getByRole("link", { name: "Back to Walden" }).click();
        const again = await v.page.waitForFunction((f) => { const l = window.__log, w = l.findLastIndex((x) => !x[2].includes(f)); return l.length > w + 12 && l[w + 1]; }, file);
        const [t, n] = await again.jsonValue();
        check("recorded: going back starts the sound at the same word", n >= 9 && Math.abs(t * 1000 - clip.at[n * 2 + 1]) < 250, `${t} word ${n} ${clip.at[n * 2 + 1]}`);
      }
      check(`${name}: the device's voice stays out of it, no errors`, !(await v.page.evaluate(() => window.__spoke)) && !v.errors.length, v.errors.join(" | "));
      await v.ctx.close();
    }
    const gone = await watch(false);
    await gone.ctx.route(/voice\//, (r) => r.abort());
    await gone.page.getByRole("link", { name: "Back to Walden" }).click(); await gone.page.waitForFunction(() => window.__spoke > 0);
    check("recorded: if a recording won't load, the device's voice says it", true);
    await gone.ctx.close();
    const stuck = await watch(false);
    await stuck.ctx.route(/voice\//, () => {}); // never answers
    await stuck.page.getByRole("link", { name: "Back to Walden" }).click(); await stuck.page.waitForFunction(() => window.__spoke > 0);
    check("recorded: nor does it wait for ever", true);
    await stuck.ctx.close();
  },
  // A pretend microphone and voice: ask aloud, hear it, and it listens again by itself.
  async voice() {
    const v = await visit({ size: [390, 844] });
    await v.ctx.addInitScript(() => {
      window.__said = []; window.__ears = 0; const lines = (window.__lines ?? ["is it really free", "what about paper books"]);
      const speech = { speaking: false, cancel() {}, speak(u) { window.__said.push(u.text); setTimeout(() => { u.onstart?.(); let at = 0; for (const w of u.text.split(" ")) { u.onboundary?.({ name: "word", charIndex: at }); at += w.length + 1; } u.onend?.(); }, 30); } };
      window.Audio = function () { return { play: () => Promise.reject(new Error("no")), pause() {} }; }; // the device's voice
      Object.defineProperty(window, "speechSynthesis", { value: speech, configurable: true });
      window.SpeechSynthesisUtterance = class { constructor(t) { this.text = t; } };
      window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.__ears++; const t = lines.shift(); setTimeout(() => { if (t) this.onresult?.({ results: [Object.assign([{ transcript: t }], { isFinal: true })] }); this.onend?.(); }, 60); } abort() {} };
    });
    await v.page.goto(ORIGIN + "/");
    await v.page.getByRole("button", { name: "Ask out loud" }).first().click();
    await v.page.locator("#w-paper.fd-lit").waitFor();
    await v.page.waitForTimeout(900);
    const got = await v.page.evaluate(() => ({ said: window.__said.join(" "), ears: window.__ears, open: document.querySelectorAll("[data-mic][aria-pressed]").length }));
    check("ask aloud: it answers aloud, then listens for the next one", /free/.test(got.said) && /photos/.test(got.said), JSON.stringify(got));
    check("it stops listening after two silences", got.ears === 4 && got.open === 0, JSON.stringify(got));
    await v.page.evaluate(() => { window.__said.length = 0; });
    await v.page.locator("#p1 [data-hear]").click();
    await v.page.waitForTimeout(1800);
    const read = await v.page.evaluate(() => window.__said.join(" ").replace(/\s+/g, " "));
    check("reading goes on from page to page, and ends", read.startsWith("One by the bed.") && read.includes("your books go with it.") && (await v.page.locator(".fd-now").count()) === 0, read.slice(0, 300));
    check("voice: no errors", !v.errors.length, v.errors.join(" | "));
    await v.ctx.close();
  },
  async edges() {
    const plain = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 390, height: 844 } }), p = await plain.newPage();
    await p.goto(ORIGIN + "/");
    check("without JavaScript the whole book can be read", (await p.locator("#p7").isVisible()) && (await p.locator("#fd-stage form").isVisible()) === false);
    await shot(p, "front-no-script");
    await plain.close();
    const v = await visit({ size: [390, 844] });
    await v.page.goto(ORIGIN + "/#p5"); await v.page.waitForTimeout(300);
    check("a link to a page opens the book there, not the app", (await v.page.locator("#front h1").count()) === 1 && (await v.page.locator("#p5 h2").isVisible()));
    await v.ctx.close();
    const insta = await browser.newContext({ viewport: { width: 390, height: 844 }, userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 400.0" }), i = await insta.newPage();
    await i.goto(ORIGIN + "/#/auth?new=1"); await i.getByRole("button", { name: "Create account" }).waitFor();
    check("inside Instagram: email, and no Google button that can't work", (await i.getByText("inside Instagram").isVisible()) && !(await i.getByRole("button", { name: /Google/ }).count()));
    await i.waitForTimeout(500); await shot(i, "auth-instagram");
    await insta.close();
  },
  async forgot() {
    const v = await visit({ size: [390, 844] });
    await v.page.goto(ORIGIN + "/#/auth");
    await v.page.getByRole("button", { name: "Forgot your password?" }).click();
    await v.page.getByLabel("Email").fill("reader@example.com");
    await v.page.waitForTimeout(400); await shot(v.page, "forgot");
    await v.page.getByRole("button", { name: "Send me the link" }).click();
    await v.page.getByText("Check your email").first().waitFor();
    const ask = v.net.calls.find((c) => c.name === "recover");
    check("a reset link is asked for, usable in any browser", !!ask && ask.search.includes("reset") && !ask.body.code_challenge, JSON.stringify(ask));
    await v.page.goto("about:blank");
    await v.page.goto(`${ORIGIN}/?reset=1#access_token=${session.access_token}&refresh_token=r&token_type=bearer&expires_in=3600&type=recovery`);
    await v.page.getByRole("heading", { name: "Choose a new password" }).waitFor();
    await v.page.waitForTimeout(400); await shot(v.page, "new-password");
    await v.page.getByLabel("New password").fill("long-enough-1");
    await v.page.getByRole("button", { name: "Save and go on" }).click();
    await v.page.locator(".su, [data-app-header]").first().waitFor();
    check("the new password is saved and the app opens", v.net.calls.some((c) => c.name === "user" && c.method === "PUT" && c.body.password) && !v.page.url().includes("reset"), v.page.url());
    check("forgot: no errors", !v.errors.length, v.errors.join(" | "));
    await v.ctx.close();
    const old = await visit();
    await old.page.goto(`${ORIGIN}/?reset=1#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid`);
    await old.page.getByRole("button", { name: "Send me the link" }).waitFor();
    check("an old link offers a new one", true);
    await old.ctx.close();
  },
  async free() {
    const v = await visit({ signedIn: true });
    await v.page.goto(ORIGIN + "/");
    await v.page.getByText("Your first 20 questions are free.").waitFor();
    check("signed in: the front page never shows", !(await v.page.locator("#front").isVisible()));
    await v.page.waitForTimeout(600); await shot(v.page, "free-start");
    await v.page.getByRole("button", { name: "Wake me up" }).click();
    await v.page.getByText("What shall we read?").waitFor();
    await v.page.waitForTimeout(600); await shot(v.page, "free-book");
    await v.page.getByRole("button", { name: "Just chat" }).click();
    await v.page.getByText("20 free questions left").waitFor();
    await v.page.getByRole("button", { name: "Teach me one fun fact." }).click();
    await v.page.getByText("so he let her go").first().waitFor();
    await v.page.getByText("19 free questions left").waitFor();
    check("two taps to a first answer, no second sign-in", !v.net.calls.some((c) => /openrouter/.test(c.path)));
    await shot(v.page, "free-chat");
    const saved = v.net.settings[0]?.selected_model;
    check("the choice is remembered", saved === "starter:Bookworm", String(saved));
    v.net.left = 0;
    await v.page.reload(); await v.page.waitForTimeout(1500);
    const box = v.page.getByLabel("Message Bookworm");
    await box.fill("One more please"); await box.press("Enter");
    await v.page.getByText("You asked all your free questions!").waitFor();
    await v.page.waitForTimeout(500); await shot(v.page, "free-spent");
    check("used up: the way on, and the words are kept", (await box.inputValue()) === "One more please", await box.inputValue());
    check("free: no errors", !v.errors.length, v.errors.join(" | "));
    await v.ctx.close();
    const none = await visit({ signedIn: true, net: { free: false } });
    await none.page.goto(ORIGIN + "/");
    await none.page.getByText("You can start for free.").waitFor();
    check("before the database has them, the old way in is offered", await none.page.getByRole("button", { name: "Wake me up" }).isVisible());
    await none.ctx.close();
  },
  async pages() {
    const v = await visit({ size: [390, 844] });
    for (const f of ["privacy", "contact", "delete-account"]) {
      await v.page.goto(`${ORIGIN}/${f}.html`);
      await v.page.waitForTimeout(150); await shot(v.page, f, true);
      check(`${f}: fits`, !(await scrollsSideways(v.page)));
    }
    await v.page.goto(ORIGIN + "/contact.html");
    await v.page.getByLabel("Your email").fill("me@example.com"); await v.page.getByLabel("Your message").fill("Hello there");
    v.net.contactFails = true; await v.page.getByRole("button", { name: "Send" }).click();
    await v.page.getByText("Please check your email address.").waitFor();
    v.net.contactFails = false; await v.page.getByRole("button", { name: "Send" }).click();
    await v.page.getByText("Sent. Thank you.").waitFor();
    check("contact sends, and says why when it can't", v.net.calls.filter((c) => c.name === "send_contact_message").length === 2);
    check("pages: no errors", !v.errors.length, v.errors.join(" | "));
    await v.ctx.close();
  },
  async leave() {
    const v = await visit({ signedIn: true, net: { settings: [{ user_id: UID, selected_model: "x/y", openrouter_api_key: "sk-or-v1-x", saved_models: ["x/y"] }], noDelete: true } });
    await v.ctx.addInitScript(() => localStorage.setItem("setup_wizard_done", "1"));
    await v.page.goto(ORIGIN + "/");
    await v.page.getByRole("button", { name: "Settings", exact: true }).click();
    await v.page.getByRole("button", { name: /^Account/ }).first().click();
    const del = v.page.getByRole("button", { name: "Delete", exact: true });
    await del.scrollIntoViewIfNeeded(); await v.page.waitForTimeout(300); await shot(v.page, "settings-account");
    await del.click();
    await v.page.getByLabel("Type delete to go on").fill("delete");
    await v.page.getByRole("button", { name: "Delete everything" }).click();
    await v.page.getByText("cancel your monthly plan").waitFor();
    check("a running plan stops it before any file is touched", !v.net.calls.some((c) => c.path.includes("/storage/") && c.method === "DELETE"));
    await shot(v.page, "delete-refused");
    v.net.noDelete = false;
    await v.page.getByRole("button", { name: "Delete everything" }).click();
    await v.page.locator("#front h1").waitFor();
    const del1 = v.net.calls.findIndex((c) => c.path.includes("/storage/") && c.method === "DELETE");
    const last = v.net.calls.findLastIndex((c) => c.name === "delete_my_account" && c.body._check === false);
    check("files go first, then the account, then the front page", del1 >= 0 && last > del1, `${del1} ${last}`);
    check("nothing is left on the device", (await v.page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("sb-")).length)) === 0);
    await v.ctx.close();
  },
};
const only = process.env.ONLY?.split(",");
await Promise.all(Object.entries(jobs).filter(([n]) => !only || only.includes(n)).map(([n, f]) => f().catch((e) => { console.log("FAIL", n, "stopped:", e.message.split("\n").slice(0, 4).join(" "), e.stack.split("\n").find((l) => l.includes("look.mjs"))); problems.push(n); })));
await browser.close(); server.close();
console.log(problems.length ? `${problems.length} PROBLEMS` : "all good");
process.exit(problems.length ? 1 : 0);
