// Headless Chromium + a stand-in backend, so the REAL signed-in app can be
// opened, clicked through and measured with no account and no network. Every
// request to Supabase is answered here from fixtures; nothing leaves the
// machine (any other origin is refused).
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const trace = {};
const UID = "00000000-0000-4000-8000-000000000001";
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ago = (d) => new Date(Date.now() - d * 864e5).toISOString();
const LONG = "The Complete, Unabridged and Slightly Overlong Lecture Series on Thermodynamics, Entropy and the Heat Death of the Universe (Full Course, Parts 1–14)";

const TITLES = ["Meditations", "Thinking, Fast and Slow", LONG, "Deep Work", "Donaudampfschifffahrtselektrizitätenhauptbetriebswerkbauunterbeamtengesellschaft", "Walden", "Dune", "Sapiens"];
const books = TITLES.map((title, i) => ({ id: uuid(100 + i), user_id: UID, title, file_name: `${title}.pdf`, page_count: 100 + i * 90, cover_image_url: null, created_at: ago(i * 3), category: i % 2 ? "history" : "philosophy & religion", tags: ["classic"], summary: i % 2 ? "A short summary of what the book covers and why it is worth the time." : null, summary_model: null, summarized_at: null, source: null, deleted_at: null }));
const chapters = books.flatMap((b, i) => Array.from({ length: 6 }, (_, c) => ({ id: uuid(1000 + i * 10 + c), book_id: b.id, user_id: UID, name: c === 2 ? `Chapter 3: ${LONG}` : `Chapter ${c + 1}`, start_page: 1 + c * 10, end_page: 10 + c * 10, gist: null, text_content: "Some text.", created_at: ago(1) })));
const wikis = ["Stoicism", "Medicine", LONG, "Physics", "Recipes"].map((name, i) => ({ id: uuid(200 + i), user_id: UID, name, description: "What this notebook is for.", cover_color: ["#7C3AED", "#0EA5E9", "#F59E0B", "#10B981", "#EF4444"][i], tags: [], is_active: i === 0, created_at: ago(i), updated_at: ago(i), last_loaded_at: ago(i), context_limit: 40 }));
const notes = Array.from({ length: 14 }, (_, i) => ({ id: uuid(300 + i), user_id: UID, wiki_id: wikis[0].id, title: i === 1 ? LONG : `Note ${i + 1}`, content: "Remember that you have power over your mind, not outside events. ".repeat(1 + (i % 4)), tags: ["mind"], pinned: i === 0, archived: false, entry_type: "note", importance: 3, created_at: ago(i), updated_at: ago(i), superseded_by: null, links: [], locators: [] }));
const VIDEO = (i, status, title, url = `https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf&index=${i}&pp=iAQB0gcJCfwAo7VqN5tD`) => ({ id: uuid(400 + i), user_id: UID, video_url: url, title, status, pdf_url: null, word_count: status === "completed" ? 18234 : null, error: status === "failed" ? "No transcript is available for this video: https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLrAXtmErZgOeiKm4sgNOknGvNjby9efdf" : null, created_at: ago(i) });
const videoJobs = [VIDEO(1, "processing", null), VIDEO(2, "completed", LONG), VIDEO(3, "failed", null), VIDEO(4, "completed", "How Bees Fly"), VIDEO(5, "completed", "Stoicism in Ten Minutes"), VIDEO(6, "completed", LONG)];
const announcements = [{ id: uuid(500), kind: "welcome", title: "Welcome to Bookworm Studio", body: "A few words about privacy and how your books are kept. ".repeat(14), is_active: true, require_ack: true, policy_version: 1, priority: 1, created_at: ago(1) }];

