// Film strips of each theme's bar, from the lab: rows are scenes, left to right is time.
//   npx vite --port 8093 --strictPort &   then   node docs/living-bars/film.mjs <outdir> [theme,theme] [--calm]
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process";
import { launch, openTab, sleep } from "../screen-fit/browser.mjs";
const out = process.argv[2] || "film", origin = process.env.ORIGIN || "http://localhost:8093", calm = process.argv.includes("--calm");
fs.mkdirSync(out, { recursive: true });
const THEMES = (process.argv[3]?.startsWith("--") ? null : process.argv[3])?.split(",") ?? ["bookworm-studio", "aurora", "dexters-lab", "fruit-stripe", "desolate-lab", "scriptorium"];
// name, what to do, when to take pictures (ms after it)
const SCENES = [
  ["rest", "barLab.mood('idle')", [6500]],
  ["speak", "barLab.mood('speak')", [500, 1300, 2200, 3200]],
  ["think", "barLab.mood('think')", [500, 1500, 2600]],
  ["hop", "barLab.mood('idle'); barLab.beat('pet')", [60, 160, 320, 600, 1100]],
  ["spend", "barLab.left(0.35)", [100, 350, 800, 1600]],
  ["touch", "POKE", [60, 250, 500, 900]],
  ["low", "barLab.left(0.1); barLab.mood('speak')", [300, 900, 2200]],
  ["refill", "barLab.mood('idle'); barLab.left(1)", [200, 600, 1300]],
];
const chrome = await launch(); let bad = 0;
const film = async (theme) => {
  const tab = await openTab(chrome.port, origin, { theme });
  await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
  await tab.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 700, deviceScaleFactor: 2, mobile: false });
  await tab.send("Page.navigate", { url: `${origin}/?theme=${theme}${calm ? "&calm" : ""}${process.env.Q ?? ""}#/arena-lab?bars` });
  if (!await tab.until(`!!document.querySelector(".cc-ctx-canvas[data-on]") && !!window.barLab`, 20000)) { console.log(theme, "no bar", tab.errors); bad++; return; }
  await sleep(900);
  const b = await tab.ev(`(() => { const r = document.querySelector("[data-bar-stage]").getBoundingClientRect(); return { x: r.x - 4, y: r.y + 24, width: r.width + 8, height: r.height - 20 }; })()`);
  const rows = [];
  for (const [name, act, at] of SCENES) {
    if (act === "POKE") { const p = await tab.ev(`(() => { const r = document.querySelector(".cc-ctx-track").getBoundingClientRect(); return [r.right - 60, r.y + 6]; })()`); for (const type of ["mousePressed", "mouseReleased"]) await tab.send("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 }); }
    else await tab.ev(act + ";1");
    const t0 = performance.now(), files = [];
    for (const [i, ms] of at.entries()) {
      await sleep(Math.max(0, ms - (performance.now() - t0)));
      const r = await tab.send("Page.captureScreenshot", { format: "png", clip: { ...b, scale: 1 } });
      const f = path.join(out, `.${theme}-${name}-${i}.png`); fs.writeFileSync(f, Buffer.from(r.result.data, "base64")); files.push(f);
    }
    rows.push(files);
  }
  if (tab.errors.length) { bad++; console.log(theme, tab.errors.slice(0, 3)); }
  const all = rows.flat(), n = all.length, cols = 3;
  execFileSync("ffmpeg", ["-v", "error", "-y", ...all.flatMap((f) => ["-i", f]), "-filter_complex", all.map((_, i) => `[${i}]setsar=1[a${i}]`).join(";") + ";" + all.map((_, i) => `[a${i}]`).join("") + `xstack=inputs=${n}:fill=black:layout=${all.map((_, i) => `${i % cols ? Array(i % cols).fill("w0").join("+") : 0}_${Math.floor(i / cols) ? Array(Math.floor(i / cols)).fill("h0").join("+") : 0}`).join("|")}`, path.join(out, `${theme}.png`)]);
  all.forEach((f) => fs.rmSync(f)); console.log(theme, "ok", SCENES.map((s) => `${s[0]}×${s[2].length}`).join(" ")); await tab.close();
};
try { for (let i = 0; i < THEMES.length; i += 3) await Promise.all(THEMES.slice(i, i + 3).map(film)); } finally { await chrome.close(); }
process.exit(bad ? 1 : 0);
