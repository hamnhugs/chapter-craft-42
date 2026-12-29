// Does Chat tell the truth about saving? The real signed-in app, the stand-in
// backend from docs/screen-fit, and a scripted model that lies.
//   npx vite build && node docs/chat-fixes/truth.mjs [screenshot dir]
import path from "node:path";
import { serve, launch, openTab, MIN, sleep } from "../screen-fit/browser.mjs";
const SAY = (t) => [{ delta: { content: t } }, { delta: {}, finish_reason: "stop" }];
const CALL = (name, args) => [{ delta: { tool_calls: [{ index: 0, id: "c1", function: { name, arguments: JSON.stringify(args) } }] } }, { delta: {}, finish_reason: "tool_calls" }];
const LIE = "Here is the outline: flood, debt, gate. I've saved it to your Workspace.";
const FILE = CALL("save_file", { title: "Chapter 3 outline", content: "Flood\nDebt\nGate" });
const ASK = "write an outline of chapter 3 and put it in my workspace";
const CASES = [
  { name: "lies, then really saves", ask: ASK, steps: [SAY(LIE), FILE], want: { requests: 2, card: true, has: 'Saved: "Chapter 3 outline" is in your Workspace.', forced: true } },
  { name: "lies, forced call refused, saves when asked in words", ask: ASK, steps: [SAY(LIE), 400, FILE], want: { requests: 3, card: true, has: 'Saved: "Chapter 3 outline"' } },
  { name: "lies, and lies again", ask: ASK, steps: [SAY(LIE), SAY("I've saved it to your Workspace!")], want: { requests: 2, card: false, has: "That did not get saved to your Workspace." } },
  { name: "really saves first time", ask: ASK, steps: [FILE, SAY("It's saved to your Workspace.")], want: { requests: 2, card: true, has: "It's saved to your Workspace." } },
  { name: "connection drops after a drawing: the drawing is kept", ask: "draw a diagram of a cell in my workspace", steps: [CALL("create_artifact", { title: "Cell diagram", kind: "svg", content: "<svg viewBox='0 0 9 9'><circle r='4'/></svg>" }), 400], want: { requests: 2, card: false, has: "\u274c", asks: "Cell diagram" } },
  { name: "plain question", ask: "what happens in chapter 3?", steps: [SAY("The river floods. Want me to save this to your Workspace?")], want: { requests: 1, card: false, has: "Want me to save this" } },
];
const fake = (steps) => `
  window.__bodies = []; const steps = ${JSON.stringify(steps)}; const real = window.fetch;
  window.fetch = async (input, init) => {
    const url = String(input?.url ?? input);
    if (!url.includes("chat/completions")) return real(input, init);
    const body = JSON.parse(init.body); if (!body.stream) return new Response("{}", { status: 500 });
    window.__bodies.push(body); const s = steps[window.__bodies.length - 1];
    if (s === 400 || !s) return new Response(JSON.stringify({ error: { message: "tool_choice is not supported", code: 400 } }), { status: 400 });
    return new Response(s.map((c) => "data: " + JSON.stringify({ choices: [{ index: 0, ...c }] }) + "\\n\\n").join("") + "data: [DONE]\\n\\n", { headers: { "content-type": "text/event-stream" } });
  };`;
Object.assign(MIN.user_settings[0], { openrouter_api_key: "sk-or-v1-test", selected_model: "google/gemini-3.5-flash" });
const site = await serve(path.resolve(process.env.DIST || "dist")), chrome = await launch();
let bad = 0;
try {
  for (const c of CASES) {
    const tab = await openTab(chrome.port, site.origin, { signedIn: true, seen: ["setup_wizard_done", "cc_reel_moved", "cc_reader_tap_hint"] });
    await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: fake(c.steps) });
    await tab.size(390, 844, true);
    await tab.goto("#/");
    await tab.until(`!!document.querySelector("[data-mobile-nav] [aria-label=Chat]")`, 6000);
    await tab.ev(`document.querySelector("[data-mobile-nav] [aria-label=Chat]")?.click()`);
    if (!await tab.until(`!!document.querySelector("textarea")`, 6000)) throw new Error("no composer: " + tab.errors.join(" / "));
    await sleep(1500);
    await tab.ev(`document.querySelector("textarea").focus()`);
    await tab.send("Input.insertText", { text: c.ask });
    await sleep(200);
    await tab.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await tab.until(`document.querySelector("[role=log]")?.innerText.includes(${JSON.stringify(c.want.has)})`, 12000);
    await sleep(500);
    const r = await tab.ev(`({ text: document.querySelector("[role=log]")?.innerText ?? "", n: window.__bodies.length, card: !!document.querySelector("[data-testid=filed-item-card]"), choice: window.__bodies[1]?.tool_choice })`);
    const wrong = [
      !r.text.includes(c.want.has) && `missing "${c.want.has}"`,
      r.n !== c.want.requests && `${r.n} requests, not ${c.want.requests}`,
      r.card !== c.want.card && `card ${r.card}`,
      c.want.forced && r.choice?.function?.name !== "save_file" && `second request not forced: ${JSON.stringify(r.choice)}`,
      c.steps[0]?.[0]?.delta?.content === LIE && r.text.includes("I've saved it") && "the false sentence is still there",
    ].filter(Boolean);
    if (c.want.asks && !await tab.until(`document.querySelector("[role=dialog]")?.innerText.includes(${JSON.stringify(c.want.asks)})`)) wrong.push("the drawing is not in the Workspace");
    if (r.card) {
      await tab.ev(`[...document.querySelectorAll("[role=dialog] button")].find((b) => b.innerText.trim() === "Decide later")?.click()`); await sleep(500);
      await tab.ev(`document.querySelector("[data-testid=filed-item-card]").scrollIntoView({ block: "center" })`); await sleep(300);
      if (process.argv[2]) await tab.shot(path.join(process.argv[2], `${CASES.indexOf(c)}.png`));
      await tab.ev(`document.querySelector("[data-testid=filed-item-card]").click()`);
      if (!await tab.until(`document.body.innerText.includes("Debt")`, 3000)) wrong.push("the card did not open the file");
    }
    if (wrong.length) { bad++; console.log(r.text.slice(-500)); }
    console.log(`${wrong.length ? "FAIL" : "ok  "} ${c.name}${wrong.length ? ": " + wrong.join("; ") : ""}`);
    await tab.close();
  }
} finally { await chrome.close(); site.close(); }
process.exit(bad ? 1 : 0);
