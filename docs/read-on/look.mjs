// "Continue my book", the two questions after a chapter, and the simple
// library, in the real app against a stand-in backend. The microphone and the
// voice are scripted; the PDF, the reader and everything between are real.
// Build first. About 40 seconds.   node docs/read-on/look.mjs [picture folder]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`)("playwright-core");
const { jsPDF } = createRequire(import.meta.url)("jspdf");
const OUT = process.argv[2] || "/tmp/read-on-shots", DIST = path.resolve("dist");
fs.mkdirSync(OUT, { recursive: true });
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2", ".wasm": "application/wasm", ".svg": "image/svg+xml" };
const server = http.createServer((q, r) => {
  const f = path.join(DIST, path.normalize(decodeURIComponent(new URL(q.url, "http://x").pathname)));
  const file = f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(DIST, "index.html");
  r.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  fs.createReadStream(file).pipe(r);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const problems = [];
const check = (name, ok, more = "") => { console.log(ok ? "ok  " : "FAIL", name, ok ? "" : more); if (!ok) problems.push(name); };

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, UID = uuid(1), BOOK = uuid(101);
const PAGES = ["A lion lay asleep in the shade. A little mouse woke him.", "He laughed and let her go. Later she cut the net.", "A thirsty crow found a jug with little water.", "She dropped in stones until the water came up."];
const doc = new jsPDF({ unit: "pt", format: [400, 560] });
PAGES.forEach((t, i) => { if (i) doc.addPage(); doc.setFontSize(18); doc.text(doc.splitTextToSize(t, 320), 40, 80); });
const PDF = Buffer.from(doc.output("arraybuffer"));
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
const book = (id, title, i) => ({ id, user_id: UID, title, file_name: `${title}.pdf`, page_count: 4, cover_image_url: null, created_at: ago(i), category: null, tags: [], summary: null, deleted_at: null });
const chapter = (n, name, a, b) => ({ id: uuid(1000 + n), book_id: BOOK, user_id: UID, name, start_page: a, end_page: b, gist: null, text_content: `${PAGES[a - 1]} ${PAGES[b - 1]} `.repeat(20), created_at: ago(1) });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: ago(9) };
const session = { access_token: `${b64({ alg: "HS256" })}.${b64({ sub: UID, exp: 4e9, role: "authenticated" })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };

const FAKE = ([s, extra]) => {
  if (!location.protocol.startsWith("http") || window.name === "seeded") return;
  window.name = "seeded";
  localStorage.setItem("sb-ktzaysdkdkocqhewwtnn-auth-token", s);
  localStorage.setItem("setup_wizard_done", "1");
  for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
};
const VOICE = () => {
  window.__said = []; window.__open = null; window.__heardSelf = 0;
  window.SpeechRecognition = window.webkitSpeechRecognition = class {
    start() { setTimeout(() => { if (this.dead) return; window.__open = this; this.onstart?.(); }, 20); }
    stop() { this.dead = true; if (window.__open === this) window.__open = null; this.onend?.(); }
    abort() { this.dead = true; if (window.__open === this) window.__open = null; }
  };
  window.__say = (t) => window.__open.onresult({ results: [Object.assign([{ transcript: t, confidence: 0.9 }], { isFinal: true })] });
  let now = null;
  const synth = { speaking: false, pending: false, paused: false, getVoices: () => [{ name: "x", lang: "en-US", default: true }], addEventListener() {}, removeEventListener() {}, pause() {}, resume() {},
    cancel() { now = null; this.speaking = false; },
    speak(u) { now = u; this.speaking = true; window.__said.push(u.text); setTimeout(() => u.onstart?.({}), 10); const w = setInterval(() => { if (window.__open) window.__heardSelf++; }, 20); setTimeout(() => { clearInterval(w); if (now !== u) return; this.speaking = false; u.onend?.({}); }, 400); } };
  Object.defineProperty(window, "speechSynthesis", { value: synth });
};

async function open(name, { size = [956, 506], books = [book(BOOK, "Three Tiny Tales", 1)], shelves = [], extra = {}, tables = {}, app = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width: size[0], height: size[1] }, hasTouch: size[0] < 500, reducedMotion: "reduce" });
  await ctx.addInitScript(FAKE, [JSON.stringify(session), extra]);
  if (app) await ctx.addInitScript((info) => {
    const p = window.BookwormNative = { onmessage: null, postMessage(s) { if (JSON.parse(s).type === "hello") setTimeout(() => p.onmessage?.({ data: JSON.stringify({ type: "info", ...info }) }), 20); } };
  }, app);
  else await ctx.addInitScript(VOICE);
  const MODEL = "google/gemini-3.5-flash";
  const db = { user_settings: [{ user_id: UID, openrouter_api_key: "sk-or-v1-test", selected_model: MODEL, saved_models: [MODEL] }], books, chapters: [chapter(1, "The Lion", 1, 2), chapter(2, "The Crow", 3, 4)], book_folders: shelves, recall_questions: [], ...tables };
  const asked = [];
  await ctx.route(/^https:\/\/(?!fonts\.)/, (r) => {
    const q = r.request(), u = new URL(q.url());
    const send = (status, body, type = "application/json") => r.fulfill({ status, contentType: type, headers: { ...cors, "content-range": "0-0/0" }, body: typeof body === "string" || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
    if (q.method() === "OPTIONS") return send(200, {});
    if (u.hostname === "openrouter.ai") {
      if (!u.pathname.endsWith("/chat/completions")) return send(200, { data: [] });
      const b = q.postDataJSON(), sys = JSON.stringify(b.messages[0]), said = b.messages.at(-1).content;
      asked.push(sys.includes("You write 2") ? "make" : sys.includes("Someone answers") ? "judge" : "chat");
      if (asked.at(-1) === "chat") return send(200, `data: ${JSON.stringify({ choices: [{ delta: { content: "Aesop told it." } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`, "text/event-stream");
      const content = asked.at(-1) === "make"
        ? JSON.stringify({ questions: [{ q: "Why did the lion let the mouse go?", a: "He was amused.", quote: "He laughed and let her go" }, { q: "How did the mouse pay him back?", a: "She cut the net.", quote: "Later she cut the net" }] })
        : JSON.stringify(/laugh|funny|net/.test(String(said).split("<said>")[1]) ? { right: true, say: "Yes, that's it." } : { right: false, say: "She cut the net that held him." });
      return send(200, { choices: [{ message: { content }, finish_reason: "stop" }] });
    }
    if (!u.hostname.endsWith("supabase.co")) return r.abort();
    if (u.pathname.includes("/auth/")) return send(200, u.pathname.endsWith("/user") ? user : session);
    if (u.pathname.includes("/storage/")) return u.pathname.endsWith(".pdf") ? send(200, PDF, "application/pdf") : send(200, []);
    if (u.pathname.endsWith("/send_contact_message")) { (db.reports ??= []).push(q.postDataJSON()); return send(200, "null"); }
    if (u.pathname.includes("/rpc/")) return send(200, u.pathname.endsWith("my_entitlements") ? [{ is_admin: false, plan: "free", is_pro: false }] : u.pathname.endsWith("is_admin") ? false : []);
    if (!u.pathname.includes("/rest/")) return send(200, {});
    const table = (db[u.pathname.split("/").pop()] ??= []), one = /pgrst\.object/.test(q.headers().accept || "");
    if (q.method() === "GET" || q.method() === "HEAD") {
      const id = /^eq\.(.+)/.exec(u.searchParams.get("id") || "")?.[1];
      const rows = table.filter((x) => !id || x.id === id);
      return one ? (rows[0] ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "no rows" })) : send(200, rows);
    }
    if (q.method() === "POST") { const rows = [q.postDataJSON()].flat(); for (const x of rows) { const at = table.findIndex((y) => (x.id ? y.id === x.id : u.searchParams.has("on_conflict"))); if (at >= 0) table[at] = { ...table[at], ...x }; else table.push(x); } return send(201, one ? rows[0] : rows); }
    return send(200, one ? {} : []);
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  let loads = 0;
  page.on("load", () => { if (++loads > 1) errors.push("the page reloaded by itself"); });
  await page.goto(`${ORIGIN}/`);
  await page.locator("[data-mobile-nav]").waitFor({ timeout: 25_000 });
  const said = () => page.evaluate(() => window.__said);
  const heard = async (t, ms = 9000) => { await page.waitForFunction((x) => window.__said.some((s) => s.includes(x)), t, { timeout: ms }).catch(async () => { throw new Error(`never said "${t}". Said: ${JSON.stringify((await said()).slice(-8))}`); }); };
  const say = async (t) => { await page.waitForFunction(() => window.__open, null, { timeout: 12_000 }); await page.waitForTimeout(80); await page.evaluate((x) => { window.__said = []; window.__say(x); }, t); };
  return { ctx, page, db, asked, errors, said, heard, say, dock: (n) => page.locator("[data-mobile-nav]").getByRole("button", { name: n }).click(), shot: (n) => page.screenshot({ path: `${OUT}/${n}.png` }), end: async () => { check(`${name}: no errors`, !errors.length, errors.join(" | ")); await ctx.close(); } };
}
const wide = (page) => page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);

const jobs = {
  // The Play Store version (docs/play-store/README.md).
  async store() {
    const v = await open("store", { size: [390, 800], app: { version: "1.0.0", wake: true, wakeBackground: true, wakeOn: true, wakeBackgroundOn: true, phone: [], programs: false, updates: false, store: true } });
    await v.dock("Chat");
    const box = v.page.getByLabel("Message Bookworm");
    await box.fill("who wrote it?"); await box.press("Enter");
    await v.page.getByText("Aesop told it.").first().waitFor();
    const flag = v.page.getByRole("button", { name: "Report this reply" }).last();
    await flag.waitFor();
    const [a, b] = [await flag.boundingBox(), await v.page.getByRole("button", { name: "Copy text" }).last().boundingBox()];
    check("Report sits beside Copy, not on it", a.x + a.width <= b.x && a.x >= 0, JSON.stringify([a, b]));
    await v.shot("report-button");
    await flag.click();
    await v.page.getByLabel(/What is wrong/).fill("Rude");
    await v.shot("report");
    await v.page.getByRole("button", { name: "Send report" }).click();
    await v.page.getByText("Reported. Thank you.").waitFor();
    check("the report holds the reply and the reason", /Rude[\s\S]*Aesop told it/.test(v.db.reports?.[0]?._message ?? ""), JSON.stringify(v.db.reports));
    await v.page.getByRole("button", { name: /^(Open )?settings$/i }).first().click();
    await v.page.getByRole("button", { name: "Voice", exact: true }).click();
    await v.page.getByText("App updates").waitFor();
    const voice = await v.page.locator("body").innerText();
    await v.shot("settings-voice");
    check("updates come from the Play Store", voice.includes("New versions come from the Play Store") && !/Get it|Check now/.test(voice), voice.slice(0, 300));
    check("nothing offers phone control or the assistant role", !/assistant app|other apps|Phone programs/i.test(voice), voice);
    await v.end();
  },
  async voice() {
    const v = await open("voice", { extra: { [`cc_reader_page_${BOOK}`]: "1" } });
    const box = v.page.getByLabel("Message Bookworm");
    await box.fill("hands free mode"); await box.press("Enter");
    await v.heard("Hands-free is on");
    await v.say("continue my book");
    await v.heard("Three Tiny Tales, page 1.");
    await v.heard("A lion lay asleep", 15_000);
    check("“continue my book” opens it and reads aloud", await v.page.getByRole("button", { name: "Stop listening" }).isVisible());
    await v.heard("Want two quick questions?", 15_000);
    check("the book waits for the answer", !(await v.said()).some((s) => s.includes("thirsty crow")), JSON.stringify(await v.said()));
    await v.shot("offer-wide");
    await v.say("yes please");
    await v.heard("Why did the lion let the mouse go?");
    await v.shot("question-wide");
    await v.say("because he was laughing at her");
    await v.heard("Yes, that's it.");
    await v.heard("How did the mouse pay him back?");
    await v.say("I have forgotten all about that part");
    await v.heard("I will ask you again tomorrow.", 12_000);
    await v.heard("A thirsty crow", 15_000);
    check("two answered out loud, then the book reads on from the next page", true);
    await v.page.waitForTimeout(300);
    const kept = v.db.recall_questions;
    check("only the missed one is kept, for tomorrow", kept.length === 1 && kept[0].question.includes("pay him back") && kept[0].due_on > new Date().toLocaleDateString("en-CA"), JSON.stringify(kept));
    await v.heard("Want two quick questions?", 15_000);
    await v.say("who wrote this story");
    await v.heard("Aesop told it.", 12_000);
    check("something else is still answered by Chat", (await v.page.getByLabel("Questions about the chapter").count()) === 0);
    check("the microphone never heard the app", (await v.page.evaluate(() => window.__heardSelf)) === 0);
    await v.end();
  },
  async touch() {
    const due = { id: uuid(900), book_id: BOOK, user_id: UID, chapter: "The Lion", page: 1, question: "Who woke the lion?", answer: "A mouse.", quote: "A little mouse woke him", due_on: "2020-01-01", streak: 0, updated_at: "2020-01-01T00:00:00Z" };
    const v = await open("touch", { size: [390, 800], tables: { recall_questions: [due] } });
    await v.dock("Library");
    await v.page.getByRole("button", { name: "Read to me" }).click();
    await v.heard("A lion lay asleep", 15_000);
    const hint = v.page.getByRole("button", { name: "Got it" });
    if (await hint.isVisible()) await hint.click();
    const card = v.page.getByLabel("Questions about the chapter");
    await card.getByRole("button", { name: "Yes" }).click({ timeout: 15_000 });
    await card.getByText("Who woke the lion?").waitFor();
    check("one from last time comes first", await card.getByText("From last time").isVisible());
    await v.shot("question-phone");
    await card.getByPlaceholder("What do you remember?").fill("the net, I think"); await card.getByRole("button", { name: "Check" }).click();
    await card.getByText("Yes, that's it.").waitFor();
    await v.shot("told-phone");
    await card.getByRole("button", { name: "Next question" }).click();
    await card.getByRole("button", { name: "I don't know" }).click();
    await card.getByText("He was amused.").waitFor();
    await card.getByRole("button", { name: "See the page" }).click();
    await card.getByRole("button", { name: "Next question" }).click();
    await card.getByRole("button", { name: "I don't know" }).click();
    await card.getByRole("button", { name: "Finish" }).click();
    await v.shot("done-phone");
    await v.page.evaluate(() => { window.__said = []; });
    await card.getByRole("button", { name: "Read on" }).click();
    await card.waitFor({ state: "detached" });
    await v.heard("A thirsty crow", 12_000);
    check("the book reads on after the card, from where it was", !(await v.said()).some((s) => s.includes("He laughed")));
    await v.end();
  },
  async library() {
    const more = ["Walden", "Meditations", "Thinking, Fast and Slow", "Deep Work"].map((t, i) => book(uuid(110 + i), t, 3 + i));
    for (const [n, size] of [["wide", [956, 506]], ["phone", [390, 844]], ["small", [320, 568]], ["half", [476, 506]]]) {
      const v = await open(`library ${n}`, { size, books: [book(BOOK, "Three Tiny Tales", 1), ...more], extra: { [`cc_reader_page_${uuid(110)}`]: "3" } });
      await v.dock("Library");
      await v.page.getByText("Keep reading").waitFor();
      await v.page.waitForTimeout(300); await v.shot(`library-${n}`);
      check(`library ${n}: the book they are in, and nothing sideways`, (await v.page.locator("#keep-reading + p").textContent()) === "Walden" && !(await wide(v.page)));
      if (n === "wide") {
        await v.page.getByRole("button", { name: "Show shelves, sorting and more" }).click();
        await v.page.getByRole("button", { name: "New shelf" }).first().waitFor();
        await v.page.getByRole("button", { name: "More library actions" }).click();
        await v.page.getByRole("menuitem", { name: /Simple library/ }).click();
        await v.page.getByText("Keep reading").waitFor();
        check("the full library is one tap away, and so is the way back", true);
        await v.page.getByRole("button", { name: "Ask this book" }).click();
        await v.page.getByLabel("Message Bookworm").waitFor();
        check("“Ask this book” goes to Chat", true);
      }
      await v.end();
    }
    const old = await open("library with shelves", { shelves: [{ id: uuid(600), user_id: UID, name: "Philosophy", created_at: ago(1), position: 0 }] });
    await old.dock("Library");
    await old.page.getByRole("button", { name: "More library actions" }).waitFor();
    check("someone with a shelf keeps the full library", (await old.page.getByText("Show shelves, sorting and more").count()) === 0);
    await old.end();
  },
};
const only = process.env.ONLY?.split(",");
await Promise.all(Object.entries(jobs).filter(([n]) => !only || only.includes(n)).map(([n, f]) => f().catch(async (e) => {
  console.log("FAIL", n, "stopped:", e.message.split("\n").slice(0, 4).join(" "), e.stack.split("\n").find((l) => l.includes("look.mjs:")));
  problems.push(n);
  for (const c of browser.contexts()) for (const p of c.pages()) await p.screenshot({ path: `${OUT}/stopped-${n}-${browser.contexts().indexOf(c)}.png` }).catch(() => {});
})));
await browser.close(); server.close();
console.log(problems.length ? `${problems.length} PROBLEMS` : "all good");
process.exit(problems.length ? 1 : 0);
