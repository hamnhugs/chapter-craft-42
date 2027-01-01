#!/bin/sh
# Renders every sound, measures it, and asks the app's own speech detector
# whether it is talking (it says so after 8 frames in a row). ~20 s.
#   PY=<python with numpy and onnxruntime> docs/sounds/check.sh <silero_vad.onnx> [folder]
set -e
OUT=${2:-$(mktemp -d)}
node docs/sounds/render.mjs "$OUT"
"${PY:-python3}" -I docs/sounds/vad.py "$1" "$OUT"/*.wav | awk '{ split($0, a, "longest run "); n = a[2] + 0; f = $2; if (!(f in w) || n > w[f]) w[f] = n } END { for (f in w) print (w[f] >= 8 ? "TALKING " : "fine    ") f, "worst run", w[f]; for (f in w) if (w[f] >= 8) exit 1 }'
