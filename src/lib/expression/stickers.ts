/**
 * Which stickers can move. Drawings by Google (Noto animated emoji, CC BY 4.0),
 * kept in public/stickers and fetched one at a time, when one is stuck on.
 * docs/living-bubbles/stickers.mjs downloads them and prints this list.
 */
export const STICKERS: ReadonlySet<string> = new Set(`
1f600 1f604 1f602 1f609 1f970 1f60d 1f929 1f973 1f643 1f642 1f972 1f60a 1f60c 1f60f 1f614 1f97a 1f610 1fae1
1f914 1f92b 1fae2 1f92d 1f971 1f631 1f928 1f9d0 1f62e_200d_1f4a8 1f620 1f61f 1f622 1f641 1f630 1f628 1f62e
1f632 1f633 1f635_200d_1f4ab 1f634 1f607 1f913 1f60e 1f608 1f648 1f92f 1f923 1f62d 2764 1f49b 1f49a 1f499
1f49c 1f5a4 1f496 1f497 1f495 1f494 2764_200d_1f525 2b50 2728 1f4a5 1f525 1f4af 1f389 1f44d 1faf6 1f4aa
1f44b 1f44c 1f64f 1f440 1f44f 1f339 1f338 1f342 1f344 1f331 1f305 1f30a 1f308 1f327 1f329 1fa90 1f31e 1f43a
1f43b 1f98a 1f422 1f407 1f987 1f423 1f989 1f433 1f40c 1f43e 1fab1 1f47b 1f98b 1f41d 1f409 1f981 1f438 270f
1f4a1 1f52e 1fa84 1f3c6 1f3af 1f3ad 1f3ac 23f0 23f3 1f514 1f50e 1f4da 1f680 1f388 1f381 2615 1f3b6 1f4ac
2753 2757 2705 274c 26a0
`.trim().split(/\s+/));

/** The drawing for an emoji, or null when it has to stay a plain glyph. */
export function stickerFile(emoji: string): string | null {
  const code = [...emoji.trim()]
    .map((c) => c.codePointAt(0)!)
    // "Show this in colour" marks, and skin tones: one drawing serves them all.
    .filter((c) => c !== 0xfe0f && c !== 0xfe0e && !(c >= 0x1f3fb && c <= 0x1f3ff))
    .map((c) => c.toString(16)).join("_");
  return STICKERS.has(code) ? `/stickers/${code}.json` : null;
}
