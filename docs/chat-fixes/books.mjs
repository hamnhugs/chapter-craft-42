// What Chat's model is really sent, for every way of loading a book. The real
// app, signed in, in a real browser; Supabase and the model are stand-ins and
// nothing leaves the machine except OpenRouter's public model list, once. Runs on the built app: npx vite build first.
//   PORT=8131 node docs/chat-fixes/books.mjs        (OUT=dir keeps the requests)
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`)("playwright-core");

const PORT = Number(process.env.PORT || 8131), ORIGIN = `http://localhost:${PORT}`, OUT = process.env.OUT;
if (OUT) fs.mkdirSync(OUT, { recursive: true });
const vite = spawn("npx", ["vite", "preview", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });
for (let i = 0; i < 80; i++) { try { await fetch(ORIGIN); break; } catch { await new Promise((r) => setTimeout(r, 300)); } }
const live = await (await fetch("https://openrouter.ai/api/v1/models?sort=top-weekly")).text();
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`, UID = id(1);
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-12-25T00:00:00Z" };
const session = { access_token: `${b64({ alg: "HS256" })}.${b64({ sub: UID, exp: 4e9, role: "authenticated" })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user };
const book = (n, title) => ({ id: id(n), user_id: UID, title, file_name: `${title}.pdf`, page_count: 30, created_at: "2026-01-01T00:00:00Z", tags: [], summary: null, source: null, deleted_at: null });
const WALDEN = book(100, "Walden"), DUNE = book(101, "Dune"), BARE = book(102, "Barebook");
const chapters = [WALDEN, DUNE].flatMap((b, i) => [1, 2].map((c) => ({ id: id(1000 + i * 10 + c), book_id: b.id, user_id: UID, name: `${b.title} part ${c}`, start_page: c, end_page: c + 1, gist: null, text_content: `SECRET ${b.title} TEXT ${c}.`, created_at: "2026-01-01T00:00:00Z" })));
const picked = (...b) => ({ shelfId: null, bookIds: b.map((x) => x.id), excludedIds: [] });

