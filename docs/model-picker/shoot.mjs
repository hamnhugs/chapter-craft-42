// The model picker in a real browser: signs in to a stand-in OpenRouter through
// the real pop-up, picks a model, and photographs every theme. The model list
// is OpenRouter's live one; the account and the usage history are made up.
//   node docs/model-picker/shoot.mjs   (OUT=dir PORT=8096 THEMES=aurora,…)
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(process.env.PLAYWRIGHT_FROM || `${process.env.HOME}/Work/program-launchpad/`);
const { chromium } = require("playwright-core");

const OUT = process.env.OUT || "docs/model-picker/shots", PORT = Number(process.env.PORT || 8096);
const ORIGIN = `http://localhost:${PORT}`;
fs.mkdirSync(OUT, { recursive: true });
let vite = null;
try { await fetch(ORIGIN); } catch {
  vite = spawn("npx", ["vite", "--port", String(PORT), "--strictPort"], { stdio: "ignore", detached: true });
  for (let i = 0; i < 60; i++) { try { await fetch(ORIGIN); break; } catch { await new Promise((r) => setTimeout(r, 300)); } }
}
const live = await (await fetch("https://openrouter.ai/api/v1/models?sort=top-weekly")).text();
const slugs = JSON.parse(live).data.filter((m) => !m.id.includes(":") && !m.id.startsWith("~")).slice(0, 50).map((m) => m.canonical_slug);
const days = Array.from({ length: 30 }, (_, i) => new Date(Date.now() - (30 - i) * 864e5).toISOString().slice(0, 10));
const history = { data: days.flatMap((date, d) => slugs.map((s, k) => ({ date, model_permaslug: s,
  total_tokens: String(Math.round((9e12 / (k + 1)) * (0.45 + 0.02 * d + 0.18 * Math.sin(d * 0.9 + k) + 0.12 * Math.sin(d * 2.1 + k * 3)))) }))), meta: { as_of: new Date().toISOString() } };

const browser = await chromium.launch({ executablePath: "/usr/bin/chromium", args: ["--enable-unsafe-swiftshader"] });
const themes = (process.env.THEMES || "bookworm-studio,aurora,dexters-lab,fruit-stripe,desolate-lab,scriptorium").split(",");
const problems = [];
const json = (body) => ({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: typeof body === "string" ? body : JSON.stringify(body) });

