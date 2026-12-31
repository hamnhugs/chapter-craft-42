// Screen-fit audit: opens every screen and every popup it can reach in the
// real app (signed in, against the stand-in backend in browser.mjs), then
// resizes the window through SIZES with it open and records what breaks.
//
//   NODE_ENV=development npx vite build --outDir /tmp/fit   (keeps the labs)
//   node docs/screen-fit/audit.mjs /tmp/fit out.json [place-filter] [--shots dir]
import fs from "node:fs";
import { serve, launch, openTab, sleep, trace } from "./browser.mjs";

const [dir, out, ...rest] = process.argv.slice(2);
const shotsAt = rest.indexOf("--shots") >= 0 ? rest[rest.indexOf("--shots") + 1] : null;
const only = rest[0] && !rest[0].startsWith("--") ? rest[0] : null;
if (shotsAt) fs.mkdirSync(shotsAt, { recursive: true });

// w, h, touch. 320 wide and 256 tall are the WCAG 2.2 reflow sizes; 956x506
// and 476x506 are a 1080p laptop at 2x scale, whole and half.
export const SIZES = [
  [320, 568, 1], [360, 640, 1], [412, 915, 1], [476, 506, 0], [640, 360, 1], [768, 1024, 1], [844, 390, 1],
  [956, 506, 0], [1024, 640, 0], [1280, 256, 0], [1280, 720, 0], [1440, 900, 0], [1920, 1080, 0], [2560, 1440, 0],
];

const dock = (name) => `document.querySelector('[data-mobile-nav] button[aria-label="${name}"]')?.click()`;
const byText = (t, scope = "body") => `[...document.querySelectorAll('${scope} button, ${scope} a, ${scope} [role=tab]')].find(b => (b.ariaLabel || b.textContent).includes(${JSON.stringify(t)}))?.click()`;
const PLACES = [
  { n: "chat", hash: "#/", prep: [dock("Chat")] },
  { n: "library", hash: "#/", prep: [dock("Library")] },
  { n: "read", hash: "#/", prep: [dock("Read")] },
  { n: "notebooks", hash: "#/", prep: [dock("Notebooks")] },
  { n: "settings", hash: "#/", prep: [byText("Settings", "header")] },
  { n: "admin-tab", hash: "#/", prep: [byText("Admin", "header")] },
  { n: "models", hash: "#/models" },
  { n: "memory-guide", hash: "#/memory-guide" },
  { n: "admin-page", hash: "#/admin" },
  { n: "auth", hash: "#/auth", signedOut: 1 },
  { n: "welcome", hash: "#/", welcome: 1, still: 1 },
  { n: "setup", hash: "#/", wizard: 1, still: 1 },
  { n: "lab-library", hash: "#/arena-lab?library", signedOut: 1 },
  { n: "lab-reader", hash: "#/arena-lab?reader&html", signedOut: 1 },
  { n: "lab-notebooks", hash: "#/arena-lab?notebooks", signedOut: 1 },
  { n: "lab-richnotes", hash: "#/arena-lab?richnotes", signedOut: 1 },
  { n: "lab-richchat", hash: "#/arena-lab?richchat&tab=Chat", signedOut: 1 },
  { n: "lab-tables", hash: "#/arena-lab?tables&tab=Chat", signedOut: 1 },
  { n: "lab-widgets", hash: "#/arena-lab?widgets&tab=Chat", signedOut: 1 },
  { n: "lab-paper", hash: "#/arena-lab?paper", signedOut: 1 },
  { n: "lab-setup1", hash: "#/arena-lab?onboarding&step=connect", signedOut: 1, still: 1 },
  { n: "lab-setup1-ways", hash: "#/arena-lab?onboarding&step=connect", signedOut: 1, still: 1, prep: [`document.querySelector('.su-other summary')?.click()`] },
  { n: "lab-setup2", hash: "#/arena-lab?onboarding&step=brain", signedOut: 1, still: 1 },
];

