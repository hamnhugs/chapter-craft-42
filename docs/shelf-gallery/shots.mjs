// Gallery, a shelf mid-flight, the open shelf, and back.
const settled = "!document.querySelector('.cc-stage[data-flying]')";
export default async (t, v) => {
  await t.until("document.querySelector('.cc-case[data-active]')", 30000); await t.sleep(900);
  await t.shot("1-gallery");
  const at = await t.at("document.querySelector('.cc-gallery-track')");
  await t.drag(at[0] + 60, at[1], -v.w * 0.4, 0, 120); await t.sleep(900);
  console.log(`[${v.n}] one flick → ${await t.ev("document.querySelector('.cc-case[data-active]').dataset.case")}`);
  await t.shot("2-swiped");
  await t.ev("document.querySelector('[data-case=lab-shelf-3]').click()");
  await t.until("document.querySelector('.cc-stage[data-flying]')", 3000);
  // Hold the flight at chosen moments, so pictures do not depend on timing.
  for (const ms of [90, 220, 380]) { await t.ev(`document.getAnimations().filter(a => a.effect.target?.closest?.('.cc-stage') && !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).forEach(a => { a.pause(); a.currentTime = ${ms}; })`); await t.sleep(120); await t.shot(`3-flight-${ms}`); }
  await t.ev("document.getAnimations().filter(a => a.effect.target?.closest?.('.cc-stage') && !(a instanceof CSSAnimation) && !(a instanceof CSSTransition)).forEach(a => a.play())");
  await t.until(settled, 4000); await t.sleep(300); await t.shot("4-open");
  await t.tap("document.querySelector('[data-back]')"); await t.sleep(900); await t.until(settled, 3000);
  await t.shot("5-closed");
  console.log(`[${v.n}] overflow: ${await t.ev("document.documentElement.scrollWidth > innerWidth")}, closed: ${await t.ev("!document.querySelector('.cc-open')")}, left behind: ${await t.ev("document.querySelectorAll('[data-flying],[data-hinge]').length")}`);
};
