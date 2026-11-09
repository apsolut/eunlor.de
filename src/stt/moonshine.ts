import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { decodeMulaw, pcm16ToWav } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { findExecutable } from '../local/detect.js';
import type { SttProvider, SttStream, SttStreamOptions, TranscriptEvent } from './types.js';

export interface MoonshineOptions {
  bin?: string;
  model?: string;
}

export function resolveMoonshine(opts: MoonshineOptions = {}): { bin?: string; model?: string } {
  const bin = findExecutable([opts.bin, process.env.EUNLOR_MOONSHINE_BIN, 'moonshine']);
  const model = opts.model ?? process.env.EUNLOR_MOONSHINE_MODEL;
  return { bin, model: model && existsSync(model) ? model : undefined };
}

export function moonshineAvailable(opts: MoonshineOptions = {}): boolean {
  const r = resolveMoonshine(opts);
  // A model path is required so we never trigger a download.
  return Boolean(r.bin && r.model);
}

export class MoonshineSttProvider implements SttProvider {
  readonly name = 'moonshine';

  constructor(private readonly opts: MoonshineOptions = {}) {}

  createStream(streamOpts: SttStreamOptions): SttStream {
    return new MoonshineSttStream(streamOpts, this.opts);
  }
}

class MoonshineSttStream extends EventEmitter implements SttStream {
  private chunks: Buffer[] = [];
  private closed = false;

  constructor(
    private readonly streamOpts: SttStreamOptions,
    private readonly opts: MoonshineOptions,
  ) {
    super();
  }

  sendAudio(chunk: Buffer): void {
    if (!this.closed) this.chunks.push(Buffer.from(chunk));
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    try {
      const text = await transcribeMoonshine(Buffer.concat(this.chunks), this.streamOpts, this.opts);
      if (text) {
        const ev: TranscriptEvent = {
          callId: this.streamOpts.callId,
          speaker: this.streamOpts.speaker ?? 'bot',
          text,
          isFinal: true,
          t_ms: Date.now() - this.streamOpts.callStartMs,
          ts: new Date().toISOString(),
        };
        this.emit('transcript', ev);
      }
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    }
    this.emit('close');
  }
}

export async function transcribeMoonshine(
  audio: Buffer,
  streamOpts: Pick<SttStreamOptions, 'encoding' | 'sampleRate'>,
  opts: MoonshineOptions = {},
): Promise<string> {
  const resolved = resolveMoonshine(opts);
  if (!resolved.bin || !resolved.model) {
    throw new Error('Moonshine binary or model is not available (no download attempted)');
  }
  const inRate = streamOpts.sampleRate ?? 8000;
  const pcm =
    streamOpts.encoding === 'linear16'
      ? new Int16Array(audio.buffer, audio.byteOffset, Math.floor(audio.byteLength / 2))
      : decodeMulaw(audio);
  const pcm16k = resamplePcm16(pcm, inRate, 16_000);
  const dir = mkdtempSync(join(tmpdir(), 'eunlor-moonshine-'));
  const wavPath = join(dir, 'audio.wav');
  const outPath = join(dir, 'out.txt');
  writeFileSync(wavPath, pcm16ToWav(pcm16k, 16_000));
  try {
    const stdout = await runCommand(resolved.bin, ['--model', resolved.model, '--audio', wavPath, '--output', outPath]);
    if (existsSync(outPath)) return readFileSync(outPath, 'utf8').trim();
    return stdout.trim();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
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
