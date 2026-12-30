"""Does the app's speech detector take the send sound for talking?
   python -I vad.py android/app/src/main/assets/voice/silero_vad.onnx send.wav… --speech spoken.wav
Needs numpy and onnxruntime. The app calls it talking after 8 frames (0.25 s) over 0.5."""
import sys, wave, numpy as np, onnxruntime as ort
m = ort.InferenceSession(sys.argv[1])
def load(p):
    w = wave.open(p); a = np.frombuffer(w.readframes(w.getnframes()), np.int16).reshape(-1, w.getnchannels()).mean(1) / 32768; r = w.getframerate()
    t = np.arange(0, len(a) / r, 1 / 16000); return np.interp(t, np.arange(len(a)) / r, a).astype(np.float32)
def run(x):
    h = np.zeros((2, 1, 64), np.float32); c = h.copy(); top = cur = longest = 0
    for i in range(0, len(x) - 512, 512):
        p, h, c = m.run(None, {"x": x[i:i + 512][None], "h": h, "c": c}); p = float(np.ravel(p)[0])
        top = max(top, p); cur = cur + 1 if p > .5 else 0; longest = max(longest, cur)
    return top, longest
speech = False; rng = np.random.default_rng(1)
for f in sys.argv[2:]:
    if f == "--speech": speech = True; continue
    s = load(f)
    for g in ((1,) if speech else (.25, 1, 4, 8)):
        worst = (0, 0)
        for shift in ((0,) if speech else range(0, 512, 64)):
            x = np.concatenate([np.zeros(1600 + shift, np.float32), s * g]); x = np.clip(x + rng.normal(0, .002, len(x)).astype(np.float32), -1, 1)
            worst = tuple(max(a, b) for a, b in zip(worst, run(x)))
        print(f"{'SPEECH' if speech else 'sound '} {f.split('/')[-1]} x{g}: top score {worst[0]:.3f}, longest run {worst[1]} frames")
