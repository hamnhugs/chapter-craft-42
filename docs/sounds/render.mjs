// Renders every sound as it ships and measures it. ~10 s.
// ONLY=shelf-close TIMES=10 draws one of them often: paper noise is random.
//   node docs/sounds/render.mjs <folder>      then docs/sounds/vad.py on the files
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { launch, openTab, serve } from "../screen-fit/browser.mjs";
const out = process.argv[2]; fs.mkdirSync(out, { recursive: true });
const js = (await build({ entryPoints: ["src/lib/sounds.ts"], bundle: true, write: false, format: "iife", globalName: "S", alias: { "@": "./src" } })).outputFiles[0].text;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sounds-")); fs.writeFileSync(path.join(dir, "index.html"), "<title>x</title>");
const s = await serve(dir), b = await launch(), t = await openTab(b.port, s.origin);
await t.send("Page.navigate", { url: s.origin }); await new Promise((r) => setTimeout(r, 500));
const one = (kind, o) => ({ name: kind + (o?.place ?? ""), draw: [[kind, 0.02, o]] });
const clips = [...["open", "close", "sent", "kept", "working", "trouble", "shelf-open", "shelf-close"].map((k) => one(k)), one("pass", { place: 0 }), one("pass", { place: 2 }), one("pass", { place: 5 }),
  // A fast swipe past eight shelves, and then it opens.
  { name: "swipe", draw: [...Array.from({ length: 8 }, (_, i) => ["pass", 0.02 + i * 0.07, { place: i, way: 1 }]), ["shelf-open", 0.9, {}]] }];
const todo = process.env.ONLY ? Array.from({ length: +(process.env.TIMES ?? 10) }, (_, i) => ({ ...clips.find((c) => c.name === process.env.ONLY), name: `${process.env.ONLY}-${i}` })) : clips;
for (const c of todo) {
  const b64 = await t.ev(`(async () => { ${js}; const R = 48000, N = R * 1.6, c = new OfflineAudioContext(2, N, R); for (const [k, at, o] of ${JSON.stringify(c.draw)}) S.drawSound(c, k, at, o ?? {}); const a = await c.startRendering(), L = a.getChannelData(0), Q = a.getChannelData(1), o = new Int16Array(N * 2); for (let i = 0; i < N; i++) { o[2 * i] = L[i] * 32767; o[2 * i + 1] = Q[i] * 32767; } let x = ""; for (const v of new Uint8Array(o.buffer)) x += String.fromCharCode(v); return btoa(x); })()`);
  const pcm = Buffer.from(b64, "base64"), h = Buffer.alloc(44); h.write("RIFF"); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(48000, 24); h.writeUInt32LE(192000, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
  const file = path.join(out, `${c.name}.wav`); fs.writeFileSync(file, Buffer.concat([h, pcm]));
  const v = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)); let peak = 0, jump = 0, first = -1, last = 0;
  for (let i = 0; i < v.length; i++) { const a = Math.abs(v[i]); if (a > peak) peak = a; if (i > 1) jump = Math.max(jump, Math.abs(v[i] - v[i - 2])); if (a > 8) { if (first < 0) first = i; last = i; } }
  const lv = (f) => execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "$1" -af "${f}" -f null - 2>&1`, "x", file], { encoding: "utf8" });
  const m = [...lv("ebur128").matchAll(/M:\s*(-?[\d.]+)/g)].map((x) => +x[1]);
  console.log(`${c.name.padEnd(12)} ${((last - first) / 96).toFixed(0).padStart(4)} ms · peak ${(20 * Math.log10(peak / 32768)).toFixed(1)} dBFS · loudest 400 ms ${Math.max(...m)} LUFS · biggest step ${(jump / 32768).toFixed(3)} · above 2.5 kHz ${/max_volume: (.*)/.exec(lv("highpass=f=2500:p=2,highpass=f=2500:p=2,volumedetect"))?.[1]}`);
}
await t.close(); await b.close(); s.close(); fs.rmSync(dir, { recursive: true }); process.exit(0);
