# Bookworm works in other apps

Android app 4.5.0 and up. Ask, by voice or typing, and Bookworm reads the screen, taps, types,
scrolls and takes pictures in other apps, until the task is done or you say stop.

Asked for on 2026-12-29: "I want it to work like you on my laptop, where I could give it auto mode…
hands free when my surroundings are not optimal like in freezing cold… schedule posts to social media".

## How it works

| Part | Where |
| --- | --- |
| The hands: an Android AccessibilityService | `android/…/ScreenHands.kt` |
| Reading a screen into a short numbered list | `android/…/ScreenLook.kt` |
| The bar with STOP, which also keeps the page awake | `android/…/ScreenBar.kt` |
| Waking up for a scheduled task | `android/…/Schedules.kt` |
| Who may do what: ask mode, auto mode | `src/lib/phone/screenGrant.ts` |
| Look, choose one step, do it, look again | `src/lib/phone/screenAgent.ts` |
| Schedules | `src/lib/phone/schedules.ts` |
| Messages between the two | [CONTRACT.md](CONTRACT.md) |

**Why an accessibility service.** It is the one official way for an ordinary app. Google's Computer Control and
AppFunctions are for assistants the phone maker installs; Shizuku needs starting again after every restart.

**Why the page is in the bar.** Chromium freezes a page a minute after it goes out of sight, and an answer from the
model would never arrive. A page drawn in a visible window, however small, is not out of sight.

## What stops it

- STOP on the bar; "stop" out loud; volume down held for 1.5 seconds (gloves); the power button; its time running out.
- Never, whoever asks, decided in the app and not by the model: password fields, banks, wallets, password managers,
  Android's settings, installers, permission questions. It never unlocks the phone.
- It reads nothing unless a task you started is running.
- What is on the screen during a task goes to the AI model you chose for Chat.

## Checked on a Galaxy A16 (Android 16), 2026-12-29

Over the bridge, so the hands alone, with no model:

- Calculator: 12 × 3 = 36 by button names.
- Camera: VIDEO, Start recording, Pause (the count held at 4 seconds), Resume, Stop recording, all by name.
- YouTube: search opened, words typed, results read, scrolled. A stale number was refused.
- Settings: neither read nor touched. Home from there works.
- The page behind other apps for two minutes: 117 beats in 118 seconds, no gap; 11 of 11 requests answered.
- A touch under the bar reaches the app. A schedule 16 seconds ahead came 0.09 seconds late.
- An app update leaves the Android switch on.

Then through Chat, typed, on the same phone: the built site served from a laptop,
with a stand-in account and a real but tiny model (Qwen3 4B, on the laptop):

- "Open the camera app, go to video and tap start recording", then "press pause on the video recording" and "press stop
  recording", from inside the camera: each press took 1 to 2 seconds and the last two asked no model.
- Auto mode on and off by message. Ask mode: "press delete" in Gallery asked first; "no" left the file, "yes" pressed it.
- A button that is not there ("press banana"): it asked, and pressed nothing.
- STOP on the bar during a task (a touch sent over USB). "stop" as a message.
- A finished task saved as a program, then run from the home screen with no model: 3 seconds.
- A schedule approved on its card, 80 seconds ahead, Bookworm out of sight: started on the minute.

What that found, fixed since: a schedule was not heard by a page Android had frozen; the small model did not know when it
was done and went on pressing; a second request during a task was lost; "Move to Trash" did not count as deleting.

The 4B model works single steps. It fails sums in the calculator (it pressed 1 × 1) and at times only says it will do it.
Use a stronger model for longer tasks.

## Heard wrong

The first try by voice failed on the word "auto". The phone's own speech model (Moonshine), run on a laptop over six
synthetic voices, three speeds and two levels of noise, 54 recordings a phrase; right means auto mode was then switched
the way it was meant:

| Said | Heard word for word | Right |
|---|---|---|
| auto mode on | 12 | 35 |
| auto mode off | 10 | 23, and asks in 10 |
| take over | 48 | 48 |
| ask me first | 45 | 45 |
| stop taking over | 47 | 49 |

None was switched the wrong way. So "take over" and "ask me first" are what the app suggests. When on or off is lost
("automotive"), it asks. These are synthetic voices, not a person outdoors.

## Not checked

- A hosted model (the one people really use), and any social app. Nothing was ever posted.
- By voice: hands-free, "stop" out loud, the microphone while the camera records.
- Volume down held, and the power button: USB cannot press them the way a finger does.
- A schedule on a locked phone, after a restart, or with Bookworm closed.
- The picture path (`look_closer`) with a model that sees.

## Known limits

- Buttons are recognised as posting, sending or paying in English only. In another language it may not ask first.
- "Posted" is believed when a post or share button was pressed and the screen changed. Look for yourself when it matters.

- A locked phone: a scheduled task waits for the next unlock. A post booked in the network's own scheduler goes out anyway.
- Apps can hide private screens from it (Android 16), and Android 17's Advanced Protection switches it off.
- Installed from a download, Android first says "Restricted setting": Settings, Apps, BookWorm, the three dots,
  Allow restricted settings.
- X and LinkedIn forbid automating their apps. The risk to the account is the person's to take.
- Google Play would not accept an app whose AI plans and acts through this service. Bookworm is not on Google Play.

## Faster (Jan 2, 2027)

What took the time was one model round for every single tap. Reading the screen was already a numbered text list (the
accessibility tree), and a picture goes only when the list names too little. So:

- **Several sure steps per answer.** `act` takes `then`: up to three more taps, typing, scrolls or keys the model is
  sure of ("tap search, type, enter"). Each waits its turn and runs only if what it names is still on the screen, and
  in the same app. It goes through the same permission checks as any other step. One model round instead of three.
  This follows *Reuse, Rewrite, or Reject* (arXiv 2610.31712), which checks the live state before each reused step
  and hands back to the model on any mismatch.
- **A routine that no longer fits is fixed, not just stopped.** When a saved routine's screen step can't find its
  button (the app changed), the AI takes over in ask mode from that step, finishes the job, and replaces the rest of
  the routine with what it did, unless a step of it could not run by itself. *SkillDroid* (arXiv 2604.14872) does the
  same: recompile on failure. Off switch: localStorage `bw_program_repair` = `0`.
- **Less fixed waiting.** After opening an app it looks every quarter second instead of waiting 0.9 s. The app's own
  check after a tap that seemed to change nothing now looks every 150 ms, up to the old 1.2 s (needs app 4.9.0).

Saving a finished task as a routine ("save that as …") was already there, and so was playing a routine with no model.
