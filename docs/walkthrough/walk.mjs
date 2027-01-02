// The whole walkthrough, signed in, in a real browser: a new account signs in
// to a stand-in OpenRouter through the real pop-up, taps a brain (the first
// free model is busy, so the next one has to take over), taps the sample
// story, and asks a ready-made question. Every request is answered here;
// nothing leaves the machine except OpenRouter's public model list, once.
// Runs on the built app: npx vite build first.
//   node docs/walkthrough/walk.mjs   (OUT=dir PORT=8102 THEMES=aurora,…)
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`)("playwright-core");

const OUT = process.env.OUT || "/tmp/walkthrough-shots", PORT = Number(process.env.PORT || 8102), ORIGIN = process.env.ORIGIN || `http://localhost:${PORT}`; // ORIGIN=https://… checks a deployed copy, still with stand-in accounts and models
fs.mkdirSync(OUT, { recursive: true });
let vite = null;
try { await fetch(ORIGIN); } catch {
  vite = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });
  for (let i = 0; i < 80; i++) { try { await fetch(ORIGIN); break; } catch { await new Promise((r) => setTimeout(r, 300)); } }
}
const live = await (await fetch("https://openrouter.ai/api/v1/models?sort=top-weekly")).text();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM || "/usr/bin/chromium", args: ["--enable-unsafe-swiftshader"] });
const themes = (process.env.THEMES || "bookworm-studio,aurora,dexters-lab,fruit-stripe,desolate-lab,scriptorium").split(",");
const SIZES = [["wide", 956, 506], ["half", 476, 506], ["phone", 390, 800], ["small", 320, 568]];
const problems = [];
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
const UID = "00000000-0000-4000-8000-000000000001";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const session = { access_token: `${b64({ alg: "HS256" })}.${b64({ sub: UID, exp: 4e9, role: "authenticated" })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user: { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-12-25T00:00:00Z" } };

/** A new signed-in account in `theme`, with its own little database. */
async function visit(name, theme, { settings = [], books = [], balance = 0, seen = false, starter = null, viewport = { width: 956, height: 506 } } = {}) {
  const ctx = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await ctx.addInitScript(([t, s, done, host]) => {
    if (location.hostname !== host) return;
    localStorage.setItem("cc-theme", t);
    localStorage.setItem("sb-ktzaysdkdkocqhewwtnn-auth-token", s);
    if (done) localStorage.setItem("setup_wizard_done", "1");
    window.__said = [];
    if (window.speechSynthesis) {
      window.speechSynthesis.getVoices = () => [{ name: "Test", lang: "en-US", default: true }];
      window.speechSynthesis.speak = (u) => { window.__said.push(u.text); };
    }
  }, [theme, JSON.stringify(session), seen, new URL(ORIGIN).hostname]);
  const db = { user_settings: settings, books, chapters: [] };
  const net = { asked: [], balance, busy: 1, denied: 0 };
  await ctx.route(/supabase\.co\//, (r) => {
    const q = r.request(), u = new URL(q.url());
    const send = (status, body) => r.fulfill({ status, contentType: "application/json", headers: { ...cors, "content-range": "0-0/0" }, body: JSON.stringify(body) });
    if (q.method() === "OPTIONS") return send(200, {});
    const one = /pgrst\.object/.test(q.headers().accept || "");
    if (u.pathname.includes("/auth/")) return send(200, u.pathname.endsWith("/user") ? session.user : session);
    if (u.pathname.endsWith("/rpc/starter_status") && starter) return send(200, [starter]);
    if (u.pathname.endsWith("/functions/v1/starter-chat")) {
      const b = q.postDataJSON();
      net.asked.push({ model: "house", all: JSON.stringify(b.messages) });
      if (!b.stream) return send(200, { choices: [{ message: { content: "Hi! Let's read!" }, finish_reason: "stop" }] });
      return r.fulfill({ status: 200, contentType: "text/event-stream", headers: cors, body: `data: ${JSON.stringify({ choices: [{ delta: { content: "Because she said she would help him one day." } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n` });
    }
    if (u.pathname.includes("/rpc/")) return send(200, u.pathname.endsWith("my_entitlements") ? [{ is_admin: false, plan: "free", is_pro: false }] : u.pathname.endsWith("is_admin") ? false : []);
    if (!u.pathname.includes("/rest/")) return send(200, {});
    const table = (db[u.pathname.split("/").pop()] ??= []);
    if (q.method() === "GET" || q.method() === "HEAD") {
      const id = /^eq\.(.+)/.exec(u.searchParams.get("id") || "")?.[1];
      const name = u.searchParams.get("file_name");
      const rows = table.filter((x) => (!id || x.id === id) && !name);
      return one ? (rows[0] ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "no rows" })) : send(200, rows);
    }
    if (q.method() === "POST") {
      const rows = [q.postDataJSON()].flat().map((x) => ({ created_at: new Date().toISOString(), ...x }));
      for (const x of rows) { const at = table.findIndex((y) => (x.id ? y.id === x.id : u.searchParams.has("on_conflict"))); if (at >= 0) table[at] = { ...table[at], ...x }; else table.push(x); }
      return send(201, one ? rows[0] : rows);
    }
    return send(200, one ? {} : []);
  });
  await ctx.route("https://openrouter.ai/**", (r) => {
    const q = r.request(), u = new URL(q.url());
    const send = (status, body, type = "application/json") => r.fulfill({ status, contentType: type, headers: cors, body: typeof body === "string" ? body : JSON.stringify(body) });
    if (q.method() === "OPTIONS") return send(200, {});
    if (u.pathname === "/auth") return r.fulfill({ status: 302, headers: { location: `${u.searchParams.get("callback_url")}?code=good&state=${u.searchParams.get("state")}` } });
    if (u.pathname.endsWith("/auth/keys")) return send(200, { key: "sk-or-v1-test" });
    if (u.pathname.endsWith("/models")) return send(200, live);
    if (u.pathname.endsWith("/credits")) return send(200, { data: { total_credits: net.balance, total_usage: 0 } });
    if (u.pathname.endsWith("/key")) return send(200, { data: { usage: 0 } });
    if (u.pathname.endsWith("/chat/completions")) {
      const b = q.postDataJSON();
      net.asked.push({ model: b.model, text: JSON.stringify(b.messages.at(-1)), all: JSON.stringify(b.messages) });
      if (net.denied > 0) { net.denied--; return send(401, { error: { message: "User not found", code: 401 } }); }
      if (net.busy > 0) { net.busy--; return send(429, { error: { message: "busy", code: 429 } }); }
      if (!b.stream) return new Promise((done) => setTimeout(() => done(send(200, { choices: [{ message: { content: "Hi! I just woke up and I want to read!" }, finish_reason: "stop" }] })), 900));
      const part = (x) => `data: ${JSON.stringify({ choices: [x] })}\n\n`;
      return send(200, part({ delta: { content: "Because she said she would help him one day." } }) + part({ delta: {}, finish_reason: "stop" }) + "data: [DONE]\n\n", "text/event-stream");
    }
    return send(200, { data: [] });
  });
  const page = await ctx.newPage();
  if (process.env.LOG) page.on("console", (m) => /error|warn/.test(m.type()) && console.log(name, m.text().slice(0, 300)));
  page.on("pageerror", (e) => problems.push(`${name}: ${e.message.slice(0, 200)}`));
  return { ctx, page, db, net, check: (ok, what) => { if (!ok) problems.push(`${name}: ${what}`); } };
}

/** At every size: nothing sideways, nothing cut off, nothing too small to tap. */
async function look(page, theme, step, check) {
  for (const [size, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(size === "wide" ? 650 : 150);
    const bad = await page.evaluate(() => {
      const d = document.querySelector(".su"), out = [];
      if (!d) return ["no walkthrough on screen"];
      const r = d.getBoundingClientRect(), body = d.querySelector(".su-body");
      if (r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight) out.push("the box leaves the window");
      if (d.scrollWidth > d.clientWidth + 1 || body.scrollWidth > body.clientWidth + 1) out.push("sideways overflow");
      for (const b of d.querySelectorAll("button, summary, a")) {
        const q = b.getBoundingClientRect();
        if (!q.width || b.closest("details:not([open]) > :not(summary)") || b.tagName === "A" || b.querySelector(".sr-only")) continue;
        if (q.height < 43 || q.width < 43) out.push(`small target: ${b.textContent.trim().slice(0, 20)} ${Math.round(q.width)}x${Math.round(q.height)}`);
        const words = document.createRange(); words.selectNodeContents(b);
        if (!b.matches(".su-listen") && words.getBoundingClientRect().right > q.right + 1) out.push(`cut off: ${b.textContent.trim().slice(0, 20)}`);
      }
      const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number), lum = ([r, g, b]) => [r, g, b].map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [0.2126, 0.7152, 0.0722][i], 0);
      const under = (e) => { for (; e; e = e.parentElement) { const c = rgb(getComputedStyle(e).backgroundColor); if (c.length === 3 || c[3] > 0.95) return c; } return [0, 0, 0]; };
      for (const e of d.querySelectorAll(".su-title, .su-text, .su-hello, .su-hello small, .su-choice-words b, .su-choice-words em, .su-choice-words > span, .su-choice-words small, .su-foot span, .mp-link, .su-other summary")) {
        const [x, y] = [lum(rgb(getComputedStyle(e).color)), lum(under(e))].sort((a, b) => b - a), k = (x + 0.05) / (y + 0.05);
        if (k < 4.5) out.push(`contrast ${k.toFixed(1)}: ${e.className || e.tagName}`);
      }
      const main = [...d.querySelectorAll(".su-main .mp-cta, .su-main .su-choice")].at(0)?.getBoundingClientRect();
      if (main && main.bottom > body.getBoundingClientRect().bottom + 1) out.push("the main button is below the fold");
      return out;
    });
    for (const b of bad) check(false, `${step} ${size}: ${b}`);
    if (size === "wide" || size === "phone") await page.screenshot({ path: `${OUT}/${theme}-${step}-${size}.png` });
    else if (theme === themes[0]) await page.screenshot({ path: `${OUT}/${theme}-${step}-${size}.png` });
  }
  await page.setViewportSize({ width: 956, height: 506 });
}

async function newReader(theme) {
  const { ctx, page, db, net, check } = await visit(theme, theme);
  try {
    await page.goto(`${ORIGIN}/`);
    const advanced = page.locator(".su-choice", { hasText: "Advanced" });
    await advanced.waitFor({ timeout: 40000 });
    check((await page.locator(".su-choice").count()) === 2, "not two ways to start");
    await look(page, theme, "0-start", check);
    await page.getByRole("button", { name: "Read to me" }).click();
    await page.waitForFunction(() => window.__said.some((t) => t.includes("I'm Bookworm") && t.includes("Simple")), null, { timeout: 3000 }).catch(() => check(false, "it did not read the screen out"));
    await advanced.click();
    const start = page.getByRole("button", { name: "Wake me up" });
    await start.waitFor({ timeout: 10000 });
    check((await page.locator(".mp-chip-name").textContent().catch(() => "Choose a model")) === "Choose a model", "a model is chosen before anyone chose");
    await look(page, theme, "1-hello", check);
    await start.click();
    await page.locator(".su-choice").first().waitFor({ timeout: 10000 });
    check(await page.evaluate(() => window.__said.some((t) => t.includes("Pick my brain"))), "reading did not carry on to the next screen");
    check((await page.locator(".su-choice").count()) === 3, "not three choices");
    check((await page.locator(".su-choice[data-badge]").textContent()).includes("Free"), "the first pick with no money is not Free");
    await look(page, theme, "2-brain", check);
    await page.locator(".su-choice", { hasText: "Free" }).click();
    await page.getByText("Waking up…").first().waitFor({ timeout: 3000 });
    await page.screenshot({ path: `${OUT}/${theme}-3-waking-wide.png` });
    await page.locator(".su-hello").waitFor({ timeout: 10000 });
    check(net.asked.length === 2 && net.asked[0].model !== net.asked[1].model, "a busy free model was not swapped for the next");
    await page.screenshot({ path: `${OUT}/${theme}-4-party-wide.png` });
    await page.waitForTimeout(900);
    await look(page, theme, "4-book", check);
    const saved = () => db.user_settings.at(-1) ?? {};
    check(saved().selected_model === net.asked[1].model, `saved ${saved().selected_model}, not the one that said hello`);
    await page.locator(".su-choice", { hasText: "A tiny story" }).click();
    await page.locator(".su-starters").waitFor({ timeout: 15000 });
    check(db.books.length === 1 && db.chapters.length >= 3, `sample saved ${db.books.length} books, ${db.chapters.length} chapters`);
    await page.waitForTimeout(1200);
    check((await page.locator(".cc-coach").count()) === 0, "a tour covers the questions");
    for (const [size, width, height] of [SIZES[0], SIZES[2]]) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${OUT}/${theme}-5-ask-${size}.png` });
    }
    await page.locator(".su-starters .su-choice").first().click();
    await page.getByText("Because she said she would help him one day.").first().waitFor({ timeout: 15000 });
    check(net.asked.at(-1).all.includes("Even a small friend"), "the story's text did not go with the question");
    check((await page.locator(".su-starters").count()) === 0, "the questions stayed after one was asked");
    await page.screenshot({ path: `${OUT}/${theme}-6-answer-phone.png` });
  } catch (e) { problems.push(`${theme}: ${e.message.split("\n").slice(0, 4).join(" ")}`); await page.screenshot({ path: `${OUT}/${theme}-failed.png` }).catch(() => {}); }
  await ctx.close();
}

/** Simple: no key, no sign-in, no model. Two taps and a question. */
async function simpleReader() {
  const { ctx, page, db, net, check } = await visit("simple", themes[0], { viewport: { width: 390, height: 800 }, starter: { is_open: true, questions_left: 30, questions_each: 30 } });
  try {
    await page.goto(`${ORIGIN}/`);
    await page.locator(".su-choice", { hasText: "Simple" }).click({ timeout: 40000 });
    await page.locator(".su-hello").waitFor({ timeout: 10000 });
    check((await page.locator(".su-path li").count()) === 2, "Simple shows the brain step");
    await page.screenshot({ path: `${OUT}/simple-book-phone.png` });
    await page.locator(".su-choice", { hasText: "A tiny story" }).click();
    await page.locator(".su-starters").waitFor({ timeout: 15000 });
    await page.locator(".su-starters .su-choice").first().click();
    await page.getByText("Because she said she would help him one day.").first().waitFor({ timeout: 15000 });
    check(net.asked.every((a) => a.model === "house"), "something else answered");
    check(db.user_settings.every((s) => !s.openrouter_api_key), "a key was saved");
    await page.screenshot({ path: `${OUT}/simple-answer-phone.png` });
  } catch (e) { problems.push(`simple: ${e.message.split("\n").slice(0, 4).join(" ")}`); await page.screenshot({ path: `${OUT}/simple-failed.png` }).catch(() => {}); }
  await ctx.close();
}

const oldBook = { id: "00000000-0000-4000-8000-000000000100", user_id: UID, title: "Walden", file_name: "w.pdf", page_count: 9, created_at: "2026-01-01T00:00:00Z", tags: [] };
const OLD = { user_id: UID, openrouter_api_key: "sk-or-v1-test", selected_model: "google/gemini-2.5-flash", saved_models: ["google/gemini-2.5-flash"] };

/** Had the app before: the dead default must ask, once, only when it matters. */
async function oldReader() {
  const { ctx, page, db, net, check } = await visit("old reader", themes[0], { settings: [{ ...OLD }], books: [oldBook], seen: true });
  net.busy = 0;
  try {
    await page.goto(`${ORIGIN}/`);
    const chip = page.locator(".mp-chip-name");
    const chat = page.getByRole("button", { name: /^Chat/ }).first();
    await chat.waitFor({ timeout: 40000 });
    await chat.click();
    await chip.waitFor();
    check((await chip.textContent()) === "Choose a model", `chip says ${await chip.textContent()}`);
    check((await page.locator(".su").count()) === 0, "someone with an account was walked through again");
    const box = page.locator('[data-tour="composer"] textarea, textarea').first();
    await box.fill("Who wrote this?");
    await box.press("Enter");
    await page.locator(".su-choice").first().waitFor({ timeout: 8000 });
    net.denied = 1; // a key that was taken back: sign in again, and stay there to do it
    await page.locator(".su-choice", { hasText: "Free" }).click();
    await page.getByText("Your sign-in did not work.").waitFor({ timeout: 5000 });
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "Wake me up" }).click({ timeout: 3000 });
    await page.locator(".su-choice", { hasText: "Smartest" }).click({ timeout: 8000 });
    await page.getByText("This one costs money.").waitFor({ timeout: 3000 });
    await page.screenshot({ path: `${OUT}/money-wide.png` });
    net.balance = 5; // paid, in the other window
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await page.locator(".su").waitFor({ state: "detached", timeout: 10000 });
    await page.waitForTimeout(900); // settings save after a short pause
    check((await box.inputValue()) === "Who wrote this?", "the question was lost");
    check(db.user_settings.at(-1).selected_model === net.asked.at(-1).model, "the choice was not saved");
    check((await chip.textContent()) !== "Choose a model", "the chip still asks");
    check(net.asked.length === 2, "asked more than once");
  } catch (e) { problems.push(`old reader: ${e.message.split("\n").slice(0, 4).join(" ")}`); await page.screenshot({ path: `${OUT}/old-failed.png` }).catch(() => {}); }
  await ctx.close();
}