const POP = `[role=dialog],[role=alertdialog],[role=menu],[role=listbox]`;
const PAGE = `(() => {
  if (!document.getElementById('fit-still')) { const st = document.createElement('style'); st.id = 'fit-still'; st.textContent = '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition:none!important} canvas,video{visibility:hidden!important}' + (${!shotsAt} ? 'html{opacity:0!important}' : ''); document.head.append(st); }
  window.__pops = () => [...document.querySelectorAll('${POP}')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && getComputedStyle(e).visibility !== 'hidden' && !e.closest('.cc-coach') && !e.parentElement.closest('[role=dialog]'); });
  const name = (e) => { const t = (e.getAttribute('aria-label') || e.textContent || e.getAttribute('placeholder') || '').trim().replace(/\\s+/g, ' ').slice(0, 42); return e.tagName.toLowerCase() + ' "' + t + '"'; };
  window.__measure = (touch) => {
    document.querySelectorAll('#root details:not([open])').forEach(d => { d.open = true; }); // measure what is folded away too
    const vw = innerWidth, vh = innerHeight, pops = __pops(), root = pops[pops.length - 1] || document.querySelector('#root');
    const isPop = pops.length > 0, found = new Map();
    const add = (k, e, d) => { const key = k + '|' + name(e); if (!found.has(key)) found.set(key, { k, what: name(e), d }); };
    if (isPop) { const r = root.getBoundingClientRect(); if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) add('popup-outside', root, [r.left, r.top, r.right - vw, r.bottom - vh].map(Math.round).join(',')); }
    else if (document.documentElement.scrollWidth > vw + 1) add('page-sideways', root, document.documentElement.scrollWidth - vw);
    const doc = document.scrollingElement, docScrolls = !isPop && doc.scrollHeight > vh + 1 && !/hidden|clip/.test(getComputedStyle(doc).overflowY + getComputedStyle(document.body).overflowY);
    const cs = new Map(), style = (e) => { let s = cs.get(e); if (!s) cs.set(e, s = getComputedStyle(e)); return s; };
    for (const e of [root, ...root.querySelectorAll('*')]) {
      const s = style(e); if (s.display === 'none' || s.visibility === 'hidden') continue;
      const scrollsY = /auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1;
      if (e.clientWidth > 0 && /auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2 && (scrollsY || e === root) && !e.closest('pre,textarea,[aria-hidden=true]')) add('sideways', e, e.scrollWidth - e.clientWidth);
      if (scrollsY && e.clientHeight < 72 && e.scrollHeight > 140 && e.clientWidth > 120 && !/TEXTAREA|PRE/.test(e.tagName)) add('squeezed', e, e.clientHeight + ' of ' + e.scrollHeight);
      const act = e.matches('button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=menuitem],[role=switch],[role=tab],[role=checkbox]');
      const text = !act && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim().length > 1);
      if (!act && !text) continue;
      if (!act && /material-symbols/.test(e.className)) continue; // an icon's name is longer than its glyph
      if (e.closest('[aria-hidden=true],[inert],.sr-only,.cc-ribbon,.cc-coach,[data-sonner-toaster]') || (isPop ? false : e.closest('[data-radix-popper-content-wrapper]'))) continue;
      const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) continue;
      let L = r.left, R = r.right, T = r.top, B = r.bottom, sx = false, sy = docScrolls, seen = true, held = [], fixed = s.position === 'fixed';
      if (text && s.overflowX === 'hidden' && s.textOverflow !== 'ellipsis' && s.webkitLineClamp === 'none' && e.scrollWidth > e.clientWidth + 2 && !e.closest('.truncate,.line-clamp-1,.line-clamp-2,.line-clamp-3')) add('text-cut', e, e.scrollWidth - e.clientWidth);
      for (let p = e.parentElement; p; p = p.parentElement) {
        const q = style(p); if (+q.opacity === 0 && p !== document.documentElement) { seen = false; break; }
        if (!fixed && (q.overflowX !== 'visible' || q.overflowY !== 'visible')) {
          const c = p.getBoundingClientRect();
          if (c.height < 3 || c.width < 3) { seen = false; break; } // inside a closed section
          // Shortened with "…" on purpose: from here out only the visible part counts.
          if (q.overflowX !== 'visible' && (q.textOverflow === 'ellipsis' || q.webkitLineClamp !== 'none')) { L = Math.max(L, c.left); R = Math.min(R, c.right); T = Math.max(T, c.top); B = Math.min(B, c.bottom); continue; }
          if (/auto|scroll/.test(q.overflowX)) sx = sx || p.scrollWidth > p.clientWidth + 1;
          else if (!sx && q.overflowX !== 'visible' && (R > c.right + 2 || L < c.left - 2) && q.textOverflow !== 'ellipsis' && q.webkitLineClamp === 'none') { held.push([act ? 'control-cut' : 'text-cut', Math.round(Math.max(R - c.right, c.left - L))]); L = Math.max(L, c.left); R = Math.min(R, c.right); }
          if (/auto|scroll/.test(q.overflowY)) sy = sy || p.scrollHeight > p.clientHeight + 1;
          else if (act && !sy && (B > c.bottom + 3 || T < c.top - 3) && q.webkitLineClamp === 'none') held.push(['control-unreachable', Math.round(Math.max(B - c.bottom, c.top - T))]);
        }
        if (q.position === 'fixed') { fixed = true; }
        if (p === root && isPop) break;
      }
      if (!seen || +s.opacity === 0 || !e.checkVisibility()) continue; // also: inside a closed <details>
      for (const [k, d] of held) add(k, e, d);
      if (!sx && (R > vw + 2 || L < -2)) add(act ? 'control-off-side' : 'text-off-side', e, Math.round(Math.max(R - vw, -L)));
      if (!sy && act && (B > vh + 2 || T < -2)) add('control-off-end', e, Math.round(Math.max(B - vh, -T)));
      if (act && touch && (r.width < 23.5 || r.height < 23.5) && s.display !== 'inline' && !e.matches('input[type=checkbox],input[type=radio],input[type=range]')) add('tiny-target', e, Math.round(r.width) + 'x' + Math.round(r.height));
    }
    return [...found.values()].slice(0, 40);
  };
  window.__heads = () => [...document.querySelectorAll('#root h1,#root h2,#root h3')].map(h => h.textContent).join('|').slice(0, 300);
  window.__triggers = () => { const pops = __pops(), root = pops[pops.length - 1] || document.querySelector('#root');
    return [...root.querySelectorAll('button,[role=menuitem],[role=button]')].filter(b => { const r = b.getBoundingClientRect(); return r.width > 3 && r.height > 3 && !b.disabled && !b.closest('[data-mobile-nav]') && b.getAttribute('data-disabled') === null; }); };
  window.__label = (b) => (b.getAttribute('aria-label') || b.textContent || b.title).trim().replace(/\\s+/g, ' ').slice(0, 60);
})()`;
const SKIP = /sign out|log out|close|cancel|dismiss|\bdictate|hands-free|^back$|google|speak|record|play|listen/i;
const press = `{ const o = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }; b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); b.dispatchEvent(new PointerEvent('pointerdown', o)); b.dispatchEvent(new PointerEvent('pointerup', o)); b.click(); }`;

