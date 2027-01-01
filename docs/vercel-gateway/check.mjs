// The Vercel Gateway in the real signed-in app: stand-in backend from
// docs/screen-fit, live model lists, a scripted Gateway. About 40 seconds.
//   npx vite build && node docs/vercel-gateway/check.mjs [screenshot dir]
import path from "node:path";
import { serve, launch, openTab, MIN, sleep } from "../screen-fit/browser.mjs";
const OUT = process.argv[2];
const [vercel, router] = await Promise.all(["https://ai-gateway.vercel.sh/v1/models", "https://openrouter.ai/api/v1/models?sort=top-weekly"].map(async (u) => (await fetch(u)).text()));
MIN.user_settings[0] = { ...MIN.user_settings[0], selected_model: "", saved_models: [] };
const KEY = "vck_lab0123456789";
/** `column`: has the migration run? Balance and chat behaviour live on window. */
const fake = (column) => `
  window.__sent = []; window.__saved = []; window.__balance = window.__balance ?? "1.00"; const real = window.fetch;
  const J = (b, s = 200) => new Response(typeof b === "string" ? b : JSON.stringify(b), { status: s, headers: { "content-type": "application/json" } });
  window.fetch = async (input, init) => {
    const url = String(input?.url ?? input), h = new Headers(init?.headers ?? input?.headers), auth = h.get("authorization");
    if (url.includes("openrouter.ai/api/v1/models?")) return J(window.__router);
    if (url === "https://ai-gateway.vercel.sh/v1/models") return J(window.__vercel);
    if (url.endsWith("/v1/credits")) return auth === "Bearer ${KEY}" ? J({ balance: window.__balance, token_pass: null, total_used: "0" }) : J({ error: { type: "authentication_error" } }, 401);
    if (url.includes("ai-gateway.vercel.sh") && url.includes("chat/completions")) {
      const body = JSON.parse(init.body);
      if (Number(window.__balance) <= 0) throw new TypeError("Failed to fetch");
      if (!body.stream) return J({ choices: [{ message: { content: "ok" }, finish_reason: "stop" }] });
      window.__sent.push(body);
      const n = window.__sent.length, last = body.messages.at(-1)?.role;
      const s = n === 1 && body.tools ? [{ delta: { reasoning_details: [{ type: "reasoning.text", text: "hm", signature: "sig", index: 0 }] } }, { delta: { tool_calls: [{ index: 0, id: "c1", function: { name: "save_file", arguments: JSON.stringify({ title: "Gate list", content: "One" }) } }] } }, { delta: {}, finish_reason: "tool_calls" }]
        : [{ delta: { content: "Hello from the gateway." } }, { delta: { provider_metadata: { gateway: { cost: "0.0125" } } }, finish_reason: "stop" }];
      return new Response(": heartbeat\\n\\n" + s.map((c) => "data: " + JSON.stringify({ choices: [{ index: 0, ...c }] }) + "\\n\\n").join("") + 'data: {"choices":[],"usage":{"prompt_tokens":9000,"completion_tokens":20}}\\n\\ndata: [DONE]\\n\\n', { headers: { "content-type": "text/event-stream" } });
    }
    if (!${column} && url.includes("user_settings") && (url + (init?.body ?? "")).includes("vercel_api_key"))
      return J({ code: "PGRST204", message: "Could not find the 'vercel_api_key' column of 'user_settings' in the schema cache" }, 400);
    if (url.includes("user_settings") && String(init?.body).includes("vercel_api_key")) window.__saved.push(JSON.parse(init.body));
    return real(input, init);
  };`;
