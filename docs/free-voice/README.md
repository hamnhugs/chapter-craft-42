# The free voice

Free users hear the voice that is already on their phone or computer. It costs
nothing, needs no key, and mostly works with no signal. It was there before,
but the app took whichever voice the device put first, often the worst one.

`lib/freeVoice.ts` now ranks the device's voices by what their makers call
them (natural, premium, enhanced), skips the joke voices, and uses the best
one in the person's language. Settings → Voice → Free voice lets them hear and
choose another. Reading aloud, read-along and hands-free all use it.

In the Android app the phone's own voice is picked by the app itself, so a
better one there comes with the next APK (`PhoneTts.kt`).

Looked at and not built: Kokoro on a server of our own. It sounds better, but
a server that is always on costs money every month whether anyone talks or
not. Kokoro can also run inside the Android app, on the speech library that
already hears the person (sherpa-onnx), for a download of about 100 MB. That
would be free and private, and is the next thing to try if the phone's voice
isn't good enough.