export const MIN = {
  books, chapters, wikis, knowledge_entries: notes, video_jobs: videoJobs,
  user_settings: [{ user_id: UID, selected_model: "google/gemini-3.5-flash", saved_models: ["google/gemini-3.5-flash", "deepseek/deepseek-v4.1-flash"] }],
  book_folders: ["Philosophy", "To read this winter, by the fire", "Work"].map((name, i) => ({ id: uuid(600 + i), user_id: UID, name, created_at: ago(i), position: i })),
  book_shelf_members: books.slice(0, 5).map((b, i) => ({ book_id: b.id, folder_id: uuid(600 + (i % 3)), user_id: UID })),
  wiki_chains: [{ id: uuid(700), user_id: UID, name: "Morning set", created_at: ago(1) }],
  wiki_chain_members: [{ chain_id: uuid(700), wiki_id: wikis[0].id, position: 0 }, { chain_id: uuid(700), wiki_id: wikis[1].id, position: 1 }],
};
const RPC = {
  is_admin: true,
  my_entitlements: [{ is_admin: true, plan: "pro", is_pro: true }],
  entries_for_wiki: notes, conflicts_for_wiki: [], entries_due_for_review: notes.slice(0, 4),
  admin_list_users: Array.from({ length: 6 }, (_, i) => ({ user_id: uuid(800 + i), id: uuid(800 + i), email: `a.very.long.reader.address.${i}@example-university.edu`, created_at: ago(i * 9), last_sign_in_at: ago(i), book_count: i, wiki_count: i, entry_count: i * 7, total_visits: 40 })),
};

const matching = (u) => (r) => [...u.searchParams].every(([k, v]) => {
  if (!(k in r)) return true;
  if (v === "is.null") return r[k] === null;
  if (v === "not.is.null") return r[k] !== null;
  if (v.startsWith("eq.")) return String(r[k]) === v.slice(3);
  if (v.startsWith("in.(")) return v.slice(4, -1).split(",").map((x) => x.replace(/"/g, "")).includes(String(r[k]));
  return true;
});
function write(tables, t, u, req) {
  const body = req.postData ? JSON.parse(req.postData) : null;
  const hit = matching(u);
  let out = [];
  if (req.method === "POST") {
    const on = u.searchParams.get("on_conflict")?.split(",");
    for (const r of [].concat(body)) {
      const same = on && tables[t].find((x) => on.every((k) => x[k] === r[k]));
      if (same) { if (!/ignore/.test(req.headers.Prefer ?? "")) Object.assign(same, r); continue; }
      const row = { ...(t === "book_shelf_members" ? {} : { id: crypto.randomUUID() }), created_at: new Date().toISOString(), ...(t === "book_folders" ? { sort_index: 0 } : {}), ...r };
      tables[t].push(row); out.push(row);
    }
  } else if (req.method === "PATCH") { out = tables[t].filter(hit); out.forEach((r) => Object.assign(r, body)); }
  else if (req.method === "DELETE") {
    out = tables[t].filter(hit); tables[t] = tables[t].filter((r) => !out.includes(r));
    if (t === "book_folders") tables.book_shelf_members = tables.book_shelf_members.filter((m) => !out.some((s) => s.id === m.folder_id));
  }
  return [200, /vnd\.pgrst\.object/.test(req.headers.Accept ?? "") ? out[0] : out];
}

export function answer(url, req, opts) {
  const u = new URL(url);
  const p = u.pathname;
  const user = { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: { provider: "email" }, user_metadata: {}, created_at: ago(100) };
  if (p.startsWith("/auth/v1/user")) return [200, user];
  if (p.startsWith("/auth/")) return [200, { access_token: "x.y.z", refresh_token: "r", expires_in: 9e5, token_type: "bearer", user }];
  if (p.startsWith("/rest/v1/rpc/")) return [200, RPC[p.split("/").pop()] ?? []];
  if (p.startsWith("/rest/v1/")) {
    const t = p.split("/").pop();
    // `opts.tables`: tables of the caller's own that remember what is written.
    if (opts.tables) {
      // Dropped by migration 20260903220523; the real database refuses it too.
      if (t === "books" && /\bfolder_id\b/.test(u.searchParams.get("select") ?? "")) return [400, { code: "42703", message: "column books.folder_id does not exist" }];
      if (!(t in opts.tables) && opts.missing?.includes(t)) return [404, { code: "PGRST205", message: "no such table" }];
      const mine = opts.tables[t];
      if (req.method !== "GET" && opts.refuse?.(t, req.method)) return [503, { code: "XX000", message: "refused" }];
      if (mine && req.method !== "GET" && req.method !== "HEAD") return write(opts.tables, t, u, req);
    }
    let rows = opts.tables?.[t] ? opts.tables[t].filter(matching(u)) : (t === "announcements" && opts.welcome ? announcements : MIN[t]) ?? [];
    if (!opts.tables && t === "books" && u.searchParams.get("deleted_at")?.startsWith("not")) rows = books.slice(0, 4).map((b) => ({ ...b, deleted_at: ago(2) }));
    for (const [k, v] of u.searchParams) if (v.startsWith("eq.") && rows[0] && k in rows[0]) rows = rows.filter((r) => String(r[k]) === v.slice(3));
    const by = /^created_at\.(asc|desc)/.exec(u.searchParams.get("order") ?? "");
    if (by) rows = [...rows].sort((a, b) => (by[1] === "asc" ? 1 : -1) * (Date.parse(a.created_at) - Date.parse(b.created_at)));
    const off = Number(u.searchParams.get("offset") ?? 0);
    const page = rows.slice(off);
    const one = /vnd\.pgrst\.object/.test(req.headers.Accept ?? req.headers.accept ?? "");
    const range = `${page.length ? `${off}-${off + page.length - 1}` : "*"}/${rows.length}`;
    if (one) return page[0] ? [200, page[0], range] : [406, { code: "PGRST116", message: "no rows", details: "", hint: "" }, range];
    return [200, page, range];
  }
  return [404, { error: "not in the fixture backend" }];
}

export function serve(dir) {
  const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".json": "application/json", ".png": "image/png", ".wasm": "application/wasm", ".woff2": "font/woff2" };
  return new Promise((res) => {
    const s = http.createServer((q, r) => {
      const f = path.join(dir, path.normalize(decodeURIComponent(new URL(q.url, "http://x").pathname)));
      const file = f.startsWith(path.resolve(dir)) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : path.join(dir, "index.html");
      r.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
      fs.createReadStream(file).pipe(r);
    }).listen(0, "127.0.0.1", () => res({ origin: `http://127.0.0.1:${s.address().port}`, close: () => s.close() }));
  });
}

export async function launch() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "screen-fit-"));
  const proc = spawn("chromium", ["--headless=new", "--remote-debugging-port=0", "--no-first-run", "--disable-web-security", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", `--user-data-dir=${dir}`, "about:blank"], { stdio: "ignore" });
  let port;
  for (let i = 0; i < 100 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(dir, "DevToolsActivePort"), "utf8").split("\n")[0]; } catch { /* not yet */ } }
  for (const sig of ["SIGTERM", "SIGINT"]) process.once(sig, () => { proc.kill(); process.exit(1); });
  return {
    port,
    close: async () => { proc.kill(); await sleep(400); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); },
  };
}

