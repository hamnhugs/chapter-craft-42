// Does Chat stay cleared, and does it survive a refresh? The real signed-in
// app against a stand-in account and model, with the network misbehaving on
// purpose: slow saves, failed saves, two tabs, two devices. Nothing reaches
// the real account. (The client itself retries a read refused with 503, so a
// failed read here is a 500.)
//   npx vite build && node docs/chat-fixes/history.mjs   (DIST=dir for another build)
import path from "node:path";
import { createRequire } from "node:module";
import { serve, MIN } from "../screen-fit/browser.mjs";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`)("playwright-core");

const UID = "00000000-0000-4000-8000-000000000001", MODEL = "google/gemini-3.5-flash";
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = { id: UID, aud: "authenticated", role: "authenticated", email: "reader@example.com", app_metadata: {}, user_metadata: {}, created_at: "2026-12-25T00:00:00Z" };
const session = { access_token: `${b64({ alg: "HS256" })}.${b64({ sub: UID, exp: 4e9, role: "authenticated" })}.c2ln`, refresh_token: "r", token_type: "bearer", expires_in: 9e5, expires_at: 4e9, user };
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*", "access-control-expose-headers": "content-range" };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const site = await serve(path.resolve(process.env.DIST || "dist"));
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });

/** One account. `fault(method)` may return { delay } or { status }. */
function account(chat = []) {
  const a = { chat: [...chat], fault: () => null, sockets: new Set(), live: true };
  const tables = { wikis: MIN.wikis.slice(0, 1), user_settings: [{ user_id: UID, openrouter_api_key: "sk-or-v1-test", selected_model: MODEL, saved_models: [MODEL] }] };
  const tell = (frame, from) => { if (a.live) for (const s of a.sockets) if (s !== from && s.topic) s.ws.send(JSON.stringify([null, null, s.topic, ...frame])); };
  a.device = async () => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } }); ctx.setDefaultTimeout(8000);
    await ctx.addInitScript(([s, host]) => {
      if (location.host !== host) return;
      localStorage.setItem("sb-ktzaysdkdkocqhewwtnn-auth-token", s);
      localStorage.setItem("setup_wizard_done", "1");
    }, [JSON.stringify(session), new URL(site.origin).host]);
    await ctx.routeWebSocket(/supabase\.co/, (ws) => {
      const me = { ws, topic: null }; a.sockets.add(me); ws.onClose(() => a.sockets.delete(me));
      ws.onMessage((raw) => {
        if (typeof raw !== "string") { if (raw.includes("changed")) tell(["broadcast", { type: "broadcast", event: "changed", payload: {} }], me); return; }
        const [join, ref, topic, event, payload] = JSON.parse(raw);
        const binds = event === "phx_join" ? (payload?.config?.postgres_changes ?? []) : [];
        ws.send(JSON.stringify([join, ref, topic, "phx_reply", { status: "ok", response: event === "phx_join" ? { postgres_changes: binds.map((b, i) => ({ id: i + 1, ...b })) } : {} }]));
        if (event === "phx_join" && topic.includes("chat-messages")) me.topic = topic;
      });
    });
    await ctx.route(/supabase\.co\//, async (r) => {
      const q = r.request(), u = new URL(q.url()), m = q.method();
      const send = (status, body) => r.fulfill({ status, contentType: "application/json", headers: { ...cors, "content-range": "0-0/0" }, body: JSON.stringify(body) }).catch(() => {});
      if (m === "OPTIONS") return send(200, {});
      if (u.pathname.includes("/auth/")) return send(200, u.pathname.endsWith("/user") ? user : session);
      if (u.pathname.includes("/rpc/")) return send(200, u.pathname.endsWith("is_admin") ? false : []);
      if (!u.pathname.includes("/rest/")) return send(200, {});
      const name = u.pathname.split("/").pop(), one = /pgrst\.object/.test(q.headers().accept || "");
      if (name !== "chat_messages") { const rows = tables[name] ?? []; return m !== "GET" ? send(200, one ? {} : []) : one ? (rows[0] ? send(200, rows[0]) : send(406, { code: "PGRST116", message: "no rows" })) : send(200, rows); }
      const f = a.fault(m) ?? {}, asOf = [...a.chat]; // a slow read answers with what was there when it was asked
      if (f.delay) await wait(f.delay);
      if (f.status) return send(f.status, { message: "unavailable" });
      const arg = (k) => u.searchParams.get(k);
      if (m === "POST") {
        const row = { created_at: new Date().toISOString(), ...q.postDataJSON() };
        if (a.chat.some((x) => x.id === row.id)) return send(409, { code: "23505", message: "duplicate" });
        a.chat.push(row);
        tell(["postgres_changes", { ids: [1], data: { schema: "public", table: "chat_messages", type: "INSERT", commit_timestamp: row.created_at, columns: Object.keys(row).map((n) => ({ name: n, type: "text" })), record: row, errors: null } }]);
        return send(201, []);
      }
      if (m === "DELETE") { const id = arg("id")?.slice(3); a.chat = a.chat.filter((x) => id && x.id !== id); return send(204, null); }
      const only = /^in\.\((.*)\)$/.exec(arg("id") ?? "")?.[1].replace(/"/g, "").split(",");
      return send(200, asOf.reverse().filter((x) => !only || only.includes(x.id)));
    });
    await ctx.route("https://openrouter.ai/**", async (r) => {
      if (!r.request().url().endsWith("/chat/completions")) return r.abort();
      const part = (x) => `data: ${JSON.stringify({ choices: [x] })}\n\n`;
      await r.fulfill({ status: 200, headers: cors, contentType: "text/event-stream", body: part({ delta: { content: "The miller leaves before winter." } }) + part({ delta: {}, finish_reason: "stop" }) + "data: [DONE]\n\n" }).catch(() => {});
    });
    const tab = async () => { const p = await ctx.newPage(); await open(p); return p; };
    return { ctx, tab };
  };
  return a;
}
const old = (n) => Array.from({ length: n }, (_, i) => ({ id: `10000000-0000-4000-8000-${String(i).padStart(12, "0")}`, user_id: UID, role: i % 2 ? "assistant" : "user", content: `Old line ${i}`, created_at: new Date(Date.now() - (n - i) * 6e4).toISOString() }));

async function open(p) {
  await p.goto(`${site.origin}/#/`);
  await p.waitForSelector("#root button");
  const box = p.getByLabel("Message The Librarian");
  for (let i = 0; i < 40 && !(await box.isVisible()); i++) { await p.locator('[aria-label="Chat"], button:has-text("Chat")').first().click({ timeout: 1000 }).catch(() => {}); await wait(250); }
  await box.waitFor();
}
const refresh = async (p) => { await p.reload(); await open(p); await wait(1500); };
const text = (p) => p.locator('[role=log]').innerText();
const has = async (p, s, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if ((await text(p)).includes(s)) return true; return false; };
const gone = async (p, s, ms = 6000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) if (!(await text(p)).includes(s)) return true; return false; };
const say = async (p, s) => { await p.getByLabel("Message The Librarian").fill(s); await p.getByLabel("Send", { exact: true }).click(); };
const clear = async (p) => { await p.getByLabel(/^Attach and tools/).click(); await p.getByText("Clear conversation").click(); };

