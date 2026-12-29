// Note dates in every theme and size, through the dev-only labs.
//   npx vite --port 5241 &   then   PORT=5241 OUT=/some/dir node docs/chat-fixes/shoot-notes.mjs
import { launch, openTab, sleep } from "../screen-fit/browser.mjs";
import fs from "node:fs";
const OUT = process.env.OUT, ORIGIN = `http://localhost:${process.env.PORT || 5241}`;
fs.mkdirSync(OUT, { recursive: true });
const b = await launch(), t = await openTab(b.port, ORIGIN, { signedIn: false, seen: ["setup_wizard_done", "cc_reel_moved"] });
const click = (txt) => t.ev(`(() => { const e = [...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(txt)})); e?.click(); return !!e; })()`);
const fits = `(() => { const bad = [...document.querySelectorAll('time')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.right > innerWidth + 1 || r.left < 0); }).length; return JSON.stringify({ dates: [...document.querySelectorAll('time [aria-hidden]')].map(e => e.textContent), offscreen: bad, pageX: document.documentElement.scrollWidth > innerWidth }); })()`;
for (const theme of (process.env.THEMES || "bookworm-studio,scriptorium,dexters-lab,desolate-lab,fruit-stripe,aurora").split(",")) {
  for (const [w, h, touch] of [[360, 780, true], [476, 506, false], [956, 506, false]]) {
    const tag = `${theme}-${w}`;
    await t.size(w, h, touch);
    await t.goto("#/arena-lab?richnotes"); await sleep(300);
    await t.ev(`localStorage.setItem("cc-theme", ${JSON.stringify(theme)}); location.reload()`); await sleep(3500);
    await click("Got it"); await t.ev(`document.querySelector('[aria-label="Close tip"]')?.click()`); await sleep(300);
    console.log(tag, "list", await t.ev(fits)); await t.shot(`${OUT}/${tag}-list.png`);
    await click("Compound interest"); await sleep(1500);
    console.log(tag, "note", await t.ev(fits)); await t.shot(`${OUT}/${tag}-note.png`);
    await t.ev(`document.querySelector('article time')?.closest('button')?.click()`); await sleep(200);
    console.log(tag, "tapped", await t.ev(`document.querySelector('article time [aria-hidden]')?.textContent`));
  }
}
await t.size(360, 780, true); await t.goto("#/arena-lab?reader&found"); await sleep(5000);
await click("Got it"); await t.ev(`document.querySelector('[data-testid="saved-note-card"]')?.scrollIntoView({block:'center'})`); await sleep(400);
console.log("card", await t.ev(`document.querySelector('[data-testid="saved-note-card"]')?.getAttribute('aria-label')`)); await t.shot(`${OUT}/card-360.png`);
await t.close(); await b.close(); process.exit(0);