/** One tab. `opts.signedIn` puts a session in storage; `opts.welcome` leaves the welcome gate up. */
export async function openTab(port, origin, opts = {}) {
  for (let i = 0; ; i++) {              // a busy machine can drop the first hello: give up on it early and ask again
    try { return await Promise.race([connect(port, origin, opts), sleep(6000).then(() => { throw new Error("tab did not open"); })]); }
    catch (e) { if (i === 3) throw e; }
  }
}
async function connect(port, origin, opts) {
  const bt = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
  // Each tab gets its own browser context: its own storage, so tabs can run side by side.
  const ctl = new WebSocket(bt.webSocketDebuggerUrl);
  await new Promise((r) => (ctl.onopen = r));
  const ask = (method, params) => new Promise((r) => { const i = Math.random() * 1e9 | 0; const f = (m) => { const d = JSON.parse(m.data); if (d.id === i) { ctl.removeEventListener("message", f); r(d.result); } }; ctl.addEventListener("message", f); ctl.send(JSON.stringify({ id: i, method, params })); });
  const { browserContextId } = await ask("Target.createBrowserContext", {});
  const { targetId } = await ask("Target.createTarget", { url: "about:blank", browserContextId, width: 1440, height: 900, newWindow: true });
  const ws = new WebSocket(`ws://127.0.0.1:${port}/devtools/page/${targetId}`);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pending = new Map(); const errors = [], heard = {};
  const send = (method, params = {}) => new Promise((res) => {
    const i = ++id;
    const t = setTimeout(() => { pending.delete(i); res({ error: { message: `${method} timed out` } }); }, 15000);
    const t0 = performance.now(), tag = method + " " + String(params.expression ?? "").slice(0, 48);
    pending.set(i, (d) => { clearTimeout(t); if (process.env.TRACE) { const r = (trace[tag] ??= [0, 0]); r[0]++; r[1] += performance.now() - t0; } res(d); });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id) { pending.get(d.id)?.(d); pending.delete(d.id); return; }
    for (const fn of heard[d.method] ?? []) fn(d.params);
    if (d.method === "Runtime.exceptionThrown") errors.push((d.params.exceptionDetails.exception?.description ?? d.params.exceptionDetails.text).slice(0, 200));
    if (d.method === "Page.javascriptDialogOpening") void send("Page.handleJavaScriptDialog", { accept: false });
    if (d.method === "Fetch.requestPaused") {
      const { requestId, request } = d.params;
      if (request.url.startsWith(origin) || /fonts\.(googleapis|gstatic)\.com/.test(request.url)) return void send("Fetch.continueRequest", { requestId });
      if (!/supabase\.co\//.test(request.url)) return void send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      const [code, body, range] = request.method === "OPTIONS" ? [200, {}] : answer(request.url, request, opts);
      void send("Fetch.fulfillRequest", { requestId, responseCode: code, responseHeaders: [{ name: "content-type", value: "application/json" }, { name: "access-control-allow-origin", value: "*" }, { name: "access-control-allow-headers", value: "*" }, { name: "access-control-expose-headers", value: "content-range" }, ...(range ? [{ name: "content-range", value: range }] : [])], body: Buffer.from(request.method === "HEAD" ? "" : JSON.stringify(body)).toString("base64") });
    }
  };
  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setFocusEmulationEnabled", { enabled: true }); // side-by-side tabs all behave as the front one
  // Still rooms and no transitions: layout is the same, and frames are cheap.
  await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Fetch.enable", { patterns: [{ urlPattern: "https://*" }, { urlPattern: "http://localhost*" }] });
  const session = { access_token: `${Buffer.from('{"alg":"HS256"}').toString("base64url")}.${Buffer.from(JSON.stringify({ sub: UID, exp: 4e9, role: "authenticated" })).toString("base64url")}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user: { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: ago(100) } };
  const seed = `if (location.origin === ${JSON.stringify(origin)}) { try {
    ${opts.signedIn ? `localStorage.setItem("sb-ktzaysdkdkocqhewwtnn-auth-token", ${JSON.stringify(JSON.stringify(session))});` : ""}
    ${opts.wizard ? "" : `for (const k of ${JSON.stringify(opts.seen ?? [])}) localStorage.setItem(k, "1");`}
    ${opts.theme ? `localStorage.setItem("cc-theme", ${JSON.stringify(opts.theme)});` : ""}
  } catch {} }`;
  await send("Page.addScriptToEvaluateOnNewDocument", { source: seed });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? "eval failed"); return r.result?.result?.value; };
  return {
    send, ev, errors, on: (method, fn) => { (heard[method] ??= []).push(fn); },
    size: async (w, h, touch = false) => { await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: touch }); await send("Emulation.setTouchEmulationEnabled", { enabled: touch }); },
    goto: async (hash) => { await send("Page.navigate", { url: "about:blank" }); await send("Page.navigate", { url: `${origin}/${hash}` }); for (let i = 0; i < 80; i++) { await sleep(100); if (await ev(`document.readyState === "complete" && !!document.querySelector("#root button, #root form, [role=dialog]")`).catch(() => false)) break; } await ev(`Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 2500))]).then(() => 1)`).catch(() => {}); await sleep(200); },
    until: async (expr, ms = 4000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr).catch(() => false)) return true; await sleep(60); } return false; },
    shot: async (file) => { const r = await send("Page.captureScreenshot", { format: "png" }); if (r.result) fs.writeFileSync(file, Buffer.from(r.result.data, "base64")); },
    close: async () => { ws.close(); await ask("Target.disposeBrowserContext", { browserContextId }); ctl.close(); },
  };
}
