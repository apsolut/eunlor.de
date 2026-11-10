#!/usr/bin/env bash
# Install free local-mode tools: whisper.cpp (tiny.en), Kokoro ONNX, Ollama (llama3.2:1b).
# Never hits paid APIs. Idempotent. Models stay in ./models (gitignored).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
MODELS="$ROOT/models"
TOOLS="$ROOT/tools"
mkdir -p "$MODELS/kokoro" "$MODELS/ollama" "$TOOLS"

echo "==> whisper.cpp (prebuilt) + ggml-tiny.en"
if [[ ! -x "$TOOLS/whisper.cpp/whisper-cli" ]]; then
  tmp="$(mktemp -d)"
  curl -fL --retry 3 -o "$tmp/whisper.tgz" \
    "https://github.com/ggml-org/whisper.cpp/releases/download/b4938/whisper-bin-ubuntu-x64.tar.gz"
  tar -xzf "$tmp/whisper.tgz" -C "$tmp"
  mkdir -p "$TOOLS/whisper.cpp"
  cp -a "$tmp"/whisper-bin-ubuntu-x64/. "$TOOLS/whisper.cpp/"
  rm -rf "$tmp"
fi
if [[ ! -f "$MODELS/ggml-tiny.en.bin" ]]; then
  curl -fL --retry 3 -o "$MODELS/ggml-tiny.en.bin" \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-tiny.en.bin?download=true"
fi
# Prefer base.en when present (~142MB); improves proper nouns such as "Eunlor".
if [[ ! -f "$MODELS/ggml-base.en.bin" ]]; then
  echo "==> ggml-base.en (optional, better proper nouns)"
  curl -fL --retry 3 -o "$MODELS/ggml-base.en.bin" \
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin?download=true"
fi

echo "==> Kokoro ONNX (int8) + voices + venv"
if [[ ! -x "$TOOLS/ttsvenv/bin/python" ]]; then
  python3 -m venv "$TOOLS/ttsvenv"
  "$TOOLS/ttsvenv/bin/pip" install -q --upgrade pip
  "$TOOLS/ttsvenv/bin/pip" install -q 'kokoro-onnx==0.6.1' soundfile
fi
if [[ ! -f "$MODELS/kokoro/kokoro-v1.0.int8.onnx" ]]; then
  curl -fL --retry 3 -o "$MODELS/kokoro/kokoro-v1.0.int8.onnx" \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/kokoro-v1.0.int8.onnx"
fi
if [[ ! -f "$MODELS/kokoro/voices-v1.0.bin" ]]; then
  curl -fL --retry 3 -o "$MODELS/kokoro/voices-v1.0.bin" \
    "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0/voices-v1.0.bin"
fi

echo "==> Ollama (CPU) + llama3.2:1b"
if [[ ! -x "$TOOLS/ollama/bin/ollama" ]]; then
  tmp="$(mktemp -d)"
  curl -fL --retry 3 -o "$tmp/ollama.tgz" \
    "https://github.com/ollama/ollama/releases/download/v0.12.6/ollama-linux-amd64.tgz"
  mkdir -p "$TOOLS/ollama"
  tar -xzf "$tmp/ollama.tgz" --exclude='lib/ollama/cuda_v12' --exclude='lib/ollama/cuda_v13' -C "$TOOLS/ollama"
  rm -rf "$tmp"
fi

export OLLAMA_HOST="${OLLAMA_HOST:-127.0.0.1:11434}"
export OLLAMA_MODELS="$MODELS/ollama"
export LD_LIBRARY_PATH="$TOOLS/ollama/lib/ollama:${LD_LIBRARY_PATH:-}"
if ! curl -sf "http://${OLLAMA_HOST#http://}/api/tags" >/dev/null; then
  echo "Starting ollama serve on $OLLAMA_HOST ..."
  nohup "$TOOLS/ollama/bin/ollama" serve >"$ROOT/runs/ollama-serve.log" 2>&1 &
  for i in $(seq 1 30); do
    curl -sf "http://${OLLAMA_HOST#http://}/api/tags" >/dev/null && break
    sleep 0.5
  done
fi
"$TOOLS/ollama/bin/ollama" pull llama3.2:1b

cat <<MSG

Local mode is ready.

  export PATH="$TOOLS/whisper.cpp:$TOOLS/ollama/bin:\$PATH"
  export EUNLOR_WHISPER_BIN="$TOOLS/whisper.cpp/whisper-cli"
  if [[ -f "$MODELS/ggml-base.en.bin" ]]; then
    export EUNLOR_WHISPER_MODEL="$MODELS/ggml-base.en.bin"
  else
    export EUNLOR_WHISPER_MODEL="$MODELS/ggml-tiny.en.bin"
  fi
  export EUNLOR_WHISPER_PROMPT="Eunlor."
  export EUNLOR_KOKORO_PYTHON="$TOOLS/ttsvenv/bin/python"
  export EUNLOR_KOKORO_ONNX="$MODELS/kokoro/kokoro-v1.0.int8.onnx"
  export EUNLOR_KOKORO_VOICES="$MODELS/kokoro/voices-v1.0.bin"
  export EUNLOR_OLLAMA_MODEL=llama3.2:1b
  # If you already export OLLAMA_HOST, a scheme is optional; Eunlor accepts host:port.

  pnpm exec tsx src/cli/index.ts call --local

Docker alternative (after this script, so models exist):

  docker compose --profile local up --build

MSG