const stopAt = Date.now() + Number(process.env.BUDGET || 60) * 1000; const unvisited = [];
const results = [], pageErrors = new Set();
const s = await serve(dir), b = await launch();

function save() {
  const seen = new Set(); const uniq = results.filter((r) => { const k = r.place + r.view; return !seen.has(k) && seen.add(k); }).sort((a, c) => (a.place + a.view).localeCompare(c.place + c.view));
  fs.writeFileSync(out, JSON.stringify({ sizes: SIZES, views: uniq, unvisited, pageErrors: [...pageErrors] }, null, 1));
  return uniq;
}
async function open(t, place) {
  await t.size(1440, 900); await t.goto(place.hash);
  await t.ev(PAGE);
  for (const p of place.prep ?? []) { await t.ev(p); await sleep(150); }
  await sleep(place.still ? 700 : 400);
}
/** Back to the screen's first state: by its own dock button where it has one, by reloading otherwise. */
async function reset(t, place) {
  if (place.prep && place.n !== "settings" && await t.ev(`__pops().length === 0 && location.hash.length < 3`).catch(() => false)) { await t.ev(place.n === "chat" ? dock("Library") : dock("Chat")); await sleep(60); for (const p of place.prep) await t.ev(p); await sleep(200); }
  else await open(t, place);
}
async function sweep(t, place, label) {
  const row = { place: place.n, view: label, sizes: {} };
  for (const [w, h, touch] of SIZES) {
    await t.size(w, h, !!touch);
    // A menu belongs beside its button; a resize can leave that button scrolled away.
    await t.ev(`document.querySelector('[aria-haspopup=menu][aria-expanded=true]')?.scrollIntoView({ block: 'nearest' })`).catch(() => {});
    let f = await t.ev(`new Promise(r => { const go = () => setTimeout(() => r(__measure(${!!touch})), 40); let done = 0; const once = () => done++ || go(); requestAnimationFrame(once); setTimeout(once, 250); })`).catch((e) => [{ k: "measure-failed", what: String(e).slice(0, 80) }]);
    if (f?.some((x) => x.k === "popup-outside")) { await sleep(180); f = await t.ev(`__measure(${!!touch})`); } // menus re-place themselves a beat after a resize
    if (f?.length) row.sizes[`${w}x${h}`] = f;
    if (shotsAt && [[320, 568], [956, 506], [1920, 1080], [1280, 256], [476, 506]].some(([a, c]) => a === w && c === h)) await t.shot(`${shotsAt}/${place.n}--${label.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}--${w}x${h}.png`);
  }
  await t.size(1440, 900); await sleep(60);
  results.push(row);
  save();                               // a run cut short still leaves what it measured
}
const esc = async (t) => { for (const type of ["keyDown", "keyUp"]) await t.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); await sleep(220); };

