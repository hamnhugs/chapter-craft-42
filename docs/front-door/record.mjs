// Records everything the front page says, with Inworld, and keeps when each word
// starts. Only lines that changed are recorded again.
//   node docs/front-door/record.mjs [--voice Name] [--again]
// Asks for the Inworld key once and keeps it in ~/.config/inworld/key, readable
// by you alone. STAND_IN=1 makes beeps instead, to check the page without a key.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { JSDOM } from "jsdom";
import { bare, everythingSaid, keyOf } from "../../src/front/spoken.ts";

const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : null; };
const VOICE = arg("--voice") || "Ashley", MODEL = "inworld-tts-2", FAKE = process.env.STAND_IN === "1";
const ROOT = path.resolve(import.meta.dirname, "../.."), LIST = process.env.CLIPS || `${ROOT}/src/front/clips.json`, DIR = process.env.VOICE_DIR || `${ROOT}/public/voice`;
const KEYFILE = `${os.homedir()}/.config/inworld/key`;

async function theKey() {
  if (process.env.INWORLD_API_KEY) return process.env.INWORLD_API_KEY.trim();
  if (fs.existsSync(KEYFILE)) return fs.readFileSync(KEYFILE, "utf8").trim();
  if (!process.stdin.isTTY) { console.error("No Inworld key yet. Run this in a terminal window of its own."); process.exit(2); }
  process.stdout.write("Paste your Inworld API key (it stays hidden), then press Enter: ");
  process.stdin.setRawMode(true); process.stdin.setEncoding("utf8");
  let key = "";
  await new Promise((ok) => process.stdin.on("data", (d) => { for (const c of d) { if (c === "\u0003") process.exit(1); if (c === "\r" || c === "\n") return ok(); key = c === "\u007f" ? key.slice(0, -1) : key + c; } }));
  process.stdin.setRawMode(false); process.stdin.pause(); console.log();
  return key.replace(/[^\x21-\x7e]|\[20[01]~/g, "");
}
// The portal's key is already base64; an old "id:secret" pair is not.
const auth = (k) => `Basic ${k.includes(":") ? Buffer.from(k).toString("base64") : k.replace(/^Basic\s*/i, "")}`;

async function inworld(text, key) {
  for (let go = 1; ; go++) {
    const r = await fetch("https://api.inworld.ai/tts/v1/voice", {
      method: "POST", headers: { Authorization: auth(key), "Content-Type": "application/json" }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ text, voiceId: VOICE, modelId: MODEL, deliveryMode: "STABLE", applyTextNormalization: "ON", timestampType: "WORD", audioConfig: { audioEncoding: "WAV", sampleRateHertz: 24000 } }),
    }).catch((e) => ({ ok: false, status: 0, text: async () => e.message }));
    if (r.ok) { const j = await r.json(); return { wav: Buffer.from(j.audioContent, "base64"), a: j.timestampInfo?.wordAlignment }; }
    if (go >= 4 || (r.status && r.status !== 429 && r.status < 500)) throw Object.assign(new Error(`Inworld said ${r.status}: ${(await r.text()).slice(0, 300)}`), { status: r.status });
    await new Promise((ok) => setTimeout(ok, 800 * 2 ** go));
  }
}
/** A beep for each word, of uneven lengths, so a wrong clock shows. */
function beeps(text) {
  const words = text.match(/\S+|\s+/g), rate = 24000, pcm = [], a = { words, wordStartTimeSeconds: [], wordEndTimeSeconds: [] };
  words.forEach((w, n) => { const ms = /\s/.test(w) ? 40 : 90 + ((n * 7919) % 260); a.wordStartTimeSeconds.push(pcm.length / rate); for (let i = 0; i < (rate * ms) / 1000; i++) pcm.push(/\s/.test(w) ? 0 : Math.sin(i / 8) * 8000); a.wordEndTimeSeconds.push(pcm.length / rate); });
  const head = Buffer.alloc(44), data = Buffer.from(Int16Array.from(pcm).buffer);
  head.write("RIFF"); head.writeUInt32LE(36 + data.length, 4); head.write("WAVEfmt ", 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write("data", 36); head.writeUInt32LE(data.length, 40);
  return { wav: Buffer.concat([head, data]), a };
}
/** Letters before each word, and when it starts. Refuses timings that don't fit the words. */
function timing(text, a, seconds) {
  if (!a?.words?.length) throw new Error("came back without word times");
  if (bare(a.words.join("")) !== bare(text)) throw new Error("its words are not the words on the page");
  const at = []; let letters = 0, before = 0;
  a.words.forEach((w, i) => {
    const t = a.wordStartTimeSeconds[i];
    if (!(t >= before - 0.001 && t <= seconds)) throw new Error(`word ${i} has an impossible time (${t} of ${seconds})`);
    before = t;
    if (/[\p{L}\p{N}]/u.test(w)) at.push(letters, Math.round(t * 1000));
    letters += bare(w).length;
  });
  return at;
}

const texts = everythingSaid(new JSDOM(fs.readFileSync(`${ROOT}/src/front/front.html`, "utf8")).window.document);
const old = process.argv.includes("--again") ? {} : JSON.parse(fs.readFileSync(LIST, "utf8")), out = {};
fs.mkdirSync(DIR, { recursive: true });
const todo = texts.filter((t) => { const k = keyOf(t); if (!old[k] || !fs.existsSync(`${DIR}/${old[k].file}`)) return true; out[k] = old[k]; return false; });
console.log(`${texts.length} lines, ${todo.length} to record, ${todo.reduce((n, t) => n + t.length, 0)} characters${FAKE ? " (beeps)" : ""}`);
const key = todo.length && !FAKE ? await theKey() : "";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "voice-")), bad = [];
const one = async (text) => {
  const k = keyOf(text), wav = `${tmp}/${k}.wav`;
  const { wav: sound, a } = FAKE ? beeps(text) : await inworld(text, key);
  fs.writeFileSync(wav, sound);
  const seconds = Number(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", wav]));
  const file = `${k}-${FAKE ? "beep" : VOICE.toLowerCase().replace(/[^a-z0-9]/g, "")}.mp3`;
  const at = timing(text, a, seconds);
  // Constant bit rate: a phone can then jump to the exact word.
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", wav, "-ac", "1", "-c:a", "libmp3lame", "-b:a", "64k", `${DIR}/${file}`]);
  out[k] = { file, at };
  process.stdout.write(".");
};
try {
  if (todo.length) await one(todo[0]); // a wrong key stops here, before the rest
  const queue = todo.slice(1);
  await Promise.all([1, 2, 3].map(async () => { for (let t; (t = queue.shift()); ) await one(t).catch((e) => bad.push(`${t.slice(0, 40)}… ${e.message}`)); }));
  if (key && !process.env.INWORLD_API_KEY && !fs.existsSync(KEYFILE)) { fs.mkdirSync(path.dirname(KEYFILE), { recursive: true, mode: 0o700 }); fs.writeFileSync(KEYFILE, key, { mode: 0o600 }); }
} catch (e) { bad.push(e.message); }
fs.rmSync(tmp, { recursive: true });
fs.writeFileSync(LIST, `${JSON.stringify(out)}\n`);
const used = new Set(Object.values(out).map((c) => c.file));
for (const f of fs.readdirSync(DIR)) if (/^[a-z0-9]+-[a-z0-9]+\.mp3$/.test(f) && !used.has(f)) fs.unlinkSync(`${DIR}/${f}`);
console.log(bad.length ? `\n${bad.length} did not work:\n${bad.join("\n")}` : "\nAll recorded.");
process.exit(bad.length ? 1 : 0);
