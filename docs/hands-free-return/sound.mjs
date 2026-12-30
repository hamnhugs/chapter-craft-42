// Renders the send sound as it ships and measures it. ~5 s.
//   [CENTS=35] node docs/hands-free-return/sound.mjs <out.wav>
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "esbuild";
import { launch, openTab, serve } from "../screen-fit/browser.mjs";
const out = process.argv[2];
const js = (await build({ entryPoints: ["src/lib/sendSound.ts"], bundle: true, write: false, format: "iife", globalName: "S", alias: { "@": "./src" } })).outputFiles[0].text;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "send-")); fs.writeFileSync(path.join(dir, "index.html"), "<title>x</title>");
const s = await serve(dir), b = await launch(), t = await openTab(b.port, s.origin);
await t.send("Page.navigate", { url: s.origin }); await new Promise((r) => setTimeout(r, 500));
const b64 = await t.ev(`(async () => { ${js}; const R = 48000, c = new OfflineAudioContext(2, R, R); S.drawSendSound(c, 0.02, ${+(process.env.CENTS ?? 0)}); const a = await c.startRendering(), L = a.getChannelData(0), Q = a.getChannelData(1), o = new Int16Array(R * 2); for (let i = 0; i < R; i++) { o[2 * i] = L[i] * 32767; o[2 * i + 1] = Q[i] * 32767; } let x = ""; for (const v of new Uint8Array(o.buffer)) x += String.fromCharCode(v); return btoa(x); })()`);
await t.close(); await b.close(); s.close(); fs.rmSync(dir, { recursive: true });
const pcm = Buffer.from(b64, "base64"), h = Buffer.alloc(44); h.write("RIFF"); h.writeUInt32LE(36 + pcm.length, 4); h.write("WAVEfmt ", 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(2, 22); h.writeUInt32LE(48000, 24); h.writeUInt32LE(192000, 28); h.writeUInt16LE(4, 32); h.writeUInt16LE(16, 34); h.write("data", 36); h.writeUInt32LE(pcm.length, 40);
fs.writeFileSync(out, Buffer.concat([h, pcm]));
const v = new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.length)); let peak = 0, jump = 0, first = -1, last = 0;
for (let i = 0; i < v.length; i++) { const a = Math.abs(v[i]); if (a > peak) peak = a; if (i > 1) jump = Math.max(jump, Math.abs(v[i] - v[i - 2])); if (a > 8) { if (first < 0) first = i; last = i; } }
const ms = (i) => (i / 2 / 48).toFixed(0), lv = (f) => execFileSync("sh", ["-c", `ffmpeg -hide_banner -i "$1" -af "${f}" -f null - 2>&1`, "x", out], { encoding: "utf8" });
const m = [...lv("ebur128").matchAll(/M:\s*(-?[\d.]+)/g)].map((x) => +x[1]);
console.log(`audible ${ms(first)}–${ms(last)} ms · peak ${(20 * Math.log10(peak / 32768)).toFixed(1)} dBFS · loudest 400 ms ${Math.max(...m)} LUFS · biggest step ${(jump / 32768).toFixed(3)}`);
for (const f of [2500, 4000]) console.log(`above ${f} Hz:`, /max_volume: (.*)/.exec(lv(`highpass=f=${f}:p=2,highpass=f=${f}:p=2,volumedetect`))?.[1]);
process.exit(0);
