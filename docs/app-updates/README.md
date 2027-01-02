# The Android app updates itself

The app is in no store, so nothing updated it. Since 4.6.0 it does (`Updater.kt`).

- It asks GitHub for the latest release every time it is opened, hourly when you come back to it, and twice a day on Wi-Fi.
- **Since 4.8.0 a dialog offers a newer version at every start**: "Update now" or "Later" (quiet until the next start). Then a progress bar. It stays away during hands-free, a program or a screen task. It is Android's dialog, not the page's: it works with notifications off and with a page that won't load.
- On Wi-Fi it downloads the new version, then installs it once nothing is going on: app not on screen, no hands-free, program or screen task running.
- A "BookWorm update" notification offers it too, if notifications are allowed. A tap may use mobile data.
- After an update the app is closed and must be opened by hand: Android blocks an app that opens itself (seen on Android 16).
- Google Play Protect may ask to scan a version it has not seen ("Scan app"), with a fingerprint to skip it. Nothing in the app can prevent that.
- Android must once be told to allow it: "Install unknown apps" → BookWorm. The first tap opens that screen.
- Settings → Voice → App updates: installed version and "Check now". Older apps get a download link there.

Android checks the signing key itself. Silent installs need Android 12+, and Android refuses two within about 30 seconds: it then shows its own "Update" dialog.

## Google's developer verification (2027)

Google is extending developer verification to all Android apps, from 2027, country by country. Its FAQ says updates to *unregistered* apps will then fail, unless installed over USB (adb) or with the phone's "advanced flow" on. So `io.github.hamnhugs.twa` must be registered with its signing key (SHA-256 `cc6d2d76…e5d131`, in build-apk.yml) in the Android Developer Console: free for up to 50 devices, $25 for everyone, or through a Play Console account. Not done yet (1 January 2027). https://developer.android.com/developer-verification

Silent installs also need a recent `targetSdk`: 34 on Android 16, 35 on Android 17, rising each year.

## Releasing

Raise `versionCode` and `versionName` in `android/app/build.gradle`, merge, push a tag `apk-vX.Y.Z-native`. The tag's number is what apps compare. The release must hold the `.apk` and be GitHub's "latest".

## Testing an update

On a real phone, next to the real app: add `-PsideBySide`, use `http://127.0.0.1:8787/latest.json` as the feed and run `adb reverse tcp:8787 tcp:8787`. On an emulator:

Serve a `latest.json` (`tag_name`, `assets[] {name, size, browser_download_url}`) and the newer apk on port 8787, then build both:

    ./gradlew assembleFullDebug -Pabi=x86_64 -PupdateFeed=http://10.0.2.2:8787/latest.json
    ./gradlew assembleFullDebug -Pabi=x86_64 -PupdateFeed=... -PasVersion=4.7.0 -PasCode=11

Run the emulator with `-gpu host`; `swiftshader_indirect` crashes when the app opens its page. Leave a minute between two silent installs.
