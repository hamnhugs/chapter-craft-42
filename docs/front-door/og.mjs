// Draws public/og.png, the picture shown when the site's link is shared, from
// the built front page itself. Build first, then: node docs/front-door/og.mjs
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`)("playwright-core");
const DIST = path.resolve("dist"), TYPES = { ".html": "text/html", ".js": "text/javascript", ".woff2": "font/woff2", ".png": "image/png" };
const server = http.createServer((q, r) => {
  const f = path.join(DIST, path.normalize(new URL(q.url, "http://x").pathname)), file = f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile() ? f : `${DIST}/index.html`;
  r.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" }); fs.createReadStream(file).pipe(r);
}).listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium" });
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.addStyleTag({ content: `
  .fd-top a:last-child, .fd-go, .fd-tries, .fd-dock { display: none !important; }
  .fd-top, .fd-hero { max-width: none !important; } .fd-hero { grid-template-columns: 690px 1fr !important; gap: 40px !important; padding: 0 3rem 2rem !important; height: 560px; }
  #front h1 { font-size: 150px !important; width: 690px; } .fd-lead { font-size: 27px !important; max-width: 36rem !important; }
  .fd-stage .fd-worm { width: 18rem !important; margin-right: 0 !important; } .fd-stage { grid-template-columns: 1fr !important; justify-items: center; } .fd-hi { display: none; }
  .fd-stage .fd-ask { width: 100%; } .fd-send { display: none; }` });
await page.waitForTimeout(700 + 430 + 200); // the headline is on its second word
await page.screenshot({ path: "public/og.png" });
await browser.close(); server.close();
