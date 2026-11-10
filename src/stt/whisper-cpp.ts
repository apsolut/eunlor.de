import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { decodeMulaw, pcm16ToWav } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { findExecutable } from '../local/detect.js';
import { existingRepoPath } from '../local/paths.js';
import type { SttProvider, SttStream, SttStreamOptions, TranscriptEvent } from './types.js';

export interface WhisperCppOptions {
  bin?: string;
  model?: string;
  /** Initial prompt / hotwords (helps proper nouns like Eunlor). */
  prompt?: string;
}

export function resolveWhisperCpp(opts: WhisperCppOptions = {}): { bin?: string; model?: string } {
  const bin = findExecutable([
    opts.bin,
    process.env.EUNLOR_WHISPER_BIN,
    process.env.WHISPER_CPP_BIN,
    existingRepoPath('tools', 'bin', 'whisper-cli'),
    existingRepoPath('tools', 'whisper.cpp', 'whisper-cli'),
    'whisper-cli',
    'whisper-cpp',
    'whisper.cpp',
  ]);
  const modelCandidate =
    opts.model ??
    process.env.EUNLOR_WHISPER_MODEL ??
    process.env.WHISPER_CPP_MODEL ??
    existingRepoPath('models', 'ggml-base.en.bin') ??
    existingRepoPath('models', 'ggml-tiny.en.bin');
  return { bin, model: modelCandidate && existsSync(modelCandidate) ? modelCandidate : undefined };
}

export function whisperCppAvailable(opts: WhisperCppOptions = {}): boolean {
  const r = resolveWhisperCpp(opts);
  return Boolean(r.bin && r.model);
}

/** Parse whisper.cpp `-oj` JSON or a plain text transcript. */
export function parseWhisperOutput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('{')) {
    try {
      const json = JSON.parse(trimmed) as {
        transcription?: Array<{ text?: string }>;
        text?: string;
      };
      if (typeof json.text === 'string' && json.text.trim()) return json.text.trim();
      if (Array.isArray(json.transcription)) {
        return json.transcription
          .map((s) => (s.text ?? '').trim())
          .filter(Boolean)
          .join(' ')
          .trim();
      }
    } catch {
      // fall through to plain text
    }
  }
  return trimmed
    .split('\n')
    .map((line) => line.replace(/^\s*\[[^\]]+\]\s*/, '').trim())
    .filter(Boolean)
    .join(' ')
    .trim();
}

export class WhisperCppSttProvider implements SttProvider {
  readonly name = 'whisper.cpp';

  constructor(private readonly opts: WhisperCppOptions = {}) {}

  createStream(streamOpts: SttStreamOptions): SttStream {
    return new WhisperCppSttStream(streamOpts, this.opts);
  }
}

class WhisperCppSttStream extends EventEmitter implements SttStream {
  private chunks: Buffer[] = [];
  private closed = false;

  constructor(
    private readonly streamOpts: SttStreamOptions,
    private readonly opts: WhisperCppOptions,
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
      const audio = Buffer.concat(this.chunks);
      const inRate = this.streamOpts.sampleRate ?? 8000;
      const samples =
        this.streamOpts.encoding === 'linear16' ? Math.floor(audio.byteLength / 2) : audio.byteLength;
      const audioDurationMs = Math.round((samples / inRate) * 1000);
      const started = Date.now();
      const text = await transcribeWhisperCpp(audio, this.streamOpts, this.opts);
      const sttProcessingMs = Date.now() - started;
      if (text) {
        const ev: TranscriptEvent = {
          callId: this.streamOpts.callId,
          speaker: this.streamOpts.speaker ?? 'bot',
          text,
          isFinal: true,
          // Audio-relative end of the clip, not wall-clock (which included STT).
          t_ms: audioDurationMs,
          ts: new Date().toISOString(),
          sttProcessingMs,
          audioDurationMs,
        };
        this.emit('transcript', ev);
      }
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    }
    this.emit('close');
  }
}

export async function transcribeWhisperCpp(
  audio: Buffer,
  streamOpts: Pick<SttStreamOptions, 'encoding' | 'sampleRate'>,
  opts: WhisperCppOptions = {},
): Promise<string> {
  const resolved = resolveWhisperCpp(opts);
  if (!resolved.bin || !resolved.model) {
    throw new Error('whisper.cpp binary or model is not available (no download attempted)');
  }
  const inRate = streamOpts.sampleRate ?? 8000;
  const pcm =
    streamOpts.encoding === 'linear16'
      ? new Int16Array(audio.buffer, audio.byteOffset, Math.floor(audio.byteLength / 2))
      : decodeMulaw(audio);
  const pcm16k = resamplePcm16(pcm, inRate, 16_000);
  const dir = mkdtempSync(join(tmpdir(), 'eunlor-whisper-'));
  const wavPath = join(dir, 'audio.wav');
  const outPrefix = join(dir, 'out');
  writeFileSync(wavPath, pcm16ToWav(pcm16k, 16_000));
  try {
    const prompt =
      opts.prompt ??
      process.env.EUNLOR_WHISPER_PROMPT ??
      'Eunlor.';
    await runCommand(resolved.bin, [
      '-m',
      resolved.model,
      '-f',
      wavPath,
      '-nt',
      '-oj',
      '-of',
      outPrefix,
      '--no-prints',
      '--prompt',
      prompt,
    ]);
    const jsonPath = `${outPrefix}.json`;
    const txtPath = `${outPrefix}.txt`;
    const raw = existsSync(jsonPath)
      ? readFileSync(jsonPath, 'utf8')
      : existsSync(txtPath)
        ? readFileSync(txtPath, 'utf8')
        : '';
    return parseWhisperOutput(raw);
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
