// A dress rehearsal: the crew (src/lib/expression/crew.ts) stages every scene
// in scenes.json with a real model, and we count what came back.
//
//   node docs/living-bubbles/rehearse.mjs --out /tmp/r1.json
//     --only wombat,whale       just these scenes
//     --draw claude-sonnet-5-6  who draws (default claude-haiku-5-5)
//     --fast claude-haiku-5-5   who directs and letters
//     --direct claude-sonnet-5-6  who directs, if not --fast
//     --from /tmp/r1.json       keep that run's direction, draw the films again
//     --past "clip: what|…"     what was played lately
//     --skip letter             direct and draw only
//
// The model is the local `claude` command, in an empty folder with no tools and
// no settings, so nothing but the crew's own prompt reaches it. Times are the
// API's own, without the second or two the command takes to start.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { build } from "esbuild";

const HERE = path.dirname(fileURLToPath(import.meta.url)), ROOT = path.resolve(HERE, "../..");
const arg = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const tmp = fs.mkdtempSync(path.join(process.env.REHEARSE_TMP ?? os.tmpdir(), "rehearse-"));
const stage = path.join(tmp, "stage"); fs.mkdirSync(stage);

const bundle = path.join(tmp, "crew.mjs");
await build({
  stdin: { contents: `export * from "@/lib/expression/crew"; export * from "@/lib/expression/score"; export * from "@/lib/expression/flick"; export { findPhrase } from "@/lib/expression/stageWords";`, resolveDir: ROOT, loader: "ts" },
  bundle: true, format: "esm", outfile: bundle, alias: { "@": path.join(ROOT, "src") }, logLevel: "error",
  plugins: fs.existsSync(path.join(ROOT, "src/lib/expression/clips.ts")) ? [] : [{ name: "no-clips", setup(b) { b.onResolve({ filter: /\/clips$/ }, () => ({ path: "clips", namespace: "none" })); b.onLoad({ filter: /.*/, namespace: "none" }, () => ({ contents: "export const CLIPS = [], clipById = () => null;" })); } }],
});
const crew = await import(pathToFileURL(bundle).href);

const MODEL = { direct: arg("direct", "claude-sonnet-5-6"), letter: arg("letter", "claude-haiku-5-5"), draw: arg("draw", "claude-sonnet-5-6") };
const modelFor = (tag, kind) => MODEL[kind];
const log = [];
function asker(tag) {
  return ({ system, user, maxTokens, kind }) => new Promise((done, fail) => {
    const t0 = Date.now();
    const p = spawn("claude", ["-p", "--model", modelFor(tag, kind), "--effort", "low", "--system-prompt", system, "--setting-sources", "", "--tools", "", "--strict-mcp-config", "--no-session-persistence", "--disable-slash-commands", "--output-format", "json"], { cwd: stage, env: { ...process.env, MAX_THINKING_TOKENS: "0" } });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("close", () => {
      try {
        const r = JSON.parse(out), u = r.usage;
        const think = u.output_tokens_details?.thinking_tokens ?? 0;
        log.push({ tag, model: modelFor(tag, kind), ms: r.duration_api_ms, wall: Date.now() - t0, in: u.input_tokens + u.cache_creation_input_tokens + u.cache_read_input_tokens, out: u.output_tokens - think, think, cost: r.total_cost_usd, over: u.output_tokens - think > maxTokens, raw: r.result });
        done(r.result ?? "");
      } catch (e) { fail(new Error(`${tag}: ${err || out.slice(0, 200) || e}`)); }
    });
    p.stdin.end(user);
  });
}

