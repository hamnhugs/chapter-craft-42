# Hands-free with the screen off, and the wake phrase

**Since app 4.2 the wake phrase also works with the screen off and the app closed: see docs/wake-anywhere/README.md.**

**Status (2026-12-12):**
- Built on the `native-hands-free` branch.
- Web side: tested in headless Chromium with a fake app bridge.
- Speech models: tested on a desktop with synthetic voices.
- **Never run on a real phone.** The APK is compiled in CI (`build-apk.yml`).

## Behind other apps and with the screen off (2027-01-02, app 4.9)

Reported on the Galaxy A16: hands-free went quiet in the background. Reproduced there (Android 16, WebView 159):
the page stopped running 61 seconds after the app was left.

- **Why.** Chromium freezes a page after one minute out of sight without sound (`kStopInBackground` in
  `page_scheduler_impl.cc`): timers, network answers and messages. Taking the WebView out of its window does not
  help: one that was ever in a window counts as hidden outside it (`BrowserViewRenderer::IsClientVisible`).
- **Hands-free.** While a conversation is on, `PageView.kt` keeps telling the page its window is visible. The page
  hears the truth in a `front` message, and `nativeShell.ts` makes `document.hidden` say it, so everything in the
  page that rests when hidden still does.
- **Reading aloud without hands-free.** There was no service at all, so Android counted the app as idle, and logged
  "background playback would be muted". `SpeakingService.kt` (type mediaPlayback) now runs while a reply or a book
  is read, with a Stop button. Android 17 requires this:
  https://developer.android.com/about/versions/17/changes/bg-audio
- **Left.** If the app is swiped away in the middle of a conversation its window is gone, and the page can still
  freeze after a silent minute. Play Store: the mediaPlayback service needs its own declaration in Play Console.

## What it does

- **"Activate hands free mode":**
  - Say it while the BookWorm Android app is on screen, on any tab.
  - The app switches to Chat, says "Hands-free is on.", and starts listening.
  - It's opt-in: Settings → Voice → Hands-free → **Wake phrase**.
- **Hands-free keeps going with the screen off.**
  - Turn the screen off mid-conversation and keep talking.
  - Replies are still spoken.
  - The notification shows listening, thinking or speaking, and has a **Stop** button.
  - The session ends itself after 5 quiet minutes, as before.
- Ending by voice ("stop hands free") works the same as on the web.

## Why it needs an app (research, December 2026)

A web page can't do this on an Android phone. That includes the old Trusted Web Activity (TWA) app, which *is* Chrome.

- **Recognition stops when the page is hidden.** Web Speech recognition aborts when the page is hidden. Chromium's `third_party/blink/renderer/modules/speech/speech_recognition.cc` does this in `PageVisibilityChanged()`, under `IS_ANDROID`, by calling `abort()`. Locking the screen hides the page.
- **There's no on-device recognition on Android.** Chrome's on-device recognition (`processLocally`) isn't available there. A Chrome engineer said so on blink-dev on 2026-05-06.
- **Background mic access is desktop-only.** Chrome's background media-capture foreground service sits behind `kAndroidEnableBackgroundMediaCapturing`.
  - That flag is off by default.
  - It is forced on only for desktop Android: crbug.com/426461170 says "no conclusion" for phones.
  - Android gives a background app's mic silence when it has no foreground service.
- **ChatGPT and Gemini work around this the same way:** they keep voice going with the screen off only in their native apps.

So the app owns the microphone itself, in a foreground service of type `microphone`.

## How it's built

```
android/ (Kotlin)
  MainActivity    WebView on https://bookwormstudio.com
                  + message port "BookwormNative", injected only on that origin
                    (androidx.webkit addWebMessageListener)
  HandsFreeService  foreground service (microphone): AudioRecord 16 kHz
                  → open recognizer?  Silero VAD → Moonshine Tiny → "final"
                  → wake phrase on?   sherpa-onnx keyword spotter → "wake"
  PhoneTts        Android TextToSpeech behind the page's speechSynthesis
  VoiceHub        shared flags + start/stop of the service

src/lib/nativeShell.ts    bridge, wake setting, sign-in hand-off, downloads
src/lib/nativeSpeech.ts   SpeechRecognition + speechSynthesis backed by the app
src/hooks/useHandsFree.ts the same state machine; in the app it tells the
                          service when a session starts and ends, and holds
                          no wake lock (the screen may sleep)
```

**Hands-free code is unchanged.** Inside the app, `window.SpeechRecognition` and `speechSynthesis` are swapped for app-backed versions before any module loads (`main.tsx` imports `nativeShell` first). So hands-free, dictation and the browser voice all keep their code. `nativeSpeech.test.ts` covers the stand-ins.