async function visit({ active, selection, sent, textFails = false, booksSlow = 0 }) {
  const ctx = await browser.newContext({ viewport: { width: 956, height: 506 } });
  await ctx.addInitScript(([s, uid, a, sel, last]) => {
    if (sessionStorage.seeded) return; sessionStorage.seeded = 1;
    localStorage.setItem("sb-ktzaysdkdkocqhewwtnn-auth-token", s);
    localStorage.setItem("setup_wizard_done", "1");
    if (a) localStorage.setItem(`cc_active_book_${uid}`, a);
    if (sel) localStorage.setItem(`bw_book_ctx_${uid}`, JSON.stringify(sel));
    if (last) localStorage.setItem(`bw_book_ctx_sent_${uid}`, JSON.stringify(last));
  }, [JSON.stringify(session), UID, active, selection, sent]);
  const model = "google/gemini-2.5-flash";
  const db = {
    books: [WALDEN, DUNE, BARE], chapters,
    wikis: [{ id: id(200), user_id: UID, name: "Notes", description: "", cover_color: "#7C3AED", tags: [], is_active: true, created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z", last_loaded_at: null, context_limit: 40 }],
    user_settings: [{ user_id: UID, openrouter_api_key: "sk-or-v1-test", selected_model: "z-ai/glm-5.3", saved_models: [model], active_book_id: active ?? null }],
    chat_messages: sent ? [["user", "hello"], ["assistant", "hi there"]].map(([role, content], i) => ({ id: id(900 + i), user_id: UID, role, content, created_at: `2026-12-01T00:00:0${i}Z` })) : [],
  };
  const asked = [];
  await ctx.route(/supabase\.co\//, async (r) => {
    const q = r.request(), u = new URL(q.url()), t = u.pathname.split("/").pop();
    const send = (status, body) => r.fulfill({ status, contentType: "application/json", headers: { ...cors, "content-range": "0-0/0" }, body: JSON.stringify(body) }).catch(() => {});
    if (q.method() === "OPTIONS") return send(200, {});
    const one = /pgrst\.object/.test(q.headers().accept || "");
    if (u.pathname.includes("/auth/")) return send(200, t === "user" ? user : session);
    if (u.pathname.includes("/rpc/")) return send(200, t === "my_entitlements" ? [{ is_admin: false, plan: "free", is_pro: false }] : t === "is_admin" ? false : []);
    if (!u.pathname.includes("/rest/") || q.method() !== "GET") return send(200, one ? {} : []);
    if (t === "books" && booksSlow) await new Promise((d) => setTimeout(d, booksSlow));
    const sel = u.searchParams.get("select") || "";
    if (t === "chapters" && textFails && /text_content/.test(sel)) return send(500, { message: "down" });
    if (t === "books" && /^not/.test(u.searchParams.get("deleted_at") || "")) return send(200, []);
    let rows = db[t] ?? [];
    for (const [k, v] of u.searchParams) if (v.startsWith("eq.") && rows[0] && k in rows[0]) rows = rows.filter((x) => String(x[k]) === v.slice(3));
    // The library list never carries text; only a read that asks for it does.
    if (t === "chapters" && !/text_content/.test(sel)) rows = rows.map(({ text_content, ...x }) => x);
    if (t === "chat_messages") rows = [...rows].reverse();
    return one ? (rows[0] ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "no rows" })) : send(200, rows);
  });
  await ctx.route("https://openrouter.ai/**", (r) => {
    const q = r.request(), u = new URL(q.url());
    if (u.pathname.endsWith("/models")) return r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: live });
    if (!u.pathname.endsWith("/chat/completions")) return r.fulfill({ status: 200, contentType: "application/json", headers: cors, body: '{"data":[]}' });
    const b = q.postDataJSON();
    asked.push(b);
    const part = (x) => `data: ${JSON.stringify({ choices: [x] })}\n\n`;
    return r.fulfill({ status: 200, contentType: "text/event-stream", headers: cors, body: part({ delta: { content: "Fine." } }) + part({ delta: {}, finish_reason: "stop" }) + "data: [DONE]\n\n" });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  if (process.env.LOG) page.on("console", (m) => m.type() === "error" && console.log(m.text().slice(0, 600)));
  await page.goto(ORIGIN);
  const tab = page.getByRole("button", { name: "Chat", exact: true }).first();
  await tab.waitFor({ timeout: 40000 });
  return { ctx, page, asked, chat: () => tab.click(), ask: async () => {
    const box = page.locator('[data-tour="composer"] textarea, textarea').first();
    await box.fill("What is it about?"); await box.press("Enter");
    for (let i = 0; i < 150 && !asked.length; i++) await page.waitForTimeout(100);
    return asked[0];
  } };
}

