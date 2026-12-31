# The Android app updates itself

The app is in no store, so nothing updated it. Since 4.6.0 it does (`Updater.kt`).

- It asks GitHub for the latest release when opened (at most every 3 hours) and twice a day on Wi-Fi.
- On Wi-Fi it downloads the new version, then installs it once nothing is going on: app not on screen, no hands-free, program or screen task running.
- Otherwise a "BookWorm update" notification offers it for one tap. A tap may use mobile data.
- Android must once be told to allow it: "Install unknown apps" → BookWorm. The first tap opens that screen.
- Settings → Voice → App updates: installed version and "Check now". Older apps get a download link there.

Android checks the signing key itself. Silent installs need Android 12+, and Android refuses two within about 30 seconds: it then shows its own "Update" dialog.

## Releasing

Raise `versionCode` and `versionName` in `android/app/build.gradle`, merge, push a tag `apk-vX.Y.Z-native`. The tag's number is what apps compare. The release must hold the `.apk` and be GitHub's "latest".

## Testing an update

Serve a `latest.json` (`tag_name`, `assets[] {name, size, browser_download_url}`) and the newer apk on port 8787, then build both:

    ./gradlew assembleFullDebug -Pabi=x86_64 -PupdateFeed=http://10.0.2.2:8787/latest.json
    ./gradlew assembleFullDebug -Pabi=x86_64 -PupdateFeed=... -PasVersion=4.7.0 -PasCode=11

Run the emulator with `-gpu host`; `swiftshader_indirect` crashes when the app opens its page. Leave a minute between two silent installs.