**Barge-in is off in the app.** Its VAD needs a second microphone stream, and the app already owns the mic.

**Models are bundled by `android/fetch-voice-assets.sh`:**
- sherpa-onnx 2.0.4 AAR
- keyword spotter: zipformer gigaspeech 3.3M int8
- Silero VAD
- Moonshine Tiny English, quantized 2026-02-27

They aren't committed. CI downloads and caches them. The APK is arm64 only.

### Model choices (measured on this desktop, Piper voices)

Test set: 6 Piper voices × 11 phrases, clean and with pink noise (132 clips).

| | Result |
|---|---|
| Wake phrase, `:1.5 #0.35` | 36/36 caught, 0/96 false triggers |
| Wake phrase over 7.5 min of continuous non-wake speech | 0 false triggers |
| Moonshine Tiny 2026 (43 MB) | 4.1% word error, real-time factor 0.021 |
| Parakeet 110M CTC (131 MB) | 6.6% word error, garbled casing ("ChHapPTterR") |
| VAD 0.9 s pause + Moonshine, continuous stream | 3/3 turns split correctly and transcribed word-perfect |

- The false-trigger set included "activate my account", "hands free mode for calls while driving", and "the hand of the free market activates new modes".
- The *mobile* variant of the keyword-spotting model crashes in onnxruntime ("Reshape" error), so the regular one is used.
- Synthetic voices aren't real people in real rooms. Expect worse in noise, and tune `#0.35` on the phone if it misfires.

## Google sign-in

Google blocks sign-in inside a WebView, so the flow goes through Chrome:

1. **Google** opens `public/native-signin.html?start=1` in a Chrome Custom Tab, with a random state saved for that tab.
2. **Broker:** the page goes to Lovable's OAuth broker, with `redirect_uri` set to the site root.
3. **Return:** the root's `main.tsx` sees this tab's state and forwards the token fragment to `native-signin.html` instead of signing Chrome in.
4. **Hand-off:** a "Return to the BookWorm app" button sends `intent://signin#Intent;scheme=bookworm;package=io.github.hamnhugs.twa;…`. Only this app can receive that intent, and the page calls `supabase.auth.setSession`.

It's a fresh session, not Chrome's: Supabase refresh tokens are single-use, and two holders of one session sign each other out.

**Email sign-in** works directly in the WebView.

**Never run with a real Google account.** If the broker answers differently from the normal web flow, step 3 is where it breaks.

## Install / test on the phone

1. Actions → *Build & Release BookWorm APK* → run on `native-hands-free` (or merge, then run on main). Download the `BookWorm-APK` artifact.
2. **Coming from 4.2 or older, uninstall the old BookWorm app first.** Those builds were signed with throwaway keys. Uninstalling also clears its sign-in.
3. Install and sign in. Allow the microphone and notifications when asked.
4. **Test checklist:**
   - [ ] Settings → Wake phrase on. From the Library tab, say "activate hands free mode". It should go to Chat and say "Hands-free is on."
   - [ ] Ask something. Turn the screen off while it answers. The answer should keep playing, and the next question asked with the screen off should be answered.
   - [ ] Notification shows listening / thinking / speaking. **Stop** ends it.
   - [ ] "Stop hands free" ends it by voice.
   - [ ] Leave it quiet for 5 minutes with the screen off. It should say it's off.
   - [ ] Dictation (mic button) works.
   - [ ] Google sign-in round trip.
   - [ ] Inworld voice with the screen off (WebView audio element).
   - [ ] Battery over a 30-minute screen-off session.

## Known gaps / risks

- **WebView behaviour with the screen off is the biggest unknown.** I'm confident the WebView keeps running JS and playing `<audio>` (the app has a foreground service, the renderer is held at IMPORTANT, and the WebView is never paused), but it hasn't been seen on a device.
  - If Inworld audio stops with the screen off, the fallback is to turn Inworld off in hands-free, which uses the phone voice, which plays from the app.
- **The wake phrase is native-only.** In a normal browser the setting says it needs the app. A browser version would need a custom sherpa-onnx WASM build: no official KWS bundle exists.
- **Signing:** since 4.2.1 every build uses one permanent key (secrets `ANDROID_KEYSTORE_BASE64` and `ANDROID_KEYSTORE_PASSWORD`), so updates install over each other.
- **Downloads from the page:** `<a download>` blob saves go to the phone's Downloads through the app. Other download kinds are untested.
