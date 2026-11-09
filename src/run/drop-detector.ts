import { decodeMulawSample } from '../audio/mulaw.js';

/** Default mid-call silence / dead-stream window, in milliseconds. */
export const DEFAULT_SILENCE_MS = 8_000;

/** Peak PCM amplitude below this is treated as silence. */
export const DEFAULT_SILENCE_AMPLITUDE = 400;

export type DropReason = 'silence' | 'dead_stream' | 'hangup';

export interface DropDetection {
  /** Why the stream is considered dropped. */
  reason: DropReason;
  /** Milliseconds from call start when the drop began. */
  dropAtMs: number;
}

export interface StreamDropDetectorOptions {
  silenceMs?: number;
  amplitude?: number;
  sampleRate?: number;
}

/**
 * Watches a live µ-law (or PCM16) audio stream for mid-call silence or a dead socket.
 */
export class StreamDropDetector {
  private readonly silenceMs: number;
  private readonly amplitude: number;
  private lastAudioOrOpenMs = 0;
  private lastAudibleMs: number | undefined;
  private silentSinceMs: number | undefined;
  private started = false;
  private detected: DropDetection | undefined;

  constructor(opts: StreamDropDetectorOptions = {}) {
    this.silenceMs = opts.silenceMs ?? DEFAULT_SILENCE_MS;
    this.amplitude = opts.amplitude ?? DEFAULT_SILENCE_AMPLITUDE;
  }

  start(_callStartMs = Date.now()): void {
    this.lastAudioOrOpenMs = 0;
    this.lastAudibleMs = undefined;
    this.silentSinceMs = undefined;
    this.started = true;
    this.detected = undefined;
  }

  /** Call when any frame arrives, including silence. `tMs` is ms from call start. */
  pushMulaw(chunk: Buffer | Uint8Array, tMs: number): DropDetection | undefined {
    if (this.detected) return this.detected;
    this.lastAudioOrOpenMs = tMs;
    const audible = mulawHasSpeech(chunk, this.amplitude);
    return this.observeEnergy(audible, tMs);
  }

  pushPcm16(pcm: Int16Array, tMs: number): DropDetection | undefined {
    if (this.detected) return this.detected;
    this.lastAudioOrOpenMs = tMs;
    const audible = pcmHasSpeech(pcm, this.amplitude);
    return this.observeEnergy(audible, tMs);
  }

  /**
   * Call on a timer with the current offset from call start.
   * A gap of `silenceMs` with no frames is a dead stream.
   */
  poll(nowMs: number): DropDetection | undefined {
    if (!this.started || this.detected) return this.detected;
    if (nowMs - this.lastAudioOrOpenMs >= this.silenceMs) {
      this.detected = {
        reason: 'dead_stream',
        dropAtMs: this.lastAudioOrOpenMs,
      };
    }
    return this.detected;
  }

  result(): DropDetection | undefined {
    return this.detected;
  }

  private observeEnergy(audible: boolean, tMs: number): DropDetection | undefined {
    if (audible) {
      this.lastAudibleMs = tMs;
      this.silentSinceMs = undefined;
      return undefined;
    }
    if (this.lastAudibleMs === undefined) {
      // Leading silence before any speech is not a mid-call drop.
      this.silentSinceMs = undefined;
      return undefined;
    }
    if (this.silentSinceMs === undefined) this.silentSinceMs = tMs;
    if (tMs - this.silentSinceMs >= this.silenceMs) {
      this.detected = { reason: 'silence', dropAtMs: this.silentSinceMs };
    }
    return this.detected;
  }
}

export function mulawHasSpeech(chunk: Buffer | Uint8Array, amplitude = DEFAULT_SILENCE_AMPLITUDE): boolean {
  for (let i = 0; i < chunk.length; i++) {
    const pcm = decodeMulawSample(chunk[i]!);
    if (Math.abs(pcm) >= amplitude) return true;
  }
  return false;
}

export function pcmHasSpeech(pcm: Int16Array, amplitude = DEFAULT_SILENCE_AMPLITUDE): boolean {
  for (let i = 0; i < pcm.length; i++) {
    if (Math.abs(pcm[i]!) >= amplitude) return true;
  }
  return false;
}

/**
 * Scan a complete µ-law recording and return the first mid-call silence longer than `silenceMs`.
 * Leading silence is ignored.
 */
export function findSilenceDrop(
  mulaw: Buffer | Uint8Array,
  opts: { silenceMs?: number; amplitude?: number; sampleRate?: number } = {},
): DropDetection | undefined {
  const silenceMs = opts.silenceMs ?? DEFAULT_SILENCE_MS;
  const amplitude = opts.amplitude ?? DEFAULT_SILENCE_AMPLITUDE;
  const sampleRate = opts.sampleRate ?? 8000;
  const detector = new StreamDropDetector({ silenceMs, amplitude, sampleRate });
  detector.start(0);
  const hop = Math.max(1, Math.floor(sampleRate / 50)); // 20 ms
  for (let i = 0; i < mulaw.length; i += hop) {
    const slice = mulaw.subarray(i, i + hop);
    const tMs = Math.round((i / sampleRate) * 1000);
    const hit = detector.pushMulaw(slice, tMs);
    if (hit) return hit;
  }
  return detector.result();
}
