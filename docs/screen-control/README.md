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

## Known limits

- A locked phone: a scheduled task waits for the next unlock. A post booked in the network's own scheduler goes out anyway.
- Apps can hide private screens from it (Android 16), and Android 17's Advanced Protection switches it off.
- Installed from a download, Android first says "Restricted setting": Settings, Apps, BookWorm, the three dots,
  Allow restricted settings.
- X and LinkedIn forbid automating their apps. The risk to the account is the person's to take.
- Google Play would not accept an app whose AI plans and acts through this service. Bookworm is not on Google Play.
