import { describe, expect, it } from 'vitest';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resamplePcm16 } from '../src/audio/resample.js';
import { findExecutable } from '../src/local/detect.js';
import { parseWhisperOutput, whisperCppAvailable, resolveWhisperCpp } from '../src/stt/whisper-cpp.js';
import { moonshineAvailable } from '../src/stt/moonshine.js';
import { kokoroAvailable } from '../src/tts/kokoro.js';
import { ollamaAvailable, listOllamaModels, OllamaLlmProvider } from '../src/llm/ollama.js';
import { encodeMulaw, generateSpeechLikeTone } from '../src/audio/mulaw.js';
import { transcribeWhisperCpp } from '../src/stt/whisper-cpp.js';
import { transcribeMoonshine } from '../src/stt/moonshine.js';
import { KokoroTtsProvider } from '../src/tts/kokoro.js';

describe('resamplePcm16', () => {
  it('keeps a constant signal through 8k→16k→8k', () => {
    const src = new Int16Array(80).fill(1234);
    const up = resamplePcm16(src, 8000, 16_000);
    expect(up.length).toBe(160);
    const down = resamplePcm16(up, 16_000, 8000);
    expect(down.length).toBe(80);
    expect(Math.abs((down[40] ?? 0) - 1234)).toBeLessThan(2);
  });
});

describe('local binary detection', () => {
  it('finds an executable on a fake PATH and ignores missing names', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-path-'));
    const bin = join(dir, 'whisper-cli');
    writeFileSync(bin, '#!/bin/sh\nexit 0\n');
    chmodSync(bin, 0o755);
    const prev = process.env.PATH;
    process.env.PATH = dir;
    try {
      expect(findExecutable(['whisper-cli'])).toBe(bin);
      expect(findExecutable(['definitely-not-installed-xyz'])).toBeUndefined();
    } finally {
      process.env.PATH = prev;
    }
  });
});

describe('whisper.cpp output parser', () => {
  it('reads JSON transcription and strips timestamped text lines', () => {
    expect(parseWhisperOutput('{"text":" Hello world "}')).toBe('Hello world');
    expect(
      parseWhisperOutput(JSON.stringify({ transcription: [{ text: 'Hi ' }, { text: ' there' }] })),
    ).toBe('Hi there');
    expect(parseWhisperOutput('[00:00.000 --> 00:01.000]  Hello\n[00:01.000 --> 00:02.000]  there')).toBe(
      'Hello there',
    );
  });
});

describe('optional local adapters (skip if missing, never download)', () => {
  it('reports whisper.cpp unavailable when no model is configured', () => {
    const prev = process.env.EUNLOR_WHISPER_MODEL;
    delete process.env.EUNLOR_WHISPER_MODEL;
    delete process.env.WHISPER_CPP_MODEL;
    try {
      const resolved = resolveWhisperCpp();
      if (!resolved.model) expect(whisperCppAvailable()).toBe(false);
    } finally {
      if (prev !== undefined) process.env.EUNLOR_WHISPER_MODEL = prev;
    }
  });

  it.skipIf(!whisperCppAvailable())('transcribes a short tone with a local whisper.cpp model', async () => {
    const mulaw = encodeMulaw(generateSpeechLikeTone(800, 8000));
    const text = await transcribeWhisperCpp(mulaw, { encoding: 'mulaw', sampleRate: 8000 });
    expect(typeof text).toBe('string');
  });

  it.skipIf(!moonshineAvailable())('transcribes a short tone with local Moonshine', async () => {
    const mulaw = encodeMulaw(generateSpeechLikeTone(800, 8000));
    const text = await transcribeMoonshine(mulaw, { encoding: 'mulaw', sampleRate: 8000 });
    expect(typeof text).toBe('string');
  });

  it('synthesizes µ-law audio from a local Kokoro server', async (ctx) => {
    if (!(await kokoroAvailable())) {
      ctx.skip();
      return;
    }
    const tts = new KokoroTtsProvider();
    const mulaw = await tts.synthesize('Hello from Eunlor.');
    expect(mulaw.length).toBeGreaterThan(800); // >100ms at 8kHz
  });

  it('completes a prompt with a locally tagged Ollama model', async (ctx) => {
    if (!(await ollamaAvailable())) {
      ctx.skip();
      return;
    }
    const models = await listOllamaModels();
    if (models.length === 0) {
      ctx.skip();
      return;
    }
    const llm = new OllamaLlmProvider({ model: models[0] });
    const text = await llm.complete('Reply with the single word pong.');
    expect(text.length).toBeGreaterThan(0);
  });
});
