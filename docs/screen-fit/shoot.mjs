// Pictures of one view at several sizes, side by side in time with audit.mjs.
//   node docs/screen-fit/shoot.mjs <build> <prefix> '<hash>' '["button label", ...]' 320x568t,956x506 [signedout] [theme]
import { serve, launch, openTab, sleep } from "./browser.mjs";
const [dir, prefix, hash, steps, sizes, who, theme] = process.argv.slice(2);
const s = await serve(dir), b = await launch();
const t = await openTab(b.port, s.origin, { signedIn: who !== "signedout" && who !== "welcome-out", welcome: who === "welcome", theme, seen: ["setup_wizard_done", "cc_reel_moved"] });
await t.size(1440, 900); await t.goto(hash); await sleep(600);
for (const label of JSON.parse(steps)) {
  const find = `(() => { const pops = [...document.querySelectorAll('[role=dialog],[role=menu]')], root = pops.at(-1) || document; const all = [...root.querySelectorAll('button,[role=menuitem],a,[role=button]')]; const n = (e) => (e.getAttribute('aria-label') || e.textContent).trim(); return all.find(e => n(e) === ${JSON.stringify(label)}) || all.find(e => n(e).includes(${JSON.stringify(label)})); })()`;
  if (!(await t.until(`!!${find}`, 5000))) console.log("not found:", label);
  await t.ev(`{ const b = ${find}; if (b) { const o = { bubbles: true, cancelable: true, button: 0, pointerType: 'mouse' }; b.scrollIntoView({ block: 'center' }); b.dispatchEvent(new PointerEvent('pointerdown', o)); b.dispatchEvent(new PointerEvent('pointerup', o)); b.click(); } }`);
  await sleep(700);
}
for (const z of sizes.split(",")) {
  const [w, h] = z.split("x").map((n) => parseInt(n));
  await t.size(w, h, z.endsWith("t")); await sleep(450);
  await t.shot(`${prefix}-${w}x${h}.png`);
}
if (process.env.EVAL) console.log(await t.ev(process.env.EVAL));
await t.close(); await b.close(); s.close(); process.exit(0);