setTimeout(() => { console.log(" FAIL  ran out of time"); process.exit(1); }, 110_000).unref();
const site = await serve(path.resolve(process.env.DIST || "dist")), chrome = await launch();
const bad = [], check = (ok, what) => { console.log(ok ? "  ok  " : " FAIL ", what); if (!ok) bad.push(what); };
const tap = (t, text, root = "document") => t.ev(`(() => { const b = [...${root}.querySelectorAll("button")].find((x) => x.innerText.trim().startsWith(${JSON.stringify(text)}) && x.offsetParent !== null); b?.click(); return !!b; })()`);
const fill = (t, sel, v) => t.ev(`(() => { const i = document.querySelector(${JSON.stringify(sel)}); i.focus(); i.select(); })()`).then(() => t.send("Input.insertText", { text: v })).then(() => sleep(150));
const open = async (column, w, h, theme) => {
  const t = await openTab(chrome.port, site.origin, { signedIn: true, theme, seen: ["setup_wizard_done", "cc_reel_moved", "cc_reader_tap_hint"] });
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__vercel = ${JSON.stringify(vercel)}; window.__router = ${JSON.stringify(router)};` + fake(column) });
  await t.size(w, h, w < 700);
  await t.goto("#/");
  await t.until(`!!document.querySelector("[aria-label=Chat]")`, 6000);
  return t;
};
const chat = async (t) => { await t.ev(`[...document.querySelectorAll("[aria-label=Chat]")].find((x) => x.offsetParent)?.click()`); return t.until(`!!document.querySelector("textarea")`, 8000); };
const pickFromList = async (t, q) => {
  await t.until(`!!document.querySelector(".mp-row")`, 8000);
  await fill(t, ".mp-search input", q);
  await t.ev(`document.querySelector(".mp-row").click()`); await sleep(700);
};
const openPicker = (t) => t.ev(`document.querySelector(".mp-chip")?.click()`);

async function journey() {
  const t = await open(false, 956, 506);
  check(await chat(t), "chat opens");
  await openPicker(t); await sleep(500);
  // Nothing chosen: the chip opens the walkthrough. Its list button needs a key, so paste one under "Other ways".
  check(await t.until(`!!document.querySelector(".su-other summary")`, 6000), "walkthrough offers other ways");
  await t.ev(`document.querySelector(".su-other summary").click()`);
  check(await t.ev(`document.querySelector(".su-other").innerText.includes("Get a Vercel key")`), "walkthrough names Vercel");
  await fill(t, "#su-key", "vck_wrong99999999"); await tap(t, "Use it", "document.querySelector('.su-other')");
  check(await t.until(`document.querySelector(".su-problem")?.innerText.includes("did not work")`, 5000), "a wrong key is refused");
  await fill(t, "#su-key", KEY); await tap(t, "Use it", "document.querySelector('.su-other')");
  check(await t.until(`document.querySelectorAll(".su-choices button").length >= 2`, 8000), "brain choices come from Vercel's list");
  if (OUT) await t.shot(path.join(OUT, "walkthrough.png"));
  await tap(t, "See them all");
  await t.until(`!!document.querySelector(".mp")`, 4000); await tap(t, "Vercel", "document.querySelector('.mp-list')");
  await pickFromList(t, "claude sonnet 5.6");
  check(await t.ev(`document.querySelector(".mp-account")?.innerText.includes("$1 left")`), "the corner shows Vercel's balance");
  check(await t.ev(`document.querySelector(".mp-dollar")?.innerText.includes("on Vercel") && document.querySelector(".mp-dollar").innerText.includes("on OpenRouter")`), "both shops are compared");
  if (OUT) { await t.ev(`document.querySelector(".mp-dollar").scrollIntoView({ block: "center" })`); await tap(t, "$20", "document.querySelector('.mp-dollar')"); await sleep(400); await t.shot(path.join(OUT, "dollar-20.png")); }
  await t.ev(`document.querySelector(".mp-foot .mp-cta").click()`); await sleep(400);
  check(await t.until(`!!document.querySelector(".mp-inuse")`, 3000), "the model is in use");
  await t.ev(`document.querySelector(".mp [aria-label=Close]").click()`); await sleep(900);
  // Reload: without the column the key must come back from this device.
  await t.goto("#/"); await chat(t); await sleep(1200);
  // The stand-in backend forgets the model choice, so choose it again.
  if (await t.ev(`document.querySelector(".mp-chip")?.innerText.includes("Choose a model")`)) {
    await openPicker(t); await t.until(`!!document.querySelector(".su-choices button")`, 8000);
    check(true, "the key survived a reload with no column for it");
    await tap(t, "See them all"); await t.until(`!!document.querySelector(".mp")`, 4000); await tap(t, "Vercel", "document.querySelector('.mp-list')"); await pickFromList(t, "claude sonnet 5.6");
    await t.ev(`document.querySelector(".mp-foot .mp-cta").click()`); await sleep(300); await t.ev(`document.querySelector(".mp [aria-label=Close]").click()`); await sleep(900);
  } else check(false, "expected the model choice to be forgotten by the stand-in");
  await t.ev(`[...document.querySelectorAll(".su [aria-label=Close], [role=dialog] button")].find((b) => /close|No book/i.test(b.getAttribute("aria-label") ?? b.innerText))?.click()`); await chat(t); await sleep(600);
  const ask = async (text) => { await t.ev(`document.querySelector("textarea").focus()`); await t.send("Input.insertText", { text }); await sleep(200); await t.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }); };
  await ask("write a gate list and put it in my workspace");
  check(await t.until(`document.querySelector("[role=log]")?.innerText.includes("Hello from the gateway.")`, 12000), "Chat answers through Vercel");
  const sent = await t.ev(`({ model: window.__sent[0]?.model, tools: window.__sent[0]?.tools?.length, cached: JSON.stringify(window.__sent[0]?.messages ?? "").includes("cache_control"), back: JSON.stringify(window.__sent[1]?.messages ?? "").includes('"signature":"sig"') })`);
  check(sent.model === "anthropic/claude-sonnet-5.6", `the id goes out without its prefix (${sent.model})`);
  check(sent.tools > 5, `tools go out (${sent.tools})`); check(sent.cached, "Claude's cache is marked"); check(sent.back, "its thinking is sent back with the tool result");
  check(await t.ev(`Object.entries(localStorage).some(([k, v]) => k.startsWith("cc-model-spend") && v.includes('"vercel:anthropic/claude-sonnet-5.6":{"usd":0.0'))`), "what it cost is kept, under Vercel's name");
  await t.ev(`window.__balance = "0.00"`); await ask("one more");
  check(await t.until(`document.querySelector("[role=log]")?.innerText.includes("as little as $1")`, 10000), "out of money is said as out of money");
  if (OUT) await t.shot(path.join(OUT, "chat.png"));
  check(t.errors.length === 0, `no page errors ${t.errors.join(" / ")}`);
  await t.close();
}
/** With the column there: saved to the account, nothing left on the device. And how it looks. */
async function looks(theme, w, h, name) {
  MIN.user_settings[0].openrouter_api_key = "sk-or-lab";
  const t = await open(true, w, h, theme);
  await t.ev(`localStorage.setItem("x", "1")`);
  await chat(t); await sleep(500);
  await openPicker(t); await sleep(800);
  if (await t.ev(`!!document.querySelector(".su-choices")`)) await tap(t, "See them all");
  await t.until(`!!document.querySelector(".mp-row")`, 8000);
  await tap(t, "Vercel", "document.querySelector('.mp-list')"); await sleep(300);
  if (OUT) await t.shot(path.join(OUT, `${name}-list.png`));
  await pickFromList(t, "deepseek v4.1 flash");
  await t.ev(`document.querySelector(".mp-dollar").scrollIntoView({ block: "center" })`); await tap(t, "$6", "document.querySelector('.mp-dollar')"); await sleep(500);
  if (OUT) await t.shot(path.join(OUT, `${name}-dollar.png`));
  const wide = await t.ev(`(() => { const d = document.querySelector(".mp-dialog"), s = document.querySelector(".mp-model .mp-scroll"); return Math.max(d.scrollWidth - d.clientWidth, s.scrollWidth - s.clientWidth); })()`);
  check(wide <= 1, `${name}: nothing sticks out sideways (${wide}px)`);
  await t.ev(`document.querySelector(".mp-foot .mp-cta").click()`); await sleep(400);
  if (OUT) await t.shot(path.join(OUT, `${name}-connect.png`));
  check(await t.ev(`!!document.querySelector("#mp-vercel-key")`), `${name}: choosing without a key asks for one`);
  await fill(t, "#mp-vercel-key", KEY); await tap(t, "Use it", "document.querySelector('.mp-connect')");
  check(await t.until(`!!document.querySelector(".mp-inuse")`, 4000), `${name}: connected, and the waiting model is in use`);
  check(await t.ev(`window.__saved.length > 0 && !Object.keys(localStorage).some((k) => k.startsWith("cc-vercel-key"))`), `${name}: key saved to the account, none left here`);
  await t.close();
}
try {
  await journey();
  await Promise.all([looks("bookworm-studio", 956, 506, "bookworm"), looks("scriptorium", 476, 506, "half"), looks("aurora", 390, 800, "phone")]);
} catch (e) { bad.push(String(e.stack ?? e)); console.log(e); }
await chrome.close(); site.close();
console.log(bad.length ? `\n${bad.length} failed` : "\nall checks passed"); process.exit(bad.length ? 1 : 0);
