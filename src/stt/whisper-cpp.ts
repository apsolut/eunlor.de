import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import { decodeMulaw, pcm16ToWav } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { findExecutable } from '../local/detect.js';
import { existingRepoPath } from '../local/paths.js';
import { mulawHasSpeech, pcmHasSpeech } from '../run/drop-detector.js';
import type { SttProvider, SttStream, SttStreamOptions, TranscriptEvent } from './types.js';

export interface WhisperCppOptions {
  bin?: string;
  model?: string;
  /** Initial prompt / hotwords (helps proper nouns like Eunlor). */
  prompt?: string;
  /**
   * Silence (ms) that closes an utterance mid-call so the live transcript
   * and inbound bot can turn-take. 0 (default) transcribes only on close.
   */
  endpointMs?: number;
  /** Minimum voiced audio (ms) before an endpointed utterance is sent. Default 400. */
  minUtteranceMs?: number;
}

/** Pure helper for mid-call utterance endpointing (unit-tested). */
export function shouldCloseUtterance(opts: {
  endpointMs: number;
  minUtteranceMs: number;
  speechMs: number;
  silenceMs: number;
}): boolean {
  if (opts.endpointMs <= 0) return false;
  return opts.speechMs >= opts.minUtteranceMs && opts.silenceMs >= opts.endpointMs;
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
  /** Byte offset already transcribed (for mid-call endpointing). */
  private cursor = 0;
  private voicedMs = 0;
  private silenceMs = 0;
  private pending: Promise<void> = Promise.resolve();
  private readonly endpointMs: number;
  private readonly minUtteranceMs: number;
  private readonly bytesPerSample: number;
  private readonly sampleRate: number;

  constructor(
    private readonly streamOpts: SttStreamOptions,
    private readonly opts: WhisperCppOptions,
  ) {
    super();
    this.endpointMs = opts.endpointMs ?? 0;
    this.minUtteranceMs = opts.minUtteranceMs ?? 400;
    this.bytesPerSample = streamOpts.encoding === 'linear16' ? 2 : 1;
    this.sampleRate = streamOpts.sampleRate ?? 8000;
  }

  sendAudio(chunk: Buffer): void {
    if (this.closed) return;
    this.chunks.push(Buffer.from(chunk));
    if (this.endpointMs <= 0) return;
    const speech =
      this.streamOpts.encoding === 'linear16'
        ? pcmHasSpeech(new Int16Array(chunk.buffer, chunk.byteOffset, Math.floor(chunk.byteLength / 2)))
        : mulawHasSpeech(chunk);
    const chunkMs = (chunk.byteLength / this.bytesPerSample / this.sampleRate) * 1000;
    if (speech) {
      this.voicedMs += chunkMs;
      this.silenceMs = 0;
    } else if (this.voicedMs > 0) {
      this.silenceMs += chunkMs;
    }
    if (
      shouldCloseUtterance({
        endpointMs: this.endpointMs,
        minUtteranceMs: this.minUtteranceMs,
        speechMs: this.voicedMs,
        silenceMs: this.silenceMs,
      })
    ) {
      this.queueTranscribe(this.totalBytes() - this.trailingSilenceBytes());
    }
  }

  async close(): Promise<void> {
    if (this.closed) return;
    this.closed = true;
    await this.pending;
    const end = this.endpointMs > 0 ? this.totalBytes() - this.trailingSilenceBytes() : this.totalBytes();
    await this.transcribeRange(this.cursor, end);
    this.emit('close');
  }

  private totalBytes(): number {
    return this.chunks.reduce((n, b) => n + b.byteLength, 0);
  }

  private trailingSilenceBytes(): number {
    const bytes = Math.round((this.silenceMs / 1000) * this.sampleRate * this.bytesPerSample);
    return Math.max(0, Math.min(bytes, this.totalBytes() - this.cursor));
  }

  private queueTranscribe(endExclusive: number): void {
    this.pending = this.pending.then(() => this.transcribeRange(this.cursor, endExclusive));
  }

  private async transcribeRange(start: number, end: number): Promise<void> {
    if (end <= start) return;
    const audio = sliceConcat(this.chunks, start, end);
    const samples = Math.floor(audio.byteLength / this.bytesPerSample);
    if (samples <= 0) return;
    const audioDurationMs = Math.round((samples / this.sampleRate) * 1000);
    const tMs = Math.round((end / this.bytesPerSample / this.sampleRate) * 1000);
    this.cursor = end;
    this.voicedMs = 0;
    this.silenceMs = 0;
    try {
      const started = Date.now();
      const text = await transcribeWhisperCpp(audio, this.streamOpts, this.opts);
      const sttProcessingMs = Date.now() - started;
      if (text) {
        const ev: TranscriptEvent = {
          callId: this.streamOpts.callId,
          speaker: this.streamOpts.speaker ?? 'bot',
          text,
          isFinal: true,
          t_ms: tMs,
          ts: new Date().toISOString(),
          sttProcessingMs,
          audioDurationMs,
        };
        this.emit('transcript', ev);
        this.emit('utterance_end', { t_ms: tMs });
      }
    } catch (err) {
      this.emit('error', err instanceof Error ? err : new Error(String(err)));
    }
  }
}

/** Concatenate a byte range across chunk buffers without copying unused tails. */
export function sliceConcat(chunks: Buffer[], start: number, end: number): Buffer {
  if (end <= start) return Buffer.alloc(0);
  const out = Buffer.alloc(end - start);
  let offset = 0;
  let written = 0;
  for (const chunk of chunks) {
    const chunkEnd = offset + chunk.byteLength;
    if (chunkEnd <= start) {
      offset = chunkEnd;
      continue;
    }
    if (offset >= end) break;
    const from = Math.max(0, start - offset);
    const to = Math.min(chunk.byteLength, end - offset);
    chunk.copy(out, written, from, to);
    written += to - from;
    offset = chunkEnd;
  }
  return out.subarray(0, written);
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
