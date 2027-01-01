# Chat stays put, and a sound when a message is sent

## The glitch (caught on a Galaxy A16, 2026-12-29)

Back from hands-free, the worm stood cut off at the top of Chat and the
conversation was gone. Changing tabs brought it back.
`shots/before-after.png`: broken above, fixed below.

**Cause.** Three things together:
1. A "Saved to notebook" card shows a date (since PR #69). The date has a hidden
   label for screen readers, `position: absolute`. Nothing around it was
   positioned, so it hung off the box *around* the transcript and made that box
   thousands of pixels taller inside.
2. That box was `overflow: hidden`. A finger cannot scroll it, code can.
3. Each reply called `scrollIntoView()`, which moves **every** box around the
   target, and puts the target at the **top** of each. The whole chat went up.

So any reply after a dated saved note did it, hands-free or not. In hands-free
it happened behind the pocket screen, and was found on coming back.

**Fix.** Any one of these would do; all are in:
- the transcript is `relative`, so what is positioned in a message stays in it;
- its box is `overflow: clip`: nothing can scroll it, code included;
- Chat scrolls its own transcript with `scrollTo`, never `scrollIntoView`;
- `NoteDate` holds its own hidden label (notebooks and recall use it too).

**For new UI:** `sr-only` is `absolute`. Give it a `relative` parent.

## The send sound

`src/lib/sounds.ts` (one of a family now: `docs/sounds/README.md`), played once
by `sendMessage`, typed or spoken. Settings → Voice → **Sounds**; on by default. Commands the phone does
by itself ("flashlight on") are not messages: they answer out loud at once.

- A quarter of a second, 15 ms fade-in, so no click.
- Peak -19 dBFS, -32 LUFS: well under a spoken reply.
- Little above 2.5 kHz (-45 dB). Rising pitch, drifting left to right.
- A hair different each time. Late (over 350 ms) means left out.
- Bluetooth earphones swallow the start of a sound after silence, so the first
  words heard open the sound path.
- It does **not** register with `appAudio`: that would close the mic that is
  still open for the rest of the sentence.
- The app's speech detector calls 8 frames in a row talking. The first version
  reached 8; this one 4 at worst, real speech 79 (`docs/sounds/vad.py`).

## Check it

- `npx vite build --outDir <b>`, then `node docs/hands-free-return/drive.mjs <b> <shots>`
  (~50 s): a whole hands-free conversation. The version before: 18 bad states of
  21. Now 0.
- `docs/sounds/check.sh`: measures the sounds.
- `phone.mjs`: the same on a real phone, in a separate test app (build it with
  `-PsideBySide`; check the APK's id before installing).

## Not checked

The fix and the sound on a real phone, the sound in real earphones (wired or
Bluetooth), Safari.

## Sources

- [Overflow clipping](https://developer.chrome.com/docs/modern-web-guidance/guides/css/overflow-clipping-control): `clip` forbids scrolling by code, `hidden` does not
- [scrollIntoView](https://developer.mozilla.org/en-US/docs/Web/API/Element/scrollIntoView); its new `container: "nearest"` is Chrome 140+ only, so not used
- [Earcon guidelines, Brewster et al.](https://www.dcs.gla.ac.uk/~stephen/papers/HCI95.pdf): loudness is what annoys; keep them short
- [UX sounds](https://www.toptal.com/designers/ux/ux-sounds-guide): the more often it plays, the subtler and shorter; up means going
- [Google on earcons](https://developers.google.com/assistant/conversation-design/earcons): few, and as brief as possible
- [Sound lost at the start on Bluetooth](https://bugzilla.mozilla.org/show_bug.cgi?id=1706993)
