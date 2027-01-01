// Frame times while swiping and opening. URL_=…?library&many for 40 shelves, 600 books.
// SLOW=4 slows the processor, which is roughly a cheap phone.
const meter = `(() => { const f = []; let last = performance.now(), on = true; const g = (t) => { f.push(t - last); last = t; if (on) requestAnimationFrame(g); }; requestAnimationFrame(g); window.__stop = () => { on = false; const s = f.slice(2).sort((a, b) => a - b); return JSON.stringify({ frames: s.length, p50: +s[s.length >> 1].toFixed(1), p95: +s[Math.floor(s.length * 0.95)].toFixed(1), worst: +s.at(-1).toFixed(1), over34: s.filter(x => x > 34).length }); }; })()`;
export default async (t, v) => {
  await t.until("document.querySelector('.cc-case[data-active]')", 45000); await t.sleep(1200);
  await t.send("Emulation.setCPUThrottlingRate", { rate: Number(process.env.SLOW || 1) });
  const run = async (what, f) => { await t.ev(meter); await f(); console.log(`[${v.n}] ${what} ${await t.ev("window.__stop()")}`); };
  await run("glide across 8", async () => { await t.ev("document.querySelector('.cc-case[data-active]').focus()"); for (let i = 0; i < 8; i++) { await t.key("ArrowRight", "ArrowRight", 39); await t.sleep(90); } await t.sleep(900); });
  // Eight steps can end on the empty "New shelf" place: open a real one.
  await t.key("Home", "Home", 36); await t.sleep(1200); await t.key("ArrowRight", "ArrowRight", 39); await t.sleep(1000);
  await run("open", async () => { await t.ev("document.querySelector('.cc-case[data-active]').click()"); await t.sleep(1100); });
  if (!await t.ev("!!document.querySelector('.cc-open [data-book]')")) throw new Error("no shelf with books was opened");
  await run("close", async () => { await t.ev("document.querySelector('[data-back]').click()"); await t.sleep(900); });
};
