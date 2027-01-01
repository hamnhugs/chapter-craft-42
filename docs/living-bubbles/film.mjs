// Filmstrips of a staged reply, from the lab. Each picture is a moment; left to right, then down, is time.
//   npx vite --port 8094 --strictPort &
//   node docs/living-bubbles/film.mjs <outdir> [theme,theme] [scene,scene] [width]
import fs from "node:fs"; import path from "node:path"; import { execFileSync } from "node:child_process";
import { launch, openTab, sleep } from "../screen-fit/browser.mjs";
const [out = "film", themes = "bookworm-studio", scenes = "0", width = "560"] = process.argv.slice(2);
const origin = process.env.ORIGIN || "http://localhost:8094", AT = (process.env.AT || "900,1700,2300,2700,3200,3800,5200,6200,7400,9500").split(",").map(Number);
const H = Number(process.env.H || 640), cols = Number(process.env.COLS || 4);
fs.mkdirSync(out, { recursive: true });
const chrome = await launch(); let bad = 0;
try {
  for (const theme of themes.split(",")) {
    const tab = await openTab(chrome.port, origin, { theme });
    await tab.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: process.env.CALM ? "reduce" : "no-preference" }] });
    await tab.send("Emulation.setDeviceMetricsOverride", { width: Number(width), height: H, deviceScaleFactor: 1.25, mobile: false });
    await tab.send("Page.navigate", { url: `${origin}/?theme=${theme}${process.env.Q ?? ""}#/arena-lab?bubbles` });
    if (!await tab.until(`!!window.bubbleLab?.count`, 30000)) { console.log(theme, "no lab", tab.errors); bad++; continue; }
    await sleep(700);
    await tab.ev(`document.querySelector("[data-lab-bar]").remove();1`);
    for (const n of scenes.split(",")) {
      await tab.ev(`bubbleLab.play(${n});1`);
      const t0 = performance.now(), files = [];
      for (const [i, ms] of AT.entries()) {
        await sleep(Math.max(0, ms - (performance.now() - t0)));
        const r = await tab.send("Page.captureScreenshot", { format: "png" });
        const f = path.join(out, `.${theme}-${n}-${i}.png`); fs.writeFileSync(f, Buffer.from(r.result.data, "base64")); files.push(f);
      }
      const sum = (k, d) => (k ? Array(k).fill(d).join("+") : "0");
      execFileSync("ffmpeg", ["-v", "error", "-y", ...files.flatMap((f) => ["-i", f]), "-filter_complex", files.map((_, i) => `[${i}]`).join("") + `xstack=inputs=${files.length}:fill=gray:layout=${files.map((_, i) => `${sum(i % cols, "w0")}_${sum(Math.floor(i / cols), "h0")}`).join("|")}`, path.join(out, `${theme}-${n}.png`)]);
      files.forEach((f) => fs.rmSync(f)); console.log(theme, n, "ok");
    }
    if (tab.errors.length) { bad++; console.log(theme, tab.errors.slice(0, 4)); }
    await tab.close();
  }
} finally { await chrome.close(); }
process.exit(bad ? 1 : 0);
