// Pictures of the bar and the worm in the real signed-in app with made-up data.
//   npx vite build && node docs/context-meter/shoot.mjs <outdir>
import path from "node:path"; import fs from "node:fs";
import { serve, launch, openTab, MIN, sleep } from "../screen-fit/browser.mjs";
const out = process.argv[2] || "shots"; fs.mkdirSync(out, { recursive: true });
const UID = "00000000-0000-4000-8000-000000000001", N = 90;
MIN.chat_messages = Array.from({ length: N }, (_, i) => ({ id: `m${i}`, user_id: UID, role: i % 2 ? "assistant" : "user", content: i % 2 ? "The miller leaves because the water is rising. He walks to the gate and says nothing for a long while. ".repeat(3) : "Why does the miller leave?", created_at: new Date(Date.now() - (N - i) * 17e4).toISOString() })).reverse();
const sizes = { total: 1, books: 60000, rules: 92000, pinned: 0, notes: 4000, summary: 1500, chat: 21000, lookups: 0, wholeMessages: 24, summarised: 66 };
const VIEWS = [["bookworm-studio", 390, 844, 0.12, 1], ["aurora", 956, 506, 0.68], ["dexters-lab", 476, 506, 0.93], ["fruit-stripe", 320, 568, 0.4], ["desolate-lab", 1440, 900, 0.2], ["scriptorium", 390, 844, 0.75, 1]];
const site = await serve(path.resolve(process.env.DIST || "dist")), chrome = await launch();
let bad = 0;
const one = async ([theme, w, h, used, dialog]) => {
  const tab = await openTab(chrome.port, site.origin, { signedIn: true, theme, seen: ["setup_wizard_done", "cc_reel_moved", "cc_reader_tap_hint"] });
  const reading = { model: "google/gemini-3.5-flash", tokens: Math.round(1e6 * used), exact: true, sizes, at: 1 };
  await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.origin !== "null") { localStorage.setItem("cc-context-reading:${UID}", ${JSON.stringify(JSON.stringify(reading))}); localStorage.setItem("or_catalog_market_v1", JSON.stringify({ t: Date.now(), data: [{ id: "google/gemini-3.5-flash", name: "Google: Gemini 3.5 Flash", created: 1, context_length: 1000000, pricing: { prompt: "0.000001", completion: "0.000002" }, architecture: { input_modalities: ["text"], output_modalities: ["text"] } }] })); }` });
  await tab.size(w, h, w < 500); await tab.goto("#/");
  await tab.until(`!!document.querySelector("[data-mobile-nav] [aria-label=Chat]")`, 8000); await tab.ev(`document.querySelector("[data-mobile-nav] [aria-label=Chat]").click()`);
  await tab.until(`/sent/.test(document.querySelector("[data-context-meter]")?.textContent)`, 8000); await sleep(1500);
  await tab.shot(`${out}/${theme}-${w}x${h}.png`);
  const f = await tab.ev(`(() => { const m = document.querySelector("[data-context-meter]"); if (!m) return { none: 1 }; const r = m.getBoundingClientRect(), worm = [...document.querySelectorAll("svg")].map(e => e.getBoundingClientRect()).filter(b => Math.abs(b.bottom - r.top) < 14 && b.width > 30)[0]; return { text: m.innerText.replace(/\\n+/g, " | "), says: m.ariaLabel, h: r.height, track: m.lastElementChild.getBoundingClientRect().width, gap: worm ? r.top - worm.bottom : null, inside: r.left >= 0 && r.right <= innerWidth && document.documentElement.scrollWidth <= innerWidth && [...(function*(e) { while ((e = e.parentElement)) yield e; })(m)].every(e => e.scrollLeft === 0 && (e.scrollWidth <= e.clientWidth + 1 || getComputedStyle(e).overflowX !== "auto")) }; })()`);
  if (f.none || !f.inside || f.gap === null || f.h > 32 || f.track < 48) bad++;
  console.log(theme, `${w}x${h}`, JSON.stringify(f), tab.errors.join(" / "));
  if (dialog) { await tab.ev(`document.querySelector("[data-context-meter]").click()`); await sleep(600); await tab.shot(`${out}/${theme}-details.png`); }
  await tab.close();
};
try { for (let i = 0; i < VIEWS.length; i += 3) await Promise.all(VIEWS.slice(i, i + 3).map(one)); } finally { await chrome.close(); site.close(); }
process.exit(bad ? 1 : 0);
