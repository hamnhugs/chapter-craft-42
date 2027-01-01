// Fetches the animated stickers: node docs/living-bubbles/stickers.mjs
//
// Google's Noto animated emoji (CC BY 4.0), made smaller and kept in
// public/stickers, because the app's CSP does not let it ask gstatic for them.
// Ends by printing the list for src/lib/expression/stickers.ts.
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";

const OUT = new URL("../../public/stickers/", import.meta.url);
const LIMIT = 90 * 1024;

const PICKS = `
😀 😄 😁 😆 😅 😂 🤣 😭 😉 😘 🥰 😍 🤩 🥳 🫠 🙃 🙂 🥲 🥹 😊 ☺️ 😌 😏 😋 😜 🤪 😔 🥺 😬 😐 🫡 🤔 🤫 🫢 🤭 🥱 🤗 🫣 😱 🤨 🧐 🙄 😮‍💨 😤 😠 😡
😞 😟 😢 🙁 😰 😨 😮 😲 😳 🤯 😩 😵‍💫 🫨 🥶 😴 😇 🤠 🤓 😎 🤡 😈 👻 💀 🤖 👽 🙈
❤️ 💛 💚 💙 💜 🖤 💘 💖 💗 💕 💌 💔 ❤️‍🔥 ⭐ 🌟 ✨ ⚡ 💥 🔥 💯 🎉 🎊
👏 👍 👎 🫶 🙌 💪 👋 ✌️ 🤞 👌 🙏 🤝 ✍️ 👀 🧠
🌹 🌸 🍂 🍄 🌱 🍀 🌋 🌅 🌊 ❄️ 🌪️ 🌈 🌧️ 🌩️ 🪐 🌍 ☄️ 🌞 🌝
🦁 🐺 🐻 🦊 🦄 🐉 🦖 🐢 🐍 🐸 🐇 🐕 🐎 🐒 🦇 🐦 🐣 🦅 🦉 🕊️ 🐧 🦈 🐬 🐳 🐙 🕷️ 🐌 🐝 🦋 🐛 🪱 🐾
📚 ✏️ 💡 🔮 🪄 👑 💎 🎓 🏆 🎯 🎭 🎬 ⏰ ⏳ 🔔 🔎 💣 🚀 ⛵ 🎈 🎂 🎁 🎆 ☕ 🍿 🎲 🎻 🎶 💬 ❓ ❗ ✅ ❌ ⚠️
`.trim().split(/\s+/);

// Where each comes to rest, as a part of one round. Most are at home on their
// first frame; these start empty or caught half way.
const REST = {};

// What the player never reads: names, markers, editor notes.
const DROP = new Set(["nm", "mn", "cix", "np", "meta", "markers", "ix", "bmr", "cl", "ln", "props", "slots"]);
const round = (n) => +n.toFixed(Math.abs(n) >= 20 ? 1 : Math.abs(n) >= 2 ? 2 : 3);

function slim(v) {
  if (typeof v === "number") return round(v);
  if (Array.isArray(v)) return v.map(slim);
  if (!v || typeof v !== "object") return v;
  const out = {};
  for (const [k, x] of Object.entries(v)) if (!DROP.has(k)) out[k] = slim(x);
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
  if (REST[emoji] !== undefined) art.rest = REST[emoji];
  const text = JSON.stringify(art);
  if (text.length > LIMIT) { console.warn("too big", emoji, Math.round(text.length / 1024) + " KB"); continue; }
  await writeFile(new URL(`${code}.json`, OUT), text);
  kept.push(code);
  total += text.length;
}
console.log(`${kept.length} stickers, ${(total / 1048576).toFixed(2)} MB`);
console.log(kept.join(" "));