/** What the reader sees, without the Markdown. */
const plain = (s) => s.replace(/```[\s\S]*?```/g, " ").replace(/`[^`]*`/g, "\u0000").replace(/[*_]+/g, "").replace(/^\s*(?:[-#>]+|\d+\.)\s+/gm, "");
const soft = (s) => s.replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"').replace(/[\u2010-\u2015]/g, "-").replace(/\s/g, " ").toLowerCase();

const only = arg("only", "")?.split(",").filter(Boolean);
const before = arg("from") ? JSON.parse(fs.readFileSync(arg("from"), "utf8")).scenes : null;
const skip = arg("skip", "").split(",");
const scenes = JSON.parse(fs.readFileSync(path.join(HERE, "scenes.json"), "utf8")).filter((s) => !only.length || only.includes(s.id));
const results = [];

async function rehearse(s) {
  const scene = { asked: s.asked, reply: s.reply, past: arg("past", "").split("|").filter(Boolean), setting: "Bookworm Studio, evening" };
  const was = before?.find((b) => b.id === s.id);
  const r = { ...s, lettering: [] };
  const say = plain(s.reply), hay = soft(say);
  const jobs = [];
  if (was) { r.direction = was.direction; r.lettering = was.lettering; }
  else {
    jobs.push((async () => {
      let raw = ""; const ask = asker(`${s.id} direct`);
      const d = await crew.direct(async (j) => (raw = await ask(j)), scene);
      r.direction = crew.readJson(raw); r.directed = !!d; r.parsed = d;
    })());
    if (!skip.includes("letter")) jobs.push((async () => {
      let raw = ""; const ask = asker(`${s.id} letter`);
      const l = await crew.letter(async (j) => (raw = await ask(j)), scene, () => {});
      r.lettering = raw.split("\n").filter((x) => x.includes("{")).map((x) => crew.readJson(x)).filter(Boolean);
      r.words = l.words.length;
      r.found = l.words.filter((w) => crew.findPhrase(hay, w.say) >= 0).length;
      r.share = +(l.words.reduce((n, w) => n + w.say.split(/\s+/).length, 0) / say.split(/\s+/).length).toFixed(3);
    })());
  }
  await Promise.all(jobs);
  const film = crew.parseDirection(r.direction)?.film;
  if (film && !skip.includes("draw")) {
    let raw = ""; const ask = asker(`${s.id} draw`);
    const f = await crew.animate(async (j) => (raw = await ask(j)), scene, film);
    r.flick = crew.readJson(raw); r.rawFlick = raw; r.film = f ? { ok: true, ms: f.ms, shots: f.shots.length, cast: f.shots.map((x) => x.cast.length), wrote: (r.flick?.shots ?? []).map((x) => x.cast?.length ?? 0) } : { ok: false };
  }
  results.push(r);
  console.log(`\n== ${s.id}${s.quiet ? " (quiet)" : ""}`);
  const d = r.direction ?? {}; if (d.clip && d.clip !== "none") console.log(`  CLIP ${d.clip}`);
  console.log(`  ${d.feel} | ${JSON.stringify(d.body)} | ${d.tint} ${d.outline} e${d.energy} | react ${d.react} sticker ${d.sticker}\n  aside: ${d.aside}\n  film: ${d.film}\n  cue: ${d.cue} ${d.cue && d.cue !== "none" ? (crew.findPhrase(hay, d.cue) >= 0 ? "(found)" : "(NOT FOUND)") : ""}`);
  if (!was) for (const w of r.lettering) console.log("  " + JSON.stringify(w) + (!w.say || crew.findPhrase(hay, w.say.replace(/[*_]/g, "")) >= 0 ? "" : "   NOT FOUND"));
  if (r.film) console.log("  " + JSON.stringify(r.film));
}

// Two scenes at a time is at most four calls at once.
const queue = [...scenes];
await Promise.all([0, 1].map(async () => { for (let s; (s = queue.shift());) await rehearse(s).catch((e) => { console.log(`\n== ${s.id} FAILED ${e.message}`); }); }));
results.sort((a, b) => scenes.findIndex((s) => s.id === a.id) - scenes.findIndex((s) => s.id === b.id));

const mean = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : 0);
console.log("\n-- calls");
for (const k of ["direct", "letter", "draw"]) {
  const l = log.filter((x) => x.tag.endsWith(k)); if (!l.length) continue;
  console.log(`${k.padEnd(7)}${l[0].model}  n ${l.length}  mean ${mean(l.map((x) => x.ms))} ms  worst ${Math.max(...l.map((x) => x.ms))} ms  in ${mean(l.map((x) => x.in))}  out ${mean(l.map((x) => x.out))} (most ${Math.max(...l.map((x) => x.out))}, over the limit ${l.filter((x) => x.over).length})  thinking ${mean(l.map((x) => x.think))}  $${(l.reduce((a, x) => a + x.cost, 0) / l.length).toFixed(4)} each`);
}
const films = results.filter((r) => r.film), sum = (k) => results.reduce((a, r) => a + (r[k] ?? 0), 0);
console.log(`films ${films.filter((r) => r.film.ok).length}/${films.length} read, quotes found ${sum("found")}/${sum("words")}, quiet scenes given a film or sticker: ${results.filter((r) => r.quiet && r.parsed && (r.parsed.film || r.parsed.clip || r.parsed.sticker)).map((r) => r.id).join(", ") || "none"}`);
if (arg("out")) fs.writeFileSync(arg("out"), JSON.stringify({ scenes: results, log }, null, 1));
fs.rmSync(tmp, { recursive: true, force: true });
