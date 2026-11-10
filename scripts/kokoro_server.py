#!/usr/bin/env python3
"""Tiny OpenAI-compatible Kokoro HTTP server for the local compose profile."""
from __future__ import annotations

import json
import os
import tempfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import soundfile as sf
from kokoro_onnx import Kokoro

MODEL = os.environ.get("EUNLOR_KOKORO_ONNX", "")
VOICES = os.environ.get("EUNLOR_KOKORO_VOICES", "")
VOICE = os.environ.get("EUNLOR_KOKORO_VOICE", "af_heart")
HOST = os.environ.get("KOKORO_HOST", "0.0.0.0")
PORT = int(os.environ.get("KOKORO_PORT", "8880"))

if not Path(MODEL).is_file() or not Path(VOICES).is_file():
    raise SystemExit("EUNLOR_KOKORO_ONNX and EUNLOR_KOKORO_VOICES must point at existing files")

ENGINE = Kokoro(MODEL, VOICES)


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt: str, *args) -> None:  # noqa: A003
        sys_stdout = __import__("sys").stdout
        sys_stdout.write("[kokoro] " + (fmt % args) + "\n")

    def _send(self, code: int, body: bytes, content_type: str) -> None:
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:  # noqa: N802
        if self.path in ("/health", "/v1/models"):
            self._send(200, b'{"ok":true,"model":"kokoro"}', "application/json")
            return
        self._send(404, b'{"error":"not found"}', "application/json")

    def do_POST(self) -> None:  # noqa: N802
        if self.path != "/v1/audio/speech":
            self._send(404, b'{"error":"not found"}', "application/json")
            return
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length)
        try:
            payload = json.loads(raw.decode("utf-8"))
        except json.JSONDecodeError:
            self._send(400, b'{"error":"invalid json"}', "application/json")
            return
        text = payload.get("input") or payload.get("text") or ""
        voice = payload.get("voice") or VOICE
        speed = float(payload.get("speed") or 1.0)
        if not text:
            self._send(400, b'{"error":"missing input"}', "application/json")
            return
        samples, sr = ENGINE.create(text, voice=voice, speed=speed, lang="en-us")
        with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
            sf.write(tmp.name, samples, sr, subtype='PCM_16')
            body = Path(tmp.name).read_bytes()
        self._send(200, body, "audio/wav")


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[kokoro] listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()
