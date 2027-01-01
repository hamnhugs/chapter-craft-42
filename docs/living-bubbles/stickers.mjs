// Fetches the animated stickers: node docs/living-bubbles/stickers.mjs
//
// Google's Noto animated emoji (CC BY 4.0), made smaller and kept in
// public/stickers, because the app's CSP does not let it ask gstatic for them.
// Ends by printing the list for src/lib/expression/stickers.ts.
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";

const OUT = new URL("../../public/stickers/", import.meta.url);
const LIMIT = 90 * 1024;
// Worth more than the limit: the worm, the books, and the faces a reaction
// reaches for first. They still come down the wire at 5 to 20 KB.
const WORTH_IT = new Set("🪱 📚 🤯 🤣 😭 👏 👻 🦋 🐝 🐉 🦁 🐸".split(" ")), MOST = 420 * 1024;

const PICKS = `
😀 😄 😂 😉 🥰 😍 🤩 🥳 🙃 🙂 🥲 😊 😌 😏 😔 🥺 😐 🫡 🤔 🤫 🫢 🤭 🥱 😱 🤨 🧐 😮‍💨 😠
😟 😢 🙁 😰 😨 😮 😲 😳 😵‍💫 😴 😇 🤓 😎 😈 🙈 🤯 🤣 😭
❤️ 💛 💚 💙 💜 🖤 💖 💗 💕 💔 ❤️‍🔥 ⭐ ✨ 💥 🔥 💯 🎉
👍 🫶 💪 👋 👌 🙏 👀 👏
🌹 🌸 🍂 🍄 🌱 🌅 🌊 🌈 🌧️ 🌩️ 🪐 🌞
🐺 🐻 🦊 🐢 🐇 🦇 🐣 🦉 🐳 🐌 🐾 🪱 👻 🦋 🐝 🐉 🦁 🐸
✏️ 💡 🔮 🪄 🏆 🎯 🎭 🎬 ⏰ ⏳ 🔔 🔎 📚 🚀 🎈 🎁 ☕ 🎶 💬 ❓ ❗ ✅ ❌ ⚠️
`.trim().split(/\s+/);

// The pose that looks most like the plain emoji, in 24ths of a round: where a
// sticker starts and comes to rest, so nothing jumps when the drawing takes
// over from the glyph. The rest are at home on their first frame. (Found by
// comparing 24 frames of each with the glyph, pixel by pixel.)
const REST = Object.fromEntries(`
🌈11 🌞13 🌧️8 🌩️14 🌱14 🎉7 🎬17 🎯13 💔3 💙14 💚15 💛15 💜15 🖤14 ❤️15 ❤️‍🔥8 💡9 💥2 🔔5 🔮11 😀16 😄16 😇7 😈12 😊11 😢13
😮‍💨14 😰20 😱9 😲9 😳5 🙂5 🚀16 🤓9 🤫18 🤭13 🥱18 🥲9 🧐9 🪄13 🫡1 🫶4 ⏰8 ❓4 ❗17
🪱8 📚8 🤯4 😭20 🦋5 🐉12 🐸1
`.trim().split(/\s+/).map((s) => { const [, emoji, n] = /^(.+?)(\d+)$/.exec(s); return [emoji, +n]; }));

// What the player never reads: names, markers, editor notes, and switches that
// are already at what it assumes.
const DROP = new Set(["nm", "mn", "cix", "np", "meta", "markers", "ix", "bmr", "cl", "ln", "props", "slots"]);
const IDLE = { hd: false, ddd: 0, bm: 0, ao: 0 };
const round = (n) => +n.toFixed(Math.abs(n) >= 20 ? 1 : Math.abs(n) >= 2 ? 2 : 3);
// Outlines live on a sheet 1024 wide and are shown 36 wide: a whole unit there
// is a thirtieth of a pixel here.
const coarse = (n) => +n.toFixed(Math.abs(n) >= 4 ? 0 : Math.abs(n) >= 1 ? 1 : 2);

function slim(v, num = round) {
  if (typeof v === "number") return num(v);
  if (Array.isArray(v)) return v.map((x) => slim(x, num));
  if (!v || typeof v !== "object") return v;
  const outline = Array.isArray(v.v) && Array.isArray(v.i) && Array.isArray(v.o);
  const out = {};
  for (const [k, x] of Object.entries(v)) {
    if (DROP.has(k) || (k in IDLE && x === IDLE[k]) || (k === "x" && typeof x === "string")) continue;
    out[k] = slim(x, outline ? coarse : num);
  }
  return out;
}

const codeOf = (emoji) => [...emoji].map((c) => c.codePointAt(0).toString(16)).filter((c) => c !== "fe0f").join("_");

const index = await (await fetch("https://googlefonts.github.io/noto-emoji-animation/data/api.json")).json();
const theirs = new Map(index.icons.map((i) => [i.codepoint.replace(/_?fe0f/g, ""), i.codepoint]));

await mkdir(OUT, { recursive: true });
for (const f of await readdir(OUT)) if (f.endsWith(".json")) await rm(new URL(f, OUT));

const kept = [];
let total = 0;
for (const emoji of PICKS) {
  const code = codeOf(emoji), name = theirs.get(code);
  if (!name) { console.warn("not in the set", emoji, code); continue; }
  const res = await fetch(`https://fonts.gstatic.com/s/e/notoemoji/latest/${name}/lottie.json`);
  if (!res.ok) { console.warn("no file", emoji, res.status); continue; }
  const art = slim(await res.json());
  if (REST[emoji]) art.rest = Math.round((REST[emoji] / 24) * art.op);
  const text = JSON.stringify(art);
  if (text.length > (WORTH_IT.has(emoji) ? MOST : LIMIT)) { console.warn("too big", emoji, Math.round(text.length / 1024) + " KB"); continue; }
  await writeFile(new URL(`${code}.json`, OUT), text);
  kept.push(code);
  total += text.length;
}
console.log(`${kept.length} stickers, ${(total / 1048576).toFixed(2)} MB`);
console.log(kept.join(" "));
