// Contact sheets: every film in a rehearsal as a grid of eight frames, drawn by
// the real painter in the real theme colours, so a person can judge them.
//
//   node docs/living-bubbles/sheet.mjs --in /tmp/r1.json --out /tmp/r1 [--theme fruit-stripe] [--only a,b] [--per 3] [--frames 8]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { launch, openTab, serve, sleep } from "../screen-fit/browser.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "../..");
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const dir = fs.mkdtempSync(path.join(process.env.REHEARSE_TMP ?? os.tmpdir(), "sheet-"));
await build({
  stdin: { resolveDir: ROOT, loader: "ts", contents: `
    import { parseFlick } from "@/lib/expression/flick";
    import { paintFlick } from "@/lib/expression/flickPaint";
    import { themeInk } from "@/lib/expression/palette";
    import { getTheme } from "@/lib/themes";
    (window as any).show = async (theme: any, films: any[], n: number) => {
      const def = getTheme(theme), root = document.documentElement;
      root.dataset.theme = theme;
      for (const [k, v] of Object.entries(def.tokens)) root.style.setProperty(k.startsWith("--") ? k : "--" + k, v);
      const face = def.fonts?.display ?? def.fonts?.headline;
      if (def.fonts?.googleFontsHref) { const l = document.createElement("link"); l.rel = "stylesheet"; l.href = def.fonts.googleFontsHref; document.head.append(l); await new Promise((r) => { l.onload = l.onerror = r; setTimeout(r, 3000); }); }
      if (face) { root.style.setProperty("--font-display", face); await Promise.race([document.fonts.load("20px " + face), new Promise((r) => setTimeout(r, 3000))]); }
      const ink = themeInk(), box = document.getElementById("root")!; box.innerHTML = "";
      for (const s of films) {
        const f = parseFlick(s.flick); if (!f) { box.insertAdjacentHTML("beforeend", "<div class=film>" + s.id + ": not read</div>"); continue; }
        const el = document.createElement("div"); el.className = "film";
        const p = document.createElement("p"); p.textContent = s.id + " · " + f.title + " · " + f.ms + " ms — " + (s.direction?.film ?? ""); el.append(p);
        const row = document.createElement("div"); row.className = "row"; el.append(row); box.append(el);
        for (let i = 0; i < n; i++) { const c = document.createElement("canvas"); c.width = 520; c.height = 324; row.append(c); paintFlick(c.getContext("2d")!, 520, 324, f, (f.ms * (i + 0.6)) / n, ink.film); }
      }
      return 1;
    };` },
  bundle: true, format: "iife", outfile: path.join(dir, "sheet.js"), alias: { "@": path.join(ROOT, "src") }, logLevel: "error", loader: { ".png": "dataurl", ".webp": "dataurl", ".svg": "dataurl" }, jsx: "automatic",
});
fs.copyFileSync(path.join(HERE, "sheet.html"), path.join(dir, "index.html"));
fs.copyFileSync(path.join(ROOT, "src/index.css"), path.join(dir, "index.css"));

const raw = JSON.parse(fs.readFileSync(arg("in"), "utf8"));
const only = arg("only", "").split(",").filter(Boolean);
const films = (raw.scenes ?? raw).filter((s) => (s.flick || s.rawFlick) && (!only.length || only.includes(s.id)));
const per = Number(arg("per", 3)), n = Number(arg("frames", 8)), theme = arg("theme", "bookworm-studio");
const s = await serve(dir), b = await launch();
try {
  const tab = await openTab(b.port, s.origin);
  const h = per * (Math.ceil(n / 4) * 167 + 50);
  await tab.size(1080, h);
  await tab.send("Page.navigate", { url: `${s.origin}/index.html` });
  await tab.until("!!window.show", 15000);
  for (let i = 0; i < films.length; i += per) {
    await tab.ev(`show(${JSON.stringify(theme)}, ${JSON.stringify(films.slice(i, i + per))}, ${n})`);
    await sleep(150);
    const file = `${arg("out")}-${theme}-${i / per + 1}.png`;
    await tab.shot(file); console.log(file, films.slice(i, i + per).map((f) => f.id).join(" "));
  }
  if (tab.errors.length) console.log(tab.errors);
} finally { await b.close(); s.close(); fs.rmSync(dir, { recursive: true, force: true }); }
