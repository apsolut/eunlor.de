import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encodeMulaw, wavToPcm16 } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { findExecutable, httpOk } from '../local/detect.js';
import { existingRepoPath } from '../local/paths.js';
import type { TtsProvider } from '../providers/types.js';

export interface KokoroOptions {
  /** OpenAI-compatible Kokoro HTTP root, e.g. http://127.0.0.1:8880 */
  baseUrl?: string;
  voice?: string;
  python?: string;
  model?: string;
  voices?: string;
  script?: string;
}

export interface KokoroOnnxPaths {
  python?: string;
  model?: string;
  voices?: string;
  script?: string;
}

export function kokoroBaseUrl(opts: KokoroOptions = {}): string {
  return (opts.baseUrl ?? process.env.EUNLOR_KOKORO_URL ?? 'http://127.0.0.1:8880').replace(/\/$/, '');
}

export function resolveKokoroOnnx(opts: KokoroOptions = {}): KokoroOnnxPaths {
  const python = findExecutable([
    opts.python,
    process.env.EUNLOR_KOKORO_PYTHON,
    existingRepoPath('tools', 'ttsvenv', 'bin', 'python'),
    existingRepoPath('tools', 'ttsvenv', 'bin', 'python3'),
  ]);
  const model =
    firstExisting(opts.model, process.env.EUNLOR_KOKORO_ONNX) ??
    existingRepoPath('models', 'kokoro', 'kokoro-v1.0.int8.onnx');
  const voices =
    firstExisting(opts.voices, process.env.EUNLOR_KOKORO_VOICES) ??
    existingRepoPath('models', 'kokoro', 'voices-v1.0.bin');
  const script =
    firstExisting(opts.script, process.env.EUNLOR_KOKORO_SCRIPT) ??
    existingRepoPath('scripts', 'kokoro_tts.py');
  return { python, model, voices, script };
}

export function kokoroOnnxAvailable(opts: KokoroOptions = {}): boolean {
  const r = resolveKokoroOnnx(opts);
  return Boolean(r.python && r.model && r.voices && r.script);
}

export async function kokoroAvailable(opts: KokoroOptions = {}): Promise<boolean> {
  if (kokoroOnnxAvailable(opts)) return true;
  const base = kokoroBaseUrl(opts);
  return (await httpOk(`${base}/health`)) || (await httpOk(`${base}/v1/models`));
}

/**
 * Kokoro TTS: prefers a local ONNX one-shot (no server), then a local HTTP server.
 * Never downloads a voice or model.
 */
export class KokoroTtsProvider implements TtsProvider {
  readonly name = 'kokoro';

  constructor(private readonly opts: KokoroOptions = {}) {}

  async synthesize(text: string, synthOpts?: { voice?: string; speed?: number }): Promise<Buffer> {
    const wav = await this.synthesizeWav(text, synthOpts);
    const { pcm, sampleRate } = wavToPcm16(wav);
    return encodeMulaw(resamplePcm16(pcm, sampleRate, 8000));
  }

  async synthesizeWav(text: string, synthOpts?: { voice?: string; speed?: number }): Promise<Buffer> {
    if (kokoroOnnxAvailable(this.opts)) {
      return synthesizeKokoroOnnx(text, { ...this.opts, voice: synthOpts?.voice ?? this.opts.voice }, synthOpts?.speed);
    }
    return synthesizeKokoroHttp(text, this.opts, synthOpts);
  }
}

export async function synthesizeKokoroOnnx(
  text: string,
  opts: KokoroOptions = {},
  speed = 1,
): Promise<Buffer> {
  const r = resolveKokoroOnnx(opts);
  if (!r.python || !r.model || !r.voices || !r.script) {
    throw new Error('Kokoro ONNX is not available (no download attempted)');
  }
  const dir = mkdtempSync(join(tmpdir(), 'eunlor-kokoro-'));
  const out = join(dir, 'out.wav');
  const voice = opts.voice ?? process.env.EUNLOR_KOKORO_VOICE ?? 'af_heart';
  try {
    await runCommand(r.python, [
      r.script,
      '--model',
      r.model,
      '--voices',
      r.voices,
      '--text',
      text,
      '--voice',
      voice,
      '--speed',
      String(speed),
      '--out',
      out,
    ]);
    return readFileSync(out);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function synthesizeKokoroHttp(
  text: string,
  opts: KokoroOptions,
  synthOpts?: { voice?: string; speed?: number },
): Promise<Buffer> {
  const base = kokoroBaseUrl(opts);
  const voice = synthOpts?.voice ?? opts.voice ?? process.env.EUNLOR_KOKORO_VOICE ?? 'af_heart';
  const res = await fetch(`${base}/v1/audio/speech`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'kokoro',
      input: text,
      voice,
      speed: synthOpts?.speed ?? 1,
      response_format: 'wav',
    }),
  });
  if (!res.ok) {
    throw new Error(`Kokoro HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

function firstExisting(...candidates: Array<string | undefined>): string | undefined {
  for (const c of candidates) {
    if (c && existsSync(c)) return c;
  }
  return undefined;
}

function runCommand(bin: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (c: Buffer) => out.push(c));
    child.stderr.on('data', (c: Buffer) => err.push(c));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(Buffer.concat(out).toString('utf8'));
      else reject(new Error(`${bin} exited ${code}: ${Buffer.concat(err).toString('utf8').slice(0, 400)}`));
    });
  });
}