// Work is split by trigger, so one tab-heavy screen doesn't hold up the rest.
const queue = [];
async function newTab(place) {
  const t = await openTab(b.port, s.origin, { signedIn: !place.signedOut, welcome: place.welcome, wizard: place.wizard, seen: ["setup_wizard_done", "cc_reel_moved"] });
  return t;
}
async function run(job) {
  const { place, path: steps, share } = job;
  const t = await newTab(place);
  try {
    await open(t, place);
    if (!share) {                       // first look: the screen itself, then hand out its triggers
      await sweep(t, place, "(screen)");
      if (place.still) return;
      // Rows of look-alikes (18 book cards, 6 empty slots) are sampled: 2 of each kind.
      const labels = await t.ev(`(() => { const n = {}, all = __triggers(), c = {}; for (const b of all) c[b.className] = (c[b.className] || 0) + 1; return [...new Set(all.filter(b => c[b.className] < 6 || (n[b.className + __label(b).replace(/.* — |:.*|\\d+/g, '').slice(0, 10)] = (n[b.className + __label(b).replace(/.* — |:.*|\\d+/g, '').slice(0, 10)] || 0) + 1) <= 2).map(__label))]; })()`);
      const todo = labels.filter((l) => l && !SKIP.test(l) && (place.n === 'library' || !/^(Choose theme|Admin|Settings)$/.test(l)));
      const n = Math.max(1, Math.ceil(todo.length / 8));
      for (let i = 0; i < n; i++) queue.push({ place, path: [], share: todo.filter((_, k) => k % n === i) });
      return;
    }
    const base = await t.ev(`location.hash + document.querySelector('[data-mobile-nav] [aria-current=page]')?.ariaLabel + __pops().length`);
    const heads = await t.ev(`__heads()`);
    for (const label of share) {
      if (Date.now() > stopAt) { unvisited.push(`${place.n}: ${label}`); continue; }
      const go = `(() => { const b = __triggers().find(b => __label(b) === ${JSON.stringify(label)}); if (!b) return false; ${press} return true; })()`;
      if (!(await t.ev(go).catch(() => false))) continue;
      await t.until(`__pops().length > 0`, 260);
      if (await t.ev(`__pops().length > 0`).catch(() => false)) {
        await sleep(350);
        await sweep(t, place, [...steps, label].join(" › "));
        const isMenu = await t.ev(`__pops().at(-1)?.getAttribute('role') === 'menu'`);
        if (isMenu) {                   // one level deeper: what the menu's rows open
          const items = (await t.ev(`[...new Set(__triggers().map(__label))]`)).filter((l) => l && !SKIP.test(l)).slice(0, 12);
          for (const item of items) {
            if (Date.now() > stopAt) break;
            if (await t.ev(`__pops().length > 0`)) await esc(t);
            await reset(t, place); if (!(await t.ev(go))) break;
            await t.until(`__pops().length > 0`, 600);
            await t.ev(`(() => { const b = __triggers().find(b => __label(b) === ${JSON.stringify(item)}); if (b) ${press} })()`);
            await sleep(500);
            if (await t.ev(`['dialog','alertdialog'].includes(__pops().at(-1)?.getAttribute('role'))`)) { await sleep(300); await sweep(t, place, `${label} › ${item}`); }
          }
          if (await t.ev(`__pops().length > 0`)) await esc(t);
          await reset(t, place); continue;
        }
        await esc(t);
      } else if (await t.ev(`__heads()`).catch(() => heads) !== heads) await sweep(t, place, `${label} (screen)`); // it opened a page or a section instead
      if ((await t.ev(`location.hash + document.querySelector('[data-mobile-nav] [aria-current=page]')?.ariaLabel + __pops().length`).catch(() => "")) !== base || await t.ev(`__heads()`).catch(() => "") !== heads) await reset(t, place);
    }
  } catch (e) { results.push({ place: place.n, view: "(crawl error)", error: String(e).slice(0, 200), sizes: {} }); }
  finally { t.errors.forEach((e) => pageErrors.add(e)); await t.close(); }
}
for (const p of PLACES) if (!only || new RegExp(only).test(p.n)) queue.push({ place: p, path: [] });
let busy = 0;
const started = Date.now();
await Promise.all(Array.from({ length: Number(process.env.TABS || 7) }, async () => {
  for (;;) { const job = queue.shift(); if (job) { busy++; await run(job); busy--; } else if (busy) await sleep(150); else return; }
}));
await b.close(); s.close();

const uniq = save();
const tally = {};
for (const r of uniq) for (const f of Object.values(r.sizes)) for (const x of f) tally[x.k] = (tally[x.k] ?? 0) + 1;
console.log(`${uniq.length} views x ${SIZES.length} sizes in ${Math.round((Date.now() - started) / 1000)}s; ${uniq.filter((r) => Object.keys(r.sizes).length).length} views with findings`, tally, `${pageErrors.size} page errors, ${unvisited.length} triggers not reached`, unvisited.slice(0, 12), uniq.filter((r) => r.error).map((r) => r.place + ": " + r.error));
if (process.env.TRACE) console.log(Object.entries(trace).sort((a, c) => c[1][1] - a[1][1]).slice(0, 12).map(([k, [n, ms]]) => `${Math.round(ms)}ms ${n}x ${k}`).join("\n"));
process.exit(0);
