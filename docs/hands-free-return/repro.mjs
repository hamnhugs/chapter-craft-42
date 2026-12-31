// Does Chat stay put when hands-free ends? Real signed-in app, made-up data,
// headless Chromium at phone size (docs/screen-fit/browser.mjs). ~30 s.
//   node docs/hands-free-return/repro.mjs <build dir> <shots dir>
import fs from "node:fs";
import { serve, launch, openTab, sleep, MIN } from "../screen-fit/browser.mjs";
const [dir, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const UID = MIN.books[0].user_id;
const md = "Here is **what the chapter says**:\n\n1. One idea.\n2. Another idea.\n\n| Idea | Page |\n|---|---|\n| Breath | p. 12 |\n| Calm | p. 29 |\n\n- [ ] read it\n- [x] note it\n\n```js\nconst a = 1;\n```\n\nThe attention is trained by returning it. ".repeat(2);
MIN.chat_messages = Array.from({ length: 16 }, (_, i) => ({ id: `00000000-0000-4000-8000-${String(9000 + i).padStart(12, "0")}`, user_id: UID, role: i % 2 ? "assistant" : "user", content: i % 2 ? md : `Question ${i / 2 + 1} about the book?`, created_at: new Date(Date.now() - (20 - i) * 6e4).toISOString() }));
// Every box a script can scroll but a finger cannot, from the transcript up.
const BOXES = `(() => { const log = document.querySelector('[role=log]'); const r = [];
  for (let e = log?.parentElement; e; e = e.parentElement) { const o = getComputedStyle(e).overflowY; r.push({ el: e.tagName + '.' + String(e.className).slice(0, 44), o, room: e.scrollHeight - e.clientHeight, top: Math.round(e.scrollTop) }); }
  return r.filter(b => b.room > 0 || b.top); })()`;
const CULPRITS = `(() => { const log = document.querySelector('[role=log]'), box = log.parentElement, fl = box.getBoundingClientRect().bottom; return [...box.querySelectorAll('*')].filter(e => { const p = getComputedStyle(e).position; if (p !== 'absolute') return false; let q = e.offsetParent; return (q === box) && e.getBoundingClientRect().bottom > fl + 1; }).slice(0, 6).map(e => e.tagName + '.' + String(e.className?.baseVal ?? e.className).slice(0, 60) + ' +' + Math.round(e.getBoundingClientRect().bottom - fl)); })()`;
const PLACE = `(() => { const w = document.querySelector('[data-worm-stand]')?.getBoundingClientRect(), l = document.querySelector('[role=log]').getBoundingClientRect(), b = document.querySelector('[role=log]').parentElement.getBoundingClientRect(); return { wormOffFloor: w ? Math.round(w.bottom - b.bottom) : null, chatOffBox: Math.round(l.top - b.top), height: innerHeight }; })()`;
const s = await serve(dir), b = await launch();
const run = async (theme) => {
  const t = await openTab(b.port, s.origin, { signedIn: true, theme, seen: ["setup_wizard_done", "cc_reel_moved"] });
  await t.size(412, 800, true); await t.goto("");
  await t.until(`!!document.querySelector('[data-mobile-nav] [aria-label=Chat]')`, 9000);
  await t.ev(`document.querySelector('[data-mobile-nav] [aria-label=Chat]').click()`);
  const ok = await t.until(`document.querySelectorAll('[data-bubble-id]').length > 8`, 9000);
  await sleep(1200);
  const say = async (n) => console.log(theme, "|", n, JSON.stringify(await t.ev(PLACE)), JSON.stringify(await t.ev(BOXES)));
  if (!ok) console.log(theme, "no messages", t.errors);
  await say("start"); console.log(theme, "culprits", JSON.stringify(await t.ev(CULPRITS)));
  await t.shot(`${out}/${theme}-start.png`);
  // The app's own call when a reply lands, at the sizes the phone goes through.
  await t.ev(`document.querySelector('[role=log]').lastElementChild.scrollIntoView({ behavior: 'smooth' })`); await sleep(700);
  await say("after a reply lands"); await t.shot(`${out}/${theme}-reply.png`);
  await t.size(412, 60, true); await sleep(200);
  await t.ev(`document.querySelector('[role=log]').lastElementChild.scrollIntoView()`); await sleep(200);
  await say("tiny window"); await t.size(412, 800, true); await sleep(600);
  await say("back to full size"); await t.shot(`${out}/${theme}-back.png`);
  await t.close();
};
await Promise.all((process.env.THEMES ?? "bookworm-studio,scriptorium,dexters-lab").split(",").map((x) => run(x).catch((e) => console.log(x, "FAILED", e.message))));
await b.close(); s.close(); process.exit(0);
