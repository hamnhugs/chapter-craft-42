// The real signed-in app, offline, against a scripted model and microphone:
// a whole two-voice turn, and the book's record of it. About 30 s.
//   npx vite build --outDir <dir> && node docs/two-voices/check.mjs <dir> [shots]
import fs from "node:fs";
import { serve, launch, openTab, sleep, MIN } from "../screen-fit/browser.mjs";
const [dir, out = "shots"] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const UID = "00000000-0000-4000-8000-000000000001", BOOK = MIN.books.find((b) => b.title === "Walden");
const TEXT = "Meanwhile my beans, the length of whose rows, added together, was seven miles already planted, were impatient to be hoed. What was the meaning of this so steady and self-respecting, this small Herculean labor, I knew not. I came to love my rows, my beans, though so many more than I wanted.";
const MINE = MIN.chapters.filter((c) => c.book_id === BOOK.id);
MINE.forEach((c, i) => { c.text_content = i === 1 ? TEXT : `Nothing of note happens in part ${i}.`; if (i === 1) Object.assign(c, { start_page: 14, end_page: 14 }); });
MIN.user_settings[0].openrouter_api_key = "sk-or-test";
const marks = { read: [[1, 10], [21, 24]], heard: [], told: [], before: [], talked: [[31, 33]], part: {}, clears: [] };
const PAGE = `
  localStorage.setItem("openrouter_api_key", "sk-or-test");
  localStorage.setItem("bw_book_ctx_${UID}", ${JSON.stringify(JSON.stringify({ shelfId: null, bookIds: [BOOK.id], excludedIds: [] }))});
  localStorage.setItem("cc_coverage_${UID}", localStorage.getItem("cc_coverage_${UID}") || ${JSON.stringify(JSON.stringify({ v: 1, books: { [BOOK.id]: { m: marks, rev: 1 } } }))});
  window.__log = []; window.__t0 = performance.now(); const at = () => Math.round(performance.now() - window.__t0);
  const real = window.fetch.bind(window);
  window.fetch = async (u, o) => {
    const url = String(u?.url ?? u);
    if (!/openrouter\\.ai\\/api\\/v1\\/chat/.test(url)) return real(u, o);
    const body = JSON.parse(o.body), all = JSON.stringify(body.messages);
    if (!body.stream) {
      const aside = all.includes("Decide what it is"), said = "Sure, I'm looking for the bean field now.";
      window.__log.push({ t: at(), ask: aside ? "aside" : "line" });
      await new Promise((r) => setTimeout(r, 400));
      return new Response(JSON.stringify({ choices: [{ message: { content: aside ? '{"do":"next","say":"Got it, that is next."}' : said } }] }), { headers: { "content-type": "application/json" } });
    }
    window.__log.push({ t: at(), main: all.slice(-2500), has: all.includes("seven miles") });
    // Like a real model: reads the chapter first, then answers from it.
    const turn = window.__log.filter((x) => x.main).length;
    const delta = turn === 1 ? { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_chapter_text", arguments: ${JSON.stringify(JSON.stringify({ chapter_id: MINE[1].id, book_id: BOOK.id }))} } }] }
      : { content: turn === 2 ? "He planted so many beans that the rows added up to seven miles, and he came to love hoeing them, though he never knew the meaning of the labor." : "There is the pond." };
    const enc = new TextEncoder();
    return new Response(new ReadableStream({ async start(c) {
      await new Promise((r) => setTimeout(r, turn === 1 ? 3000 : 8000));
      c.enqueue(enc.encode("data: " + JSON.stringify({ choices: [{ delta }] }) + "\\n\\n"));
      c.enqueue(enc.encode("data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: turn === 1 ? "tool_calls" : "stop" }] }) + "\\n\\ndata: [DONE]\\n\\n")); c.close();
    } }), { headers: { "content-type": "text/event-stream" } });
  };
  window.__recs = [];
  window.SpeechRecognition = window.webkitSpeechRecognition = class { start(){ window.__recs.push(this); setTimeout(()=>this.onstart?.(),20); } stop(){ this.onend?.(); } abort(){ this.dead = true; } };
  window.__mic = () => { const r = window.__recs.at(-1); return !!r && !r.dead; };
  window.__say = (t) => { window.__log.push({ t: at(), user: t }); window.__recs.at(-1).onresult({ results: [Object.assign([{ transcript: t, confidence: .9 }], { isFinal: true })] }); };
  Object.defineProperty(window, "speechSynthesis", { value: { speaking: false, pending: false, paused: false, getVoices: () => [{ name: "x", lang: "en-US" }], addEventListener(){}, removeEventListener(){}, cancel(){}, pause(){}, resume(){},
    speak(u){ if (!u.text.trim()) { u.onend?.({}); return; } window.__log.push({ t: at(), voice: u.text, mic: window.__mic() }); this.speaking = true; setTimeout(() => u.onstart?.({}), 10); setTimeout(() => { this.speaking = false; u.onend?.({}); }, 1200); } } });
`;
let failed = 0;
setTimeout(() => { console.log("FAIL took longer than 55 s"); process.kill(process.pid, "SIGTERM"); }, 55_000).unref();
const check = (name, ok, more = "") => { if (!ok) failed++; console.log(ok ? "ok  " : "FAIL", name, ok ? "" : more); };
const s = await serve(dir), b = await launch();
const press = (label, exact = true) => `(() => { const n = (e) => (e.getAttribute('aria-label') || e.textContent).trim(); const e = [...document.querySelectorAll('button,[role=menuitem]')].filter((e) => e.offsetParent !== null).find((e) => ${exact ? `n(e) === ${JSON.stringify(label)}` : `n(e).includes(${JSON.stringify(label)})`}); if (!e) return false; const o = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }; e.dispatchEvent(new PointerEvent('pointerdown', o)); e.dispatchEvent(new PointerEvent('pointerup', o)); e.click(); return true; })()`;
const open = async (w, h, touch) => {
  const t = await openTab(b.port, s.origin, { signedIn: true, seen: ["setup_wizard_done", "cc_reel_moved", "cc_reader_tap_hint"] });
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.origin === ${JSON.stringify(s.origin)}) { ${PAGE} }` });
  await t.size(w, h, touch); await t.goto(""); await sleep(500);
  return t;
};

const talk = async () => {
  const t = await open(412, 800, true);
  await t.until(press("Start hands-free conversation"), 6000);
  await t.until("window.__mic()");
  await t.ev(`window.__say("In Walden, what does he say about the bean field?")`);
  await t.until(`window.__log.some((x) => x.voice)`, 9000); await t.shot(`${out}/second-voice.png`);
  await t.until(`window.__log.some((x) => x.voice) && window.__mic()`, 5000); await sleep(300); await t.shot(`${out}/working.png`);
  check("says it can be talked to while it works", await t.ev(`/Working on it|keep talking/i.test(document.body.innerText) || !!document.querySelector('[aria-label*="keep talking"]')`), (await t.ev("document.body.innerText")).slice(0, 400));
  await t.ev(`window.__say("and where did he swim")`);
  await t.until(`window.__log.filter((x) => x.main).length > 2`, 28000);
  await sleep(500);
  const log = await t.ev("window.__log");
  for (const x of log) console.log("    ", String(x.t).padStart(6), x.main ? `MAIN MODEL (has the page: ${x.has})` : JSON.stringify({ ...x, t: undefined }));
  const voices = log.filter((x) => x.voice), asked = log.find((x) => x.main);
  check("the second voice speaks first, within 4 s of sending", /looking for the bean/.test(voices[0]?.voice) && voices[0].t - asked?.t < 4000);
  check("nothing is ever said with the mic open", voices.every((v) => !v.mic));
  check("what was said meanwhile is acknowledged, then sent", voices.some((v) => /next|right after/.test(v.voice)) && log.filter((x) => x.main).length > 2);
  check("the real answer is spoken", voices.some((v) => /seven miles/.test(v.voice)));
  check("the main model is told someone is keeping them company", /already told them/.test(asked?.main));
  check("the book was noted as talked about, on page 14 and nowhere else new", await t.ev(`JSON.stringify(JSON.parse(localStorage.getItem("cc_coverage_${UID}")).books["${BOOK.id}"].m.talked)`) === "[[14,14],[31,33]]", await t.ev(`localStorage.getItem("cc_coverage_${UID}")`));
  if (t.errors.length) check("no page errors", false, t.errors.join());
  await t.close();
};

const map = async ([n, w, h, touch]) => {
  const t = await open(w, h, touch);
  await t.until(press("Library"), 5000); await sleep(500);
  const shelf = await t.ev(press("All", false)); await sleep(900);
  const card = await t.until(press("Walden", false), 4000); await sleep(400);
  await t.ev(press("Info", false)); await sleep(700);
  const SEC = `document.querySelector('[aria-label="What you have covered"]')`;
  if (!(await t.until(`!!${SEC}`, 3000))) { check(`${n}: the map opens`, false, JSON.stringify({ shelf, card })); await t.shot(`${out}/map-${n}.png`); return t.close(); }
  await t.ev(`${SEC}.scrollIntoView({ block: 'start' })`); await sleep(300); await t.shot(`${out}/map-${n}.png`);
  check(`${n}: fits, nothing cut off sideways`, await t.ev(`(() => { const r = ${SEC}.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth + 1 && ${SEC}.scrollWidth <= ${SEC}.clientWidth + 1; })()`));
  const count = () => t.ev(`${SEC}.innerText.match(/(\\d+) of/)?.[1]`);
  const was = Number(await count());
  await t.ev(press("Mark Chapter 6 as read")); await sleep(300);
  check(`${n}: marking a chapter read adds its 10 pages`, Number(await count()) === was + 10, `${was} -> ${await count()}`);
  await t.ev(press("Mark Chapter 6 as not read")); await sleep(300);
  check(`${n}: and takes them away again`, Number(await count()) === was);
  if (t.errors.length) check(`${n}: no page errors`, false, t.errors.join());
  await t.close();
};
await Promise.all([talk(), ...[["956x506", 956, 506, false], ["476x506", 476, 506, false], ["360x740", 360, 740, true]].map(map)].map((p) => p.catch((e) => check("ran", false, e.stack))));
await b.close(); s.close();
console.log(failed ? `${failed} FAILED` : "all good"); process.exit(failed ? 1 : 0);
