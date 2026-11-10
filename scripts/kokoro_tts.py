#!/usr/bin/env python3
"""One-shot Kokoro ONNX synthesis. Writes a WAV file. Never downloads models."""
from __future__ import annotations

import argparse
import sys
from pathlib import Path


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument("--model", required=True)
    p.add_argument("--voices", required=True)
    p.add_argument("--text", required=True)
    p.add_argument("--voice", default="af_heart")
    p.add_argument("--speed", type=float, default=1.0)
    p.add_argument("--lang", default="en-us")
    p.add_argument("--out", required=True)
    args = p.parse_args()
    if not Path(args.model).is_file() or not Path(args.voices).is_file():
        print("kokoro model or voices file missing; no download attempted", file=sys.stderr)
        return 2
    from kokoro_onnx import Kokoro
    import soundfile as sf

    k = Kokoro(args.model, args.voices)
    samples, sr = k.create(args.text, voice=args.voice, speed=args.speed, lang=args.lang)
    sf.write(args.out, samples, sr, subtype='PCM_16')
    print(f"{args.out} sr={sr} seconds={len(samples)/sr:.3f}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
