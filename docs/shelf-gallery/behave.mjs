// What the gallery must do, in the real page with real input. Prints ok / FAIL.
//   node docs/shelf-gallery/drive.mjs docs/shelf-gallery/behave.mjs phone,desk
const Q = (s) => `document.querySelector(${JSON.stringify(s)})`;
const active = (t) => t.ev(`${Q(".cc-case[data-active]")}?.dataset.case`);
const centred = `(() => { const c = document.querySelector('.cc-case[data-active]').parentElement.getBoundingClientRect(), t = document.querySelector('.cc-gallery-track').getBoundingClientRect(); return Math.abs(c.left + c.width / 2 - t.left - t.width / 2) < 1.5; })()`;
const still = "!document.querySelector('.cc-stage[data-flying]')";
const inGallery = `!${Q(".cc-open")} && ${still}`;
export default async (t, v) => {
  const ok = (what, pass, note = "") => console.log(`[${v.n}] ${pass ? "ok  " : "FAIL"} ${what}${pass ? "" : ` ${note}`}`);
  const openIt = async (id) => { await t.tap(Q(`[data-case="${id}"]`)); await t.until(`${Q(".cc-open")} && ${still}`, 4000); };
  const closeIt = async () => { await t.tap(Q("[data-back]")); return t.until(inGallery, 3000); };
  await t.until(Q(".cc-case[data-active]"), 40000); await t.sleep(700);

  // swiping
  const [x, y] = await t.at(Q(".cc-gallery-track"));
  const a0 = await active(t);
  await t.drag(x + 90, y, v.touch ? -60 : -120, 0, 90);
  await t.sleep(1000);
  const a1 = await active(t);
  ok("a flick goes to another shelf and lands centred", a1 !== a0 && await t.ev(centred), `${a0} → ${a1}`);
  ok("a flick does not open anything", await t.ev(`!${Q(".cc-open")}`));
  if (!v.touch) { await t.drag(x, y, -40, 0, 250, 200); await t.sleep(700); ok("a small slow drag goes back", await active(t) === a1 && await t.ev(centred)); }
  await t.ev(`${Q(".cc-case[data-active]")}.focus()`);
  await t.key("Home", "Home", 36); await t.sleep(900); const home = await active(t);
  await t.key("ArrowRight", "ArrowRight", 39); await t.key("ArrowRight", "ArrowRight", 39); await t.sleep(900);
  ok("two quick arrows go two shelves, focus follows", await active(t) === "lab-shelf-0" && await t.ev("document.activeElement.dataset.case") === "lab-shelf-0", `${home} → ${await active(t)}`);

  // opening and closing
  await openIt("lab-shelf-0");
  ok("tap opens the shelf with its books", await t.ev("document.querySelectorAll('.cc-open [data-book]').length") === 3);
  ok("cards end exactly at rest", await t.ev("[...document.querySelectorAll('.cc-open [data-book]')].every(e => getComputedStyle(e).transform === 'none' && !e.querySelector('[data-hinge]'))"));
  await t.tap(Q(".cc-open [data-book]")); ok("a landed book answers a tap", await t.until(Q(".cc-card-menu"), 1500)); await t.key("Escape", "Escape", 27); await t.sleep(300);
  ok("Escape closes only the menu", await t.ev(`!!${Q(".cc-open")}`));
  await closeIt();
  ok("closing returns to the same shelf", await active(t) === "lab-shelf-0" && await t.ev(centred));
  ok("every book is back on its plank", await t.ev("[...document.querySelectorAll('[data-seat],[data-plaque]')].every(e => e.style.visibility !== 'hidden')"));

  // a neighbour
  await t.ev("document.querySelector('[data-case=\"lab-shelf-1\"]').click()"); await t.until(`${Q(".cc-open")} && ${still}`, 4000);
  ok("a shelf at the side opens too", await t.ev(`${Q(".cc-open")}?.dataset.openShelf`) === "lab-shelf-1"); await closeIt();
  ok("…and is the middle one afterwards", await active(t) === "lab-shelf-1" && await t.ev(centred), await active(t));

  // changing your mind
  await t.tap(Q('[data-case="lab-shelf-1"]')); await t.until(Q(".cc-stage[data-flying]"), 2000); await t.sleep(150);
  // Frame by frame, as it is drawn: after turning back, no step may be bigger
  // than the flight's own fastest (a whole flight is a few hundred pixels).
  const steps = JSON.parse(await t.ev(`(async () => { const xs = []; let back = -1; const t0 = performance.now(); await new Promise((done) => { const f = (now) => { const e = document.querySelector('.cc-open [data-book]'); if (!e || now - t0 > 700) return done(); xs.push([now, e.getBoundingClientRect().left]); if (back < 0 && now - t0 > 40) { back = xs.length - 1; document.querySelector('[data-back]').click(); } requestAnimationFrame(f); }; requestAnimationFrame(f); }); const v = xs.slice(1).map((p, i) => Math.abs(p[1] - xs[i][1]) / Math.max(1, (p[0] - xs[i][0]) / 16.7)); return JSON.stringify({ worst: Math.max(0, ...v.slice(Math.max(0, back))), drawn: xs.length }); })()`));
  ok("turning back mid-flight does not jump", steps.worst < 75 && steps.drawn > 4, JSON.stringify(steps));
  ok("…and ends in the gallery", await t.until(inGallery, 2500));
  for (let i = 0; i < 6; i++) { await t.ev(`(${Q(".cc-open [data-back]")} || ${Q(".cc-case[data-active]")}).click()`); await t.sleep(70 + i * 45); }
  await t.sleep(1500);
  ok("mashing it leaves nothing behind", await t.ev(`${still} && !${Q("[data-hinge],[data-flying]")} && document.querySelectorAll('.cc-open').length <= 1`));
  if (await t.ev(`!!${Q(".cc-open")}`)) await closeIt();

  // the phone's Back button
  if (v.touch) { await openIt("lab-shelf-1"); await t.ev("history.back()"); ok("Back closes the shelf and stays in the app", await t.until(inGallery, 2500) && await t.ev("location.hash.includes('library')")); }

  // Ask Chat
  await openIt("lab-shelf-1");
  await t.tap(t.btn("Ask Chat")); ok("Ask Chat lets you choose first", await t.until(Q(".cc-pick"), 1500)); await t.sleep(300); await t.shot("pick");
  await t.key("Escape", "Escape", 27); await t.sleep(200); ok("Escape stops choosing, shelf stays open", await t.ev(`!${Q(".cc-pick")} && !!${Q(".cc-open")}`));
  await closeIt();

  // a new shelf, filled
  await t.ev(`${Q('[data-case="__new__"]')}.click()`); await t.until(Q("[aria-label='New shelf name']"), 2000); await t.sleep(600);
  await t.send("Input.insertText", { text: "Physics" }); await t.shot("naming"); await t.key("Enter", "Enter", 13); 
  ok("a new shelf opens ready to fill", await t.until(`${Q(".cc-open h2")}?.textContent.includes('Physics') && ${Q(".cc-pick")}`, 2000));
  await t.sleep(500); for (const n of [1, 2]) { await t.tap(`document.querySelectorAll('.cc-pick')[${n}]`); await t.sleep(150); } await t.shot("adding");
  await t.tap(t.btn("Done")); await t.sleep(400);
  ok("the books are on it", await t.ev("document.querySelectorAll('.cc-open [data-book]').length") === 2); await closeIt();
  ok("the new shelf is in the middle", await t.ev("document.querySelector('.cc-case[data-active] .cc-case-name').textContent") === "Physics" && await t.ev(centred));

  // everything else is still there
  await t.ev(`${Q('[data-case="__all__"]')}.click()`); await t.until(`${Q(".cc-open")} && ${still}`, 4000); await t.sleep(200); await t.shot("all");
  ok("All books has sorting and filters", await t.ev(`!!${Q("[aria-label^='Sort books']")} && !!${Q(".cc-use-row")}`));
  await t.ev("[...document.querySelectorAll('.cc-open [data-book]')].at(-1).scrollIntoView()"); await t.sleep(300);
  ok("closes from far down the page", await closeIt() && await t.ev(centred));
  await t.ev(`${Q("input[type=search]")}.focus()`); await t.send("Input.insertText", { text: "design" }); await t.sleep(500);
  ok("searching shows results", await t.ev(`!${Q(".cc-stage")} && document.querySelectorAll('[data-deck-card]').length > 0`)); await t.shot("search");
};