/** Closed while the book goes in: it finishes, says so, and moves nobody. */
async function closedEarly() {
  const { ctx, page, db, check } = await visit("closed early", themes[0], { settings: [{ ...OLD, selected_model: "z-ai/glm-5.3:free" }], seen: true });
  try {
    await page.goto(`${ORIGIN}/`);
    const ring = page.getByRole("button", { name: "Settings" }).first();
    await ring.click({ timeout: 40000 });
    await page.getByRole("button", { name: "Account" }).first().click();
    await page.getByRole("button", { name: "Run", exact: true }).click();
    await page.locator('.su input[type="file"]').setInputFiles("docs/program-sandbox-reference.pdf");
    await page.keyboard.press("Escape");
    await page.getByText(/is ready\.$/).waitFor({ timeout: 20000 });
    check(db.books.length === 1, "the book was not kept");
    check((await page.locator(".su, .su-starters").count()) === 0, "it pulled them back in");
  } catch (e) { problems.push(`closed early: ${e.message.split("\n").slice(0, 4).join(" ")}`); await page.screenshot({ path: `${OUT}/closed-failed.png` }).catch(() => {}); }
  await ctx.close();
}

/** Their own PDF on a free account, after a reload half way. */
async function ownBook() {
  const { ctx, page, db, net, check } = await visit("own book", themes[0], { viewport: { width: 390, height: 800 } });
  net.busy = 0;
  try {
    await page.goto(`${ORIGIN}/`);
    await page.locator(".su-choice", { hasText: "Advanced" }).click({ timeout: 40000 });
    await page.getByRole("button", { name: "Wake me up" }).click({ timeout: 10000 });
    await page.locator(".su-choice").first().waitFor({ timeout: 10000 });
    await page.waitForTimeout(900); // the key's save
    await page.reload();
    await page.locator(".su-choice", { hasText: "Free" }).click({ timeout: 30000 });
    await page.locator(".su-hello").waitFor({ timeout: 10000 });
    const pdf = process.env.PDF || fs.readdirSync("docs", { recursive: true }).map(String).find((f) => f.endsWith(".pdf"));
    await page.locator('.su input[type="file"]').setInputFiles(process.env.PDF || `docs/${pdf}`);
    await page.getByText("I'm reading your book…").waitFor({ timeout: 5000 });
    await page.screenshot({ path: `${OUT}/reading-phone.png` });
    await page.locator(".su-starters").waitFor({ timeout: 30000 });
    check(db.chapters.length > 0 && db.chapters[0].text_content.length > 100, "no text for Chat to read");
    await page.screenshot({ path: `${OUT}/own-book-phone.png` });
  } catch (e) { problems.push(`own book: ${e.message.split("\n").slice(0, 4).join(" ")}`); await page.screenshot({ path: `${OUT}/own-failed.png` }).catch(() => {}); }
  await ctx.close();
}

const t0 = Date.now();
if (process.env.ONLY === "own") { await ownBook(); themes.length = 0; }
if (themes.length) await newReader(themes[0]);
await Promise.all([...themes.slice(1, 3).map(newReader), ...(themes.length ? [oldReader(), closedEarly(), simpleReader()] : [])]);
await Promise.all([...themes.slice(3).map(newReader), ...(themes.length ? [ownBook()] : [])]);
await browser.close();
if (vite) process.kill(-vite.pid);
const same = new Map(); // one line per problem, however many themes have it
for (const p of problems) { const [who, ...what] = p.split(": "); const k = what.join(": "); same.set(k, new Set(same.get(k)).add(who)); }
console.log(problems.length ? [...same].map(([k, who]) => `${k}  [${[...who].join(", ")}]`).join("\n") : "all checks passed", `(${Math.round((Date.now() - t0) / 1000)} s)`);
process.exit(problems.length ? 1 : 0);
