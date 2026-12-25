// The saved list, in a real browser: add from the ranking, add from the Saved
// tab's own search, remove, undo, keys, and an id typed in full.
//   node docs/model-picker/saved.mjs   (OUT=dir PORT=8097 THEMES=aurora,…)
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`);
const { chromium } = require("playwright-core");

const OUT = process.env.OUT || "docs/model-picker/shots", PORT = Number(process.env.PORT || 8097);
const ORIGIN = `http://localhost:${PORT}`;
fs.mkdirSync(OUT, { recursive: true });
let vite = null;
try { await fetch(ORIGIN); } catch {
  vite = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });
  for (let i = 0; i < 60; i++) { try { await fetch(ORIGIN); break; } catch { await new Promise((r) => setTimeout(r, 300)); } }
}
const live = await (await fetch("https://openrouter.ai/api/v1/models?sort=top-weekly")).text();
const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--enable-unsafe-swiftshader"] });
const themes = (process.env.THEMES || "bookworm-studio,aurora,dexters-lab,fruit-stripe,desolate-lab,scriptorium").split(",");
const problems = [];
const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*" };

async function run(theme) {
  const ctx = await browser.newContext({ viewport: { width: 956, height: 506 }, deviceScaleFactor: 1.5 });
  await ctx.addInitScript((t) => {
    localStorage.setItem("cc-theme", t);
    window.__said = [];
    if (window.speechSynthesis) window.speechSynthesis.speak = (u) => { window.__said.push(u.text); };
  }, theme);
  await ctx.route("https://openrouter.ai/**", (r) => {
    const u = new URL(r.request().url());
    const send = (status, body) => r.fulfill({ status, contentType: "application/json", headers: cors, body });
    if (u.pathname.endsWith("/endpoints")) return u.pathname.includes("nobody") ? send(404, "{}") : send(200, '{"data":{"endpoints":[]}}');
    if (u.pathname.endsWith("/api/v1/models")) return send(200, live);
    return send(401, "{}");
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push(`${theme}: ${e.message.slice(0, 200)}`));
  const check = (ok, what) => { if (!ok) problems.push(`${theme}: ${what}`); };
  const shot = (n) => page.screenshot({ path: `${OUT}/${theme}-saved-${n}.png` });
  const note = page.locator(".mp-note");
  const tab = (n) => page.locator(".mp-seg button", { hasText: n }).click();
  const names = () => page.locator(".mp-row .mp-row-name .mp-clip").allTextContents();
  const find = page.getByRole("combobox", { name: "Find a model" });
  try {
    await page.goto(`${ORIGIN}/#/arena-lab?chat`);
    await page.locator(".mp-chip").waitFor({ timeout: 30000 });
    // By id or by proper name, whichever the list has loaded for.
    const chip = async () => (await page.locator(".mp-chip-name").textContent()).toLowerCase().replace(/\W+/g, "");
    await page.locator(".mp-chip").click();
    await page.getByRole("button", { name: "Back to the models" }).click();
    await tab("OpenRouter");
    await page.locator(".mp-row").first().waitFor();
    await page.waitForTimeout(200);
    const before = await chip(); // its proper name, now the list is in
    const act = page.locator(".mp-act:not([data-saved])").first();
    const added = (await act.getAttribute("aria-label")).replace("Save ", "");
    await act.click();
    check((await note.textContent()).includes(`Saved ${added}.`), "no word that it was saved");
    check((await chip()) === before, "saving changed the model in use");
    await shot("market");
    await tab("Saved");
    check((await names()).includes(added), "the saved model is not on the Saved tab");
    await find.fill("claude haiku");
    await page.locator(".mp-more").waitFor();
    await shot("search");
    await page.locator(".mp-act:not([data-saved])").first().click();
    await find.fill("");
    const three = await names();
    check(three.length >= 3, `expected 3 saved, got ${three}`);
    await page.waitForTimeout(500);
    await shot("list");
    await page.locator(".mp-line", { hasText: added }).locator(".mp-act").click();
    check(!(await names()).includes(added), "the bin did not remove it");
    await shot("undo");
    await note.getByRole("button", { name: "Undo" }).click();
    check(JSON.stringify(await names()) === JSON.stringify(three), "Undo did not put it back in its place");
    // The one in use: the next one takes over, and Undo hands it back.
    await page.locator(".mp-row[data-current]").click();
    await page.locator(".mp-rows").focus();
    await page.keyboard.press("Delete");
    check(/Chat now uses/.test(await note.textContent()), "no word on what Chat uses now");
    check((await chip()) !== before, "Chat still uses the removed model");
    await note.getByRole("button", { name: "Undo" }).click();
    check((await chip()) === before, "Undo did not restore the model in use");
    await find.fill("nobody/made-this");
    await page.locator(".mp-add").click();
    await page.getByText("no model called").waitFor({ timeout: 4000 });
    await find.fill("openai/gpt-hidden:nitro");
    await page.locator(".mp-add").click();
    await page.getByText("Saved openai/gpt-hidden:nitro.").waitFor({ timeout: 4000 });
    check((await names()).length === three.length + 1, "the typed id was not saved");
    await page.setViewportSize({ width: 390, height: 800 });
    if (await page.locator(".mp-back").isVisible()) await page.locator(".mp-back").click();
    await page.waitForTimeout(200);
    await shot("phone-list");
    await page.locator(".mp-row").first().click();
    await page.waitForTimeout(500);
    await shot("phone-model");
    const over = await page.evaluate(() => { const d = document.querySelector(".mp-dialog"); return d.scrollWidth - d.clientWidth; });
    check(over <= 1, `${over}px sideways overflow`);
    await page.locator('.mp-head [aria-label="Close"]').click();
    // "Repeat the last message", typed: spoken, never sent.
    const replies = await page.locator('[title="Read aloud"]').count();
    if (replies) {
      await page.locator("textarea").first().fill("can you repeat the last message please");
      await page.locator("textarea").first().press("Enter");
      await page.waitForFunction(() => window.__said.length > 0, null, { timeout: 5000 }).catch(() => {}); // no voices here: the app waits 2 s for them
      check((await page.evaluate(() => window.__said.length)) > 0, "repeat said nothing");
      check((await page.locator("textarea").first().inputValue()) === "", "the request stayed in the box");
    } else console.log(`${theme}: no reply in the lab to repeat`);
  } catch (e) { problems.push(`${theme}: ${e.message.split("\n").slice(0, 4).join(" ")}`); await shot("failed").catch(() => {}); }
  await ctx.close();
}
await Promise.all(themes.slice(0, 3).map(run));
await Promise.all(themes.slice(3).map(run));
await browser.close();
if (vite) process.kill(-vite.pid);
console.log(problems.length ? problems.join("\n") : "all checks passed");
process.exit(problems.length ? 1 : 0);
