# The Play Store version

Built 2026-12-31. One Android project, two apps:

| | `full` (GitHub, the website's download) | `play` (Play Store) |
|---|---|---|
| Id | `io.github.hamnhugs.twa` | `com.bookwormstudio.app` |
| Reading, Listen, Chat, hands-free, wake phrase, camera | yes | yes |
| Taps and types in other apps (accessibility) | yes | no |
| Contacts, alarms, calls and texts filled in, screenshots | yes | no |
| Programs, scheduled tasks, home screen icons | yes | no |
| Installs its own updates | yes | no, the store does |
| Can be the phone's assistant app | yes | no |
| Asks to be left out of battery saving | yes | no |

The left-out parts are not switched off, they are not in the file. They live in `android/app/src/full`; `android/app/src/play/…/LeftOut.kt` stands in for them. Both apps can be on one phone. `src/test/phoneTool.test.ts` fails if a full-only permission slips into the shared part.

The app tells the page `store: true`. The page then shows no phone tools, no update button, no assistant row, and nothing that leads to a payment.

## Rules this was built for (checked 2026-12-31)

- New apps must target Android 16 since 31 August 2026: `play` does.
- Native code must work with 16 KB memory pages (updates from 1 February 2027): the speech engine does.
- An app with an AI chat needs a way to report a reply without leaving it: the flag beside Copy. Reports land in Admin → Messages.
- An app with accounts needs account deletion, in the app and on the web: Settings → Account, and `/delete-account.html`.
- Digital goods must be sold through Google. Nothing is sold today (`src/lib/openAccess.ts`). If the paid plan returns, `openPricing` stays shut in this version.

## Making the file

GitHub → Actions → "Build & Release BookWorm APK" → Run workflow. Download **BookWorm-Play-Store** (`.aab`). Raise `versionCode` and `versionName` under `play` in `android/app/build.gradle` for each upload.

On this computer: `cd android && ./gradlew bundlePlayRelease` (unsigned without the key).

## In the Play Console

1. Make a developer account (one-time fee, identity check). A new personal account must first run a **closed test with at least 12 people for 14 days in a row**.
2. Create the app, free, and upload the `.aab` to the closed test.
3. App content:
   - Privacy policy: `https://bookwormstudio.com/privacy.html`
   - Account deletion: `https://bookwormstudio.com/delete-account.html`
   - Sign-in needed: give the reviewers a test account with a book in it.
   - Ads: none. Audience: 13 and over, not made for children.
   - Foreground service, media playback: "BookWorm reads a reply or a book aloud and goes on when the person leaves the app. A notification shows the whole time and has a Stop button."
   - Foreground service, microphone: "The person turns on hands-free or the wake phrase, and the app listens for their voice with the screen off. A notification shows the whole time and has a Stop button." It wants a short video of that.
   - Data safety: email, the person's files, messages and app activity are collected, sent encrypted, and can be deleted. Speech is turned into words on the phone and the sound is not sent.

## Never tried

An upload to Google, a real phone, Android 16 itself (run on an Android 14 emulator), Google sign-in in this version, and the microphone in it.