let bad = 0;
async function check(name, opts, act, tests) {
  if (process.env.ONLY && process.env.ONLY !== name) return;
  const v = await visit(opts);
  try {
    if (act) await act(v); else await v.chat();
    if (!opts.booksSlow) await v.page.waitForTimeout(700);
    const screen = (await v.page.locator("body").innerText()).replace(/\s+/g, " ");
    const req = await v.ask();
    if (!req) throw new Error("nothing was sent to the model");
    const all = req.messages.map((m) => (typeof m.content === "string" ? m.content : JSON.stringify(m.content))).join("\n\n=====\n\n");
    if (OUT) fs.writeFileSync(`${OUT}/${name.replace(/\W+/g, "-")}.txt`, `SCREEN: ${screen}\n\n${all}`);
    await v.page.waitForTimeout(300);
    const after = (await v.page.locator("body").innerText()).replace(/\s+/g, " ");
    for (const [what, ok] of Object.entries(tests({ all, screen, after }))) { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}: ${what}`); }
  } catch (e) { bad++; console.log(`FAIL ${name}: ${e.message.split("\n")[0]}`); if (OUT) await v.page.screenshot({ path: `${OUT}/${name.replace(/\W+/g, "-")}.png` }).catch(() => {}); }
  await v.ctx.close();
}
const subject = (t) => ({ all }) => all.includes("## What this conversation is about") && all.split("## What this conversation is about")[1].slice(0, 400).includes(t);
const library = (v) => v.page.getByRole("button", { name: "Library", exact: true }).first().click();
/** Tap a book's card, then one of the card's own buttons. */
const tap = async (v, title, button) => {
  await library(v);
  await v.page.locator(".cc-card-name", { hasText: title }).first().click();
  await v.page.getByRole("menuitem", { name: button }).click();
  await v.page.waitForTimeout(500);
};

await check("opened in the reader", { active: WALDEN.id }, null, (x) => ({
  "the screen says it is being discussed": /Now discussing: Walden/.test(x.screen),
  "the model is told so": subject("Walden")(x),
  "with its chapters and ids": x.all.includes(id(1001)),
}));
await check("opened after another book was unloaded", { active: WALDEN.id, sent: { sig: `books:${DUNE.id}`, label: '"Dune"' } }, null, (x) => ({
  "never told nothing is loaded": !x.all.includes("Nothing is loaded into this conversation now"),
  "told what it changed to": /what is loaded changed to[^.]*Walden/.test(x.all),
}));
await check("picked for Chat", { selection: picked(WALDEN) }, null, (x) => ({ "named": subject("Walden")(x), "text sent": x.all.includes("SECRET Walden TEXT 2") }));
await check("one loaded, another opened", { active: WALDEN.id, selection: picked(DUNE) }, null, (x) => ({
  "loaded book is the subject": subject("Dune")(x),
  "the open one is named as not loaded": /open in the reader[^\n]*Walden|Walden[^\n]*open in the reader/i.test(x.all),
}));
await check("no chapters", { selection: picked(BARE) }, null, (x) => ({
  "model told it cannot be read": /Barebook[^\n]*no chapters/i.test(x.all),
  "not promised its chapters": !/at the top of this request carries its chapters/.test(x.all),
  "person told": /no chapters/i.test(x.screen + x.after),
}));
await check("text will not download", { selection: picked(WALDEN), textFails: true }, null, (x) => ({
  "chapter map still sent": x.all.includes(id(1001)),
  "model told the text is missing": /text could not be fetched/i.test(x.all),
}));
await check("asked before the library arrived", { selection: picked(WALDEN), booksSlow: 2500 }, null, (x) => ({ "named": subject("Walden")(x), "text sent": x.all.includes("SECRET Walden TEXT 2") }));

// The same, by hand: the taps a person makes.
await check("tapped Read in the Library", {}, async (v) => { await tap(v, "Walden", /Read$/); await v.chat(); }, (x) => ({ "the model is told so": subject("Walden")(x), "with its chapters and ids": x.all.includes(id(1001)) }));
await check("tapped Ask Chat", {}, async (v) => { await tap(v, "Dune", /Ask Chat$/); }, (x) => ({ "named": subject("Dune")(x), "text sent": x.all.includes("SECRET Dune TEXT 1") }));
await check("swapped mid-chat", { selection: picked(WALDEN) }, async (v) => { await v.chat(); await v.page.waitForTimeout(700); await v.ask(); await v.page.getByText("Fine.").first().waitFor(); v.asked.length = 0; await tap(v, "Dune", /Ask Chat$/); }, (x) => ({ "new book is the subject": subject("Dune")(x), "told it changed": /what is loaded changed to[^.]*Dune/.test(x.all), "text sent": x.all.includes("SECRET Dune TEXT 1") }));

await browser.close();
try { process.kill(-vite.pid); } catch { /* already gone */ }
console.log(bad ? `${bad} failed` : "all passed");
process.exit(bad ? 1 : 0);
