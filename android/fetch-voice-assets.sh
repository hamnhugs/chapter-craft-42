#!/usr/bin/env bash
# Downloads the on-device speech engine and models the app bundles:
#   sherpa-onnx 2.0.4 Android library (k2-fsa, Apache-2.0)
#   keyword spotter  — zipformer gigaspeech 3.3M (int8)      → wake phrase
#   voice activity   — Silero VAD                              → turn endings
#   recognizer       — Moonshine Tiny English, quantized 2026  → transcripts
#   speaker          — 3D-Speaker CAM++, voxceleb (28 MB)      → whose voice
# Idempotent: skips what is already there. Used by CI and local builds.
set -euo pipefail
cd "$(dirname "$0")"
REL=https://github.com/k2-fsa/sherpa-onnx/releases/download
LIBS=app/libs
VOICE=app/src/main/assets/voice
mkdir -p "$LIBS" "$VOICE/kws" "$VOICE/asr"
tmp=$(mktemp -d); trap 'rm -rf "$tmp"' EXIT

get() { # url dest
  [ -s "$2" ] && return 0
  echo "↓ $(basename "$2")"
  curl -fsSL --retry 3 -o "$2.part" "$1" && mv "$2.part" "$2"
}

get "$REL/v2.0.4/sherpa-onnx-2.0.4.aar" "$LIBS/sherpa-onnx-2.0.4.aar"
get "$REL/asr-models/silero_vad.onnx" "$VOICE/silero_vad.onnx"
# "recongition" is how the release is spelled.
get "$REL/speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx" "$VOICE/speaker.onnx"

if [ ! -s "$VOICE/kws/encoder.int8.onnx" ]; then
  echo "↓ keyword spotter"
  curl -fsSL --retry 3 "$REL/kws-models/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01.tar.bz2" | tar xj -C "$tmp"
  m="$tmp/sherpa-onnx-kws-zipformer-gigaspeech-3.3M-2024-01-01"
  cp "$m/encoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx" "$VOICE/kws/encoder.int8.onnx"
  cp "$m/decoder-epoch-12-avg-2-chunk-16-left-64.int8.onnx" "$VOICE/kws/decoder.int8.onnx"
  cp "$m/joiner-epoch-12-avg-2-chunk-16-left-64.int8.onnx" "$VOICE/kws/joiner.int8.onnx"
  cp "$m/tokens.txt" "$VOICE/kws/tokens.txt"
fi

if [ ! -s "$VOICE/asr/encoder_model.ort" ]; then
  echo "↓ recognizer"
  curl -fsSL --retry 3 "$REL/asr-models/sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27.tar.bz2" | tar xj -C "$tmp"
  m="$tmp/sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27"
  cp "$m/encoder_model.ort" "$m/decoder_model_merged.ort" "$m/tokens.txt" "$VOICE/asr/"
fi

# "activate hands free mode", as BPE tokens of the keyword model (generated
# with sherpa_onnx.text2token against its bpe.model). The second line catches
# "handsfree" said as one word. :1.5 boost, #0.35 threshold — tested against
# 36 spoken positives and 96 near-miss sentences with 0 false triggers
# (docs/native-hands-free/README.md).
cat > "$VOICE/kws/keywords.txt" <<'KW'
▁ ACT IV ATE ▁HAND S ▁F RE E ▁MO DE :1.5 #0.35 @activate_hands_free_mode
▁ ACT IV ATE ▁HAND S F RE E ▁MO DE :1.5 #0.35 @activate_handsfree_mode
KW
du -sh "$LIBS" "$VOICE"
