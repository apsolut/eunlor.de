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
  /**
   * Spoken language passed to whisper.cpp `-l` (ISO 639-1, or `auto` to detect).
   * Non-English values prefer a multilingual model over `*.en.bin`.
   */
  language?: string;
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

const WHISPER_LANGUAGE_ALIASES: Record<string, string> = {
  auto: 'auto',
  detect: 'auto',
  'auto-detect': 'auto',
  autodetect: 'auto',
  german: 'de',
  deutsch: 'de',
  deu: 'de',
  ger: 'de',
  english: 'en',
  eng: 'en',
  french: 'fr',
  francais: 'fr',
  français: 'fr',
  spanish: 'es',
  espanol: 'es',
  español: 'es',
  italian: 'it',
  dutch: 'nl',
  portuguese: 'pt',
};

/** Normalize a scenario / env language to a whisper.cpp `-l` code. */
export function resolveWhisperLanguage(input?: string | null): string | undefined {
  if (!input) return undefined;
  const raw = input.trim().toLowerCase();
  if (!raw) return undefined;
  if (WHISPER_LANGUAGE_ALIASES[raw]) return WHISPER_LANGUAGE_ALIASES[raw];
  const primary = raw.replace(/_/g, '-').split('-')[0] ?? raw;
  if (WHISPER_LANGUAGE_ALIASES[primary]) return WHISPER_LANGUAGE_ALIASES[primary];
  if (/^[a-z]{2}$/.test(primary)) return primary;
  return raw;
}

export function isEnglishOnlyWhisperModel(modelPath: string): boolean {
  return /(?:^|[._-])en\.bin$/i.test(modelPath.replace(/\\/g, '/').split('/').pop() ?? modelPath);
}

export function whisperNeedsMultilingualModel(language?: string | null): boolean {
  const lang = resolveWhisperLanguage(language);
  return Boolean(lang && lang !== 'en');
}

/**
 * Pick a ggml model path. English-only `*.en.bin` weights cannot transcribe
 * other languages; when the scenario asks for one, prefer a multilingual file.
 */
export function selectWhisperModel(opts: {
  language?: string | null;
  explicitModel?: string;
  multilingualModels: string[];
  englishModels: string[];
}): string | undefined {
  const needsMulti = whisperNeedsMultilingualModel(opts.language);
  const explicit = opts.explicitModel;
  if (explicit) {
    if (needsMulti && isEnglishOnlyWhisperModel(explicit) && opts.multilingualModels[0]) {
      return opts.multilingualModels[0];
    }
    return explicit;
  }
  if (needsMulti) return opts.multilingualModels[0] ?? opts.englishModels[0];
  return opts.englishModels[0] ?? opts.multilingualModels[0];
}

export function whisperCppTranscribeArgs(opts: {
  model: string;
  wavPath: string;
  outPrefix: string;
  prompt?: string;
  language?: string;
}): string[] {
  const lang = resolveWhisperLanguage(opts.language);
  const englishOnly = isEnglishOnlyWhisperModel(opts.model);
  const effectiveLang = lang ?? (englishOnly ? undefined : 'auto');
  const args = ['-m', opts.model, '-f', opts.wavPath, '-nt', '-oj', '-of', opts.outPrefix, '--no-prints'];
  if (effectiveLang) args.push('-l', effectiveLang);
  if (opts.prompt) args.push('--prompt', opts.prompt);
  return args;
}

function existingModel(...parts: string[]): string | undefined {
  const p = existingRepoPath('models', ...parts);
  return p && existsSync(p) ? p : undefined;
}

export function resolveWhisperCpp(opts: WhisperCppOptions = {}): {
  bin?: string;
  model?: string;
  language?: string;
} {
  // An explicit bin/model that is missing must not fall back to repo defaults.
  // Otherwise availability checks pass on any machine that happens to have models/.
  const bin = findExecutable(
    opts.bin !== undefined
      ? [opts.bin]
      : [
          process.env.EUNLOR_WHISPER_BIN,
          process.env.WHISPER_CPP_BIN,
          existingRepoPath('tools', 'bin', 'whisper-cli'),
          existingRepoPath('tools', 'whisper.cpp', 'whisper-cli'),
          'whisper-cli',
          'whisper-cpp',
          'whisper.cpp',
        ],
  );
  const language = resolveWhisperLanguage(
    opts.language ?? process.env.EUNLOR_WHISPER_LANGUAGE ?? process.env.WHISPER_CPP_LANGUAGE,
  );
  const explicit =
    opts.model ?? process.env.EUNLOR_WHISPER_MODEL ?? process.env.WHISPER_CPP_MODEL;
  const explicitExists = Boolean(explicit && existsSync(explicit));
  const allowFallback = explicit === undefined;
  const model = selectWhisperModel({
    language,
    explicitModel: explicitExists ? explicit : undefined,
    multilingualModels:
      allowFallback || (explicitExists && whisperNeedsMultilingualModel(language))
        ? [
            existingModel('ggml-base.bin'),
            existingModel('ggml-small.bin'),
            existingModel('ggml-tiny.bin'),
          ].filter((p): p is string => Boolean(p))
        : [],
    englishModels: allowFallback
      ? [existingModel('ggml-base.en.bin'), existingModel('ggml-tiny.en.bin')].filter(
          (p): p is string => Boolean(p),
        )
      : [],
  });
  return { bin, model, language };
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
    const language = resolved.language ?? resolveWhisperLanguage(opts.language);
    const prompt =
      opts.prompt ??
      process.env.EUNLOR_WHISPER_PROMPT ??
      (!language || language === 'en' ? 'Eunlor.' : undefined);
    await runCommand(
      resolved.bin,
      whisperCppTranscribeArgs({
        model: resolved.model,
        wavPath,
        outPrefix,
        prompt,
        language,
      }),
    );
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