const CASES = {
  "cleared while a save was still on its way: stays cleared after a refresh": async () => {
    const a = account(old(4)), p = await (await a.device()).tab(); await has(p, "Old line 3");
    a.fault = (m) => (m === "POST" ? { delay: 2500 } : null);
    await say(p, "Why does the miller leave?"); await wait(300); await clear(p); await wait(6000);
    const back = (await text(p)).includes("miller"); await refresh(p);
    return !back && !/miller|Old line/.test(await text(p)) && a.chat.length === 0;
  },
  "cleared while the account could not be reached: stays cleared, and is cleared later": async () => {
    const a = account(old(4)), p = await (await a.device()).tab(); await has(p, "Old line 3");
    a.fault = (m) => (m === "DELETE" ? { status: 503 } : null);
    await clear(p); await wait(800); await refresh(p);
    const blank = !(await text(p)).includes("Old line");
    a.fault = () => null; await wait(9000);
    return blank && a.chat.length === 0;
  },
  "cleared in one tab: the other tab clears too": async () => {
    const a = account(old(4)); a.live = false; const d = await a.device(), p = await d.tab(), q = await d.tab(); await has(q, "Old line 3");
    await p.bringToFront(); await clear(p); return gone(q, "Old line");
  },
  "cleared on one device: the other one clears too": async () => {
    const a = account(old(4)), p = await (await a.device()).tab(), q = await (await a.device()).tab(); await has(q, "Old line 3"); await wait(1500);
    await clear(p); return gone(q, "Old line");
  },
  "cleared while the other device was asleep: it clears on return": async () => {
    const a = account(old(4)), q = await (await a.device()).tab(); await has(q, "Old line 3"); await wait(500);
    a.live = false; a.chat = [];
    await q.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); return gone(q, "Old line");
  },
  "history could not be read at first: it still arrives, and is never shown as empty for good": async () => {
    const a = account(old(4)); const until = Date.now() + 5000;
    a.fault = (m) => (m === "GET" && Date.now() < until ? { status: 500 } : null);
    return has(await (await a.device()).tab(), "Old line 3", 25000);
  },
  "saves failed: the conversation survives a refresh and is saved later": async () => {
    const a = account(), p = await (await a.device()).tab(); await wait(1000);
    a.fault = (m) => (m === "POST" ? { status: 503 } : null);
    await say(p, "Why does he go?"); await has(p, "before winter"); await wait(500); await refresh(p);
    const kept = /Why does he go[\s\S]*before winter/.test(await text(p));
    a.fault = () => null; await wait(9000);
    return kept && a.chat.map((m) => m.role).join() === "user,assistant";
  },
  "said while the history was loading: both are there": async () => {
    const a = account(old(4)); a.fault = (m) => (m === "GET" ? { delay: 5000 } : null);
    const p = await (await a.device()).tab(); await say(p, "Quick question"); await wait(9000);
    const t = await text(p); return t.includes("Old line 3") && t.includes("Quick question");
  },
  "opened again with no connection: the conversation is there at once": async () => {
    const a = account(old(4)), p = await (await a.device()).tab(); await has(p, "Old line 3"); await wait(2000);
    a.fault = (m) => (m === "GET" ? { status: 500 } : null);
    await p.reload(); await open(p);
    return has(p, "Old line 3", 1500);
  },
  "closed half way through an answer: what was written is kept, and saved": async () => {
    const a = account(old(2)), p = await (await a.device()).tab(); await has(p, "Old line 1"); await wait(500);
    await p.evaluate(([u, q]) => localStorage.setItem(`cc-chat-draft:${u}:20000000-0000-4000-8000-000000000001`, JSON.stringify({ id: "20000000-0000-4000-8000-000000000001", text: "Half of a tho", bookId: null, after: q, at: Date.now() - 60000, tab: "gone" })), [UID, a.chat[0].id]);
    await refresh(p);
    return (await has(p, "Half of a tho")) && a.chat.some((m) => m.content.startsWith("Half of a tho"));
  },
};
let bad = 0;
try {
  for (const [name, run] of Object.entries(CASES)) {
    if (process.env.ONLY && !name.includes(process.env.ONLY)) continue;
    const ok = await run().catch((e) => { console.log("  " + String(e.message).split("\n")[0]); return false; });
    if (!ok) bad++;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}`);
    for (const c of browser.contexts()) await c.close();
  }
} finally { await browser.close(); site.close(); }
process.exit(bad ? 1 : 0);
