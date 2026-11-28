import { describe, expect, it } from 'vitest';
import { RUN_LOCAL_STACK_TESTS } from './setup-hermetic.js';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resamplePcm16 } from '../src/audio/resample.js';
import { findExecutable } from '../src/local/detect.js';
import { parseWhisperOutput, whisperCppAvailable, resolveWhisperCpp } from '../src/stt/whisper-cpp.js';
import { moonshineAvailable } from '../src/stt/moonshine.js';
import { kokoroAvailable } from '../src/tts/kokoro.js';
import { ollamaAvailable, listOllamaModels, OllamaLlmProvider, ollamaBaseUrl } from '../src/llm/ollama.js';
import { encodeMulaw, generateSpeechLikeTone, wavToPcm16 } from '../src/audio/mulaw.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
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

describe('ollamaBaseUrl', () => {
  it('accepts OLLAMA_HOST without a scheme', () => {
    const prev = process.env.OLLAMA_HOST;
    const prevUrl = process.env.EUNLOR_OLLAMA_URL;
    delete process.env.EUNLOR_OLLAMA_URL;
    process.env.OLLAMA_HOST = '127.0.0.1:11434';
    try {
      expect(ollamaBaseUrl()).toBe('http://127.0.0.1:11434');
    } finally {
      if (prev === undefined) delete process.env.OLLAMA_HOST;
      else process.env.OLLAMA_HOST = prev;
      if (prevUrl !== undefined) process.env.EUNLOR_OLLAMA_URL = prevUrl;
    }
  });
});

describe('optional local adapters (skip if missing, never download)', () => {
  it('reports whisper.cpp unavailable when no model is configured', () => {
    const prev = process.env.EUNLOR_WHISPER_MODEL;
    delete process.env.EUNLOR_WHISPER_MODEL;
    delete process.env.WHISPER_CPP_MODEL;
    try {
      expect(
        whisperCppAvailable({ bin: '/tmp/eunlor-missing-whisper-cli', model: '/tmp/eunlor-missing-ggml.bin' }),
      ).toBe(false);
    } finally {
      if (prev !== undefined) process.env.EUNLOR_WHISPER_MODEL = prev;
    }
  });

  it.skipIf(!RUN_LOCAL_STACK_TESTS || !whisperCppAvailable())(
    'transcribes a spoken English fixture with a local whisper.cpp model',
    async () => {
      const wav = readFileSync(resolve('fixtures/hello-eunlor-16k.wav'));
      const { pcm, sampleRate } = wavToPcm16(wav);
      const text = await transcribeWhisperCpp(
        Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
        { encoding: 'linear16', sampleRate },
      );
      expect(text.toLowerCase()).toMatch(/hello/);
      expect(text.toLowerCase()).toMatch(/help/);
    },
    60_000,
  );

  it.skipIf(!RUN_LOCAL_STACK_TESTS || !moonshineAvailable())('transcribes a short tone with local Moonshine', async () => {
    const mulaw = encodeMulaw(generateSpeechLikeTone(800, 8000));
    const text = await transcribeMoonshine(mulaw, { encoding: 'mulaw', sampleRate: 8000 });
    expect(typeof text).toBe('string');
  });

  it('synthesizes µ-law audio from a local Kokoro server', async (ctx) => {
    if (!RUN_LOCAL_STACK_TESTS || !(await kokoroAvailable())) {
      ctx.skip();
      return;
    }
    const tts = new KokoroTtsProvider();
    const mulaw = await tts.synthesize('Hello from Eunlor.');
    expect(mulaw.length).toBeGreaterThan(800); // >100ms at 8kHz
  });

  it('completes a prompt with a locally tagged Ollama model', async (ctx) => {
    if (!RUN_LOCAL_STACK_TESTS || !(await ollamaAvailable())) {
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
