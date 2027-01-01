// The library's sounds in a real browser: swipe, open, close. Run with
//   node docs/shelf-gallery/drive.mjs docs/sounds/library.mjs phone,desk
export default async (t, v) => {
  await t.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__snd = []; for (const k of ["createOscillator", "createBufferSource"]) { const real = BaseAudioContext.prototype[k]; BaseAudioContext.prototype[k] = function () { window.__snd.push([k === "createOscillator" ? "note" : "page", Math.round(performance.now()), this.state]); return real.call(this); }; }` });
  await t.send("Page.reload"); await t.sleep(500);
  await t.until("document.querySelector('.cc-case[data-active]')", 40000); await t.sleep(900);
  const took = async () => JSON.parse(await t.ev("(() => { const s = window.__snd; window.__snd = []; return JSON.stringify({ notes: s.filter((x) => x[0] === 'note').length, pages: s.filter((x) => x[0] === 'page').length, state: s[0]?.[2] }); })()"));
  const ok = (n, good, got) => console.log(`[${v.name ?? t.name}] ${good ? "ok  " : "FAIL"} ${n}`, good ? "" : JSON.stringify(got));
  let s = await took(); ok("silent until something is done", s.notes === 0, s);
  await t.tap("document.querySelector('[aria-label=\"Next shelf\"]')"); await t.sleep(900); await took();
  await t.tap("document.querySelector('[aria-label=\"Next shelf\"]')"); await t.sleep(900);
  s = await took(); ok("one shelf on, one note", s.notes === 2 && s.pages === 0, s);
  await t.tap("document.querySelector('.cc-case[data-active]')"); await t.sleep(1200);
  s = await took(); ok("opening: pages and two notes", s.notes === 4 && s.pages === 5, s);
  await t.tap("document.querySelector('[data-back]')"); await t.sleep(1000);
  s = await took(); ok("closing: pages and two notes", s.notes === 4 && s.pages === 4, s);
  await t.ev("localStorage.setItem('send_sound', 'false')"); await t.send("Page.reload"); await t.sleep(500);
  await t.until("document.querySelector('.cc-case[data-active]')", 40000); await t.sleep(900);
  await t.tap("document.querySelector('[aria-label=\"Previous shelf\"]')"); await t.sleep(700); await t.tap("document.querySelector('.cc-case[data-active]')"); await t.sleep(900);
  s = await took(); ok("switched off, nothing", s.notes === 0 && s.pages === 0, s);
};