async function run(theme) {
  const ctx = await browser.newContext({ viewport: { width: 956, height: 506 }, deviceScaleFactor: 1.5 });
  await ctx.addInitScript((t) => { localStorage.setItem("cc-theme", t); }, theme);
  let verifierSeen = false;
  await ctx.route("https://openrouter.ai/**", (r) => {
    const u = new URL(r.request().url());
    if (r.request().method() === "OPTIONS") return r.fulfill(json({}));
    if (u.pathname === "/auth") return r.fulfill({ status: 302, headers: { location: `${u.searchParams.get("callback_url")}?code=lab-code&state=${u.searchParams.get("state")}` } });
    if (u.pathname.endsWith("/auth/keys")) { verifierSeen = !!r.request().postDataJSON().code_verifier; return r.fulfill(json({ key: "sk-or-lab" })); }
    if (u.pathname.endsWith("/api/v1/key")) return r.fulfill(json({ data: { usage_daily: 0.12, usage_weekly: 0.94, usage_monthly: 3.2, limit_remaining: 6.8, free_model_daily_requests: { remaining: 38 } } }));
    if (u.pathname.endsWith("/credits")) return r.fulfill(json({ data: { total_credits: 20, total_usage: 7.6 } }));
    if (u.pathname.endsWith("/rankings-daily")) return r.fulfill(json(history));
    if (u.pathname.endsWith("/api/v1/models") && !u.searchParams.has("category")) return r.fulfill(json(live));
    return r.continue();
  });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => problems.push(`${theme}: ${e.message.slice(0, 200)}`));
  const shot = (n) => page.screenshot({ path: `${OUT}/${theme}-${n}.png` });
  const check = (ok, what) => { if (!ok) problems.push(`${theme}: ${what}`); };
  try {
    await page.goto(`${ORIGIN}/#/arena-lab?chat`);
    await page.locator(".mp-chip").waitFor({ timeout: 30000 });
    await page.waitForTimeout(700);
    await shot("chat");
    // Signed out of OpenRouter, so the chip opens on the sign-in.
    await page.locator(".mp-chip").click();
    await page.getByRole("button", { name: "Connect OpenRouter", exact: true }).last().waitFor();
    await page.getByRole("button", { name: "Back to the models" }).click();
    await page.locator(".mp-row").first().waitFor();
    await page.getByRole("combobox", { name: "Find a model" }).fill("claude opus 5.6");
    await page.locator(".mp-row").first().click();
    await page.locator(".mp-foot .mp-cta").click();
    await page.waitForTimeout(600);
    await shot("connect");
    const popup = page.waitForEvent("popup");
    await page.locator(".mp-connect .mp-cta").click();
    const win = await popup;
    await win.waitForEvent("close", { timeout: 8000 }).catch(() => check(win.isClosed(), "the sign-in window did not close itself"));
    await page.locator(".mp-inuse").waitFor({ timeout: 8000 });
    check(verifierSeen, "no verifier sent");
    check(page.url().includes("arena-lab?chat"), "the page navigated away");
    check((await page.locator(".mp-chip-name").textContent()) === "Claude Opus 5.6", "the chip does not show the new model");
    await page.waitForTimeout(350);
    await shot("chosen");
    await page.getByRole("combobox", { name: "Find a model" }).fill("");
    await page.locator(".mp-row").nth(3).click();
    await page.waitForTimeout(2300);
    await shot("wide");
    await page.locator(".mp-model .mp-scroll").evaluate((e) => e.scrollTo(0, 260));
    await shot("wide-prices");
    for (const [name, w, h] of [["half", 476, 506], ["phone", 390, 800]]) {
      await page.setViewportSize({ width: w, height: h });
      await page.waitForTimeout(2300);
      await page.locator(".mp-model .mp-scroll").evaluate((e) => e.scrollTo(0, 0));
      await shot(`${name}-model`);
      await page.locator(".mp-back").click();
      await page.waitForTimeout(150);
      await shot(`${name}-list`);
      const over = await page.evaluate(() => { const d = document.querySelector(".mp-dialog"); return d.scrollWidth - d.clientWidth; });
      check(over <= 1, `${name}: ${over}px sideways overflow`);
      await page.locator(".mp-row").nth(3).click();
    }
  } catch (e) { problems.push(`${theme}: ${e.message.split("\n").slice(0, 3).join(" ")}`); await shot("failed").catch(() => {}); }
  await ctx.close();
}

/** No Bookworm tab to answer: the code is shown to copy. And the setup helper. */
async function extras() {
  const ctx = await browser.newContext({ viewport: { width: 476, height: 506 } });
  const page = await ctx.newPage();
  try {
    await page.goto(`${ORIGIN}/openrouter-callback.html?code=lonely-code&state=zz`);
    await page.getByRole("button", { name: "Copy the code" }).waitFor({ timeout: 6000 });
    if ((await page.locator("#code").textContent()) !== "lonely-code" || page.url().includes("lonely")) problems.push("callback: wrong code, or left in the address bar");
    await page.goto(`${ORIGIN}/openrouter-callback.html?error=access_denied`);
    await page.getByText("Not connected").waitFor({ timeout: 3000 });
    await page.goto(`${ORIGIN}/#/arena-lab?onboarding&step=connect`);
    await page.locator(".mp-connect[data-simple] .mp-cta").waitFor({ timeout: 20000 });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${OUT}/setup-helper.png` });
  } catch (e) { problems.push(`extras: ${e.message.split("\n").slice(0, 3).join(" ")}`); }
  await ctx.close();
}
await Promise.all([run(themes[0]), run(themes[1]), run(themes[2])].slice(0, themes.length));
await Promise.all([...themes.slice(3).map(run), extras()]);
await browser.close();
if (vite) process.kill(-vite.pid);
console.log(problems.length ? problems.join("\n") : "all checks passed");
process.exit(problems.length ? 1 : 0);
