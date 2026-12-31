# "Activate hands free mode" from anywhere

Say it with the screen off, in another app, or with BookWorm closed. A short
tone answers at once, then "Hands-free is on." and the conversation starts.

It needs **app 4.2 or newer** (`apk-v4.2-native`). A web page cannot do this on
Android; docs/native-hands-free/README.md says why.

**Never run on a real phone.** Tested in Android emulators, with synthetic
voices and a stand-in AI model.

## Turning it on

Settings → Voice → Hands-free:
- **Wake phrase**: off until you turn it on.
- **Hear it with the app closed**: on once the wake phrase is on. Android then
  asks whether BookWorm may ignore battery saving; say yes.
- **Listen again after a restart**: optional, see below.

## How it works

- **The microphone** belongs to a foreground service that starts while the app
  is on screen. Android lets it keep the mic after that.
- **Two checks.** A tiny keyword model listens all day. When it thinks it heard
  the phrase, the bigger recogniser reads the last three seconds back. Both run
  on the phone; no sound leaves it while it waits.
- **The page outlives the window** (`WebHost.kt`). If Android has thrown the
  page away to save memory, the phrase loads a fresh one.
- **A web view attached to no window counts as visible**, so its timers run at
  full speed with the screen off. Attached to a hidden window, they are slowed.
- **The app remembers the setting**, not the page: if Android kills the app just
  after the phrase was turned on, the page's copy may not be saved yet.
- **If it can't start** within 30 seconds (no signal, signed out), the phone
  says so out loud.
- **A new version of the site** waits until the conversation is over
  (`holdReloads` in `useHandsFree.ts`).

## After a phone restart

Android doesn't let an ordinary app open the microphone by itself. So:
- **Normally:** a notification says "Tap so BookWorm can hear you". One tap.
- **As the phone's assistant app:** it listens again with no tap. This replaces
  Gemini on the power button, so it is a choice, not the default.
- **Force stop** in Android settings ends everything until the app is opened.

## Measured

Phrase, 18 synthetic-voice clips and 48 near-misses, each in quiet and in noise:

| | Caught | False starts |
|---|---|---|
| Quiet | 18/18 | 0/48 |
| Noise, 10 dB | 16/18 | 0/48 |
| Noise, 5 dB | 15/18 | 0/48 |

Real rooms and voices will be worse. Battery use has not been measured.

## Sources

- [Foreground service types](https://developer.android.com/develop/background-work/services/fgs/service-types):
  no microphone service from a restart.
- [Background start limits](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start)
- [Android 17 changes](https://developer.android.com/about/versions/17/behavior-changes-17):
  background sound needs a foreground service. The app targets 35 for now.

## Running the phone tests

`phone.mjs` talks to the real app in an emulator and checks what it does.

1. Build the site: `VITE_SUPABASE_URL=http://localhost:8098
   VITE_SUPABASE_PUBLISHABLE_KEY=test npx vite build --outDir <site>`
2. Serve it: `node docs/wake-anywhere/server.mjs <site>`
3. Start an emulator with `-grpc 8554 -port 5580`.
4. In `android/`: `gradle assembleFullDebug -Pabi=x86_64 -PstartUrl=http://localhost:8098/`,
   then install the APK.
5. `audio.py` needs `grpcio`, plus `emulator_controller_pb2*.py` generated from
   the emulator's `lib/emulator_controller.proto`, on `PYTHONPATH`.
6. `CLIPS` holds 16 kHz mono wavs: `wake`, `question`, `stop`, `miss1`–`miss3`.
7. `node docs/wake-anywhere/phone.mjs [scenario…]`

Two emulators can share the work: set `SERIAL`, `GRPC_PORT` and `DEV_PORT` for
the second. Sending sound while nothing records crashes the emulator.

## Check on a real phone

- [ ] Screen off, phone on a table: the phrase starts it, a question is answered.
- [ ] Swipe the app away, wait an hour, say it again.
- [ ] After a phone call and after a voice message in another app.
- [ ] Restart the phone: the notification appears, and one tap works.
- [ ] Battery over a day.
