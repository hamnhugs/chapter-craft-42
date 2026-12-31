// What each bar costs: ms of main thread per frame while the worm talks, at 1/6
// CPU, with the bar and without it; and that everything stops when it is quiet.
//   (dev server on 8093)  node docs/living-bars/speed.mjs [width]
import { launch, openTab, sleep } from "../screen-fit/browser.mjs";
const origin = process.env.ORIGIN || "http://localhost:8093", W = Number(process.argv[2] || 366), SLOW = 6;
const chrome = await launch(); let bad = 0; const quiet = [];
try {
  // Frame times one theme at a time; the waiting for quiet, all together.
  for (const theme of ["bookworm-studio", "aurora", "dexters-lab", "fruit-stripe", "desolate-lab", "scriptorium"]) {
    const tab = await openTab(chrome.port, origin, { theme });
    await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await tab.send("Emulation.setDeviceMetricsOverride", { width: Math.max(390, W + 24), height: 700, deviceScaleFactor: 2, mobile: false });
    // Time every frame callback, by whose it is: the bar's loop is named "barLoop".
    await tab.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const raf = requestAnimationFrame.bind(window); window.cost = {}; window.frames = 0; window.requestAnimationFrame = (f) => raf((t) => { const a = performance.now(); f(t); const c = (cost[f.name] ??= [0, 0]); c[0]++; c[1] += performance.now() - a; frames++; }); })()` });
    await tab.send("Page.navigate", { url: `${origin}/?theme=${theme}&w=${W}#/arena-lab?bars` });
    if (!await tab.until(`!!document.querySelector(".cc-ctx-canvas[data-on]") && !!window.barLab`, 20000)) { console.log(theme, "no bar"); bad++; continue; }
    await tab.send("Emulation.setCPUThrottlingRate", { rate: SLOW });
    await tab.ev(`barLab.mood("speak");1`); await sleep(800); await tab.ev(`cost = {};1`); await sleep(2500);
    const c = await tab.ev(`cost`), ms = (k) => (c[k] ? c[k][1] / c[k][0] : 0);
    await tab.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    quiet.push((async () => {
      await tab.ev(`barLab.mood("idle");1`); await sleep(9000); await tab.ev(`cost = {};1`); await sleep(1000);
      const after = await tab.ev(`(cost.barLoop?.[0] ?? 0)`), rest = await tab.ev(`Object.entries(cost).map(([k, v]) => k + " " + v[0]).join(", ")`);
      if (after > 10 || !c.barLoop || ms("barLoop") > 8) bad++;
      console.log(theme.padEnd(16), `bar ${ms("barLoop").toFixed(2)} ms a frame at 1/${SLOW} CPU, worm ${ms("frame").toFixed(2)} ms, ${(c.barLoop?.[0] / 2.5).toFixed(0)} fps; bar frames in the quiet second: ${after} (all: ${rest || "none"})`, tab.errors.join(" "));
      await tab.close();
    })());
  }
  await Promise.all(quiet);
} finally { await chrome.close(); }
process.exit(bad ? 1 : 0);
