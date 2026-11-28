/**
 * Buffer of agent audio frames with the timing probes shared by the WebRTC
 * targets (LiveKit, VAPI web call): first-speech detection and "agent went
 * quiet" detection for TTFW and barge-in.
 */
import { concatPcm16, rmsInt16 } from './livekit-config.js';

export const SPEECH_RMS = 600;

export interface AgentAudioFrame {
  pcm: Int16Array;
  sampleRate: number;
  /** Wall-clock ms (Date.now) when the frame started. */
  atMs: number;
}

export interface AgentAudioCapture {
  pcm: Int16Array;
  sampleRate: number;
  firstAudioAtMs?: number;
  lastAudioAtMs?: number;
  /** When agent speech ended after `afterMs` (for barge-in). */
  stoppedAtMs?: number;
}

export class AgentFrameBuffer {
  private frames: AgentAudioFrame[] = [];
  private waiters: Array<() => void> = [];

  constructor(private readonly defaultSampleRate: number) {}

  reset(): void {
    this.frames = [];
    this.wake();
  }

  push(frame: AgentAudioFrame): void {
    this.frames.push(frame);
    this.wake();
  }

  wake(): void {
    const waiters = this.waiters;
    this.waiters = [];
    for (const w of waiters) w();
  }

  all(): AgentAudioFrame[] {
    return this.frames;
  }

  framesAfter(afterMs: number): AgentAudioFrame[] {
    return this.frames.filter((f) => f.atMs + 5 >= afterMs);
  }

  latestFrameTime(): number | undefined {
    return this.frames.at(-1)?.atMs;
  }

  waitForFrame(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== wake);
        resolve();
      }, ms);
      const wake = () => {
        clearTimeout(timer);
        resolve();
      };
      this.waiters.push(wake);
    });
  }

  /** Resolve when agent audio energy is first heard after `afterMs`. */
  async waitForSpeech(opts: { afterMs: number; timeoutMs?: number }): Promise<number | undefined> {
    const deadline = Date.now() + (opts.timeoutMs ?? 15_000);
    while (Date.now() < deadline) {
      for (const f of this.framesAfter(opts.afterMs)) {
        if (rmsInt16(f.pcm) >= SPEECH_RMS) return f.atMs;
      }
      await this.waitForFrame(Math.min(50, deadline - Date.now()));
    }
    return undefined;
  }

  /**
   * Collect agent audio after `afterMs` until a trailing silence or timeout.
   * `stoppedAtMs` is when speech first went silent after `afterMs` (barge-in yield).
   */
  async collect(opts: { afterMs: number; timeoutMs?: number; silenceMs?: number }): Promise<AgentAudioCapture> {
    const timeoutMs = opts.timeoutMs ?? 15_000;
    const silenceMs = opts.silenceMs ?? 800;
    const deadline = Date.now() + timeoutMs;
    let firstAudioAtMs: number | undefined;
    let lastAudioAtMs: number | undefined;
    let stoppedAtMs: number | undefined;
    let sawSpeech = false;

    while (Date.now() < deadline) {
      const latest = this.latestFrameTime();
      if (latest === undefined || latest < opts.afterMs) {
        await this.waitForFrame(Math.min(50, deadline - Date.now()));
        continue;
      }
      for (const f of this.framesAfter(opts.afterMs)) {
        if (rmsInt16(f.pcm) >= SPEECH_RMS) {
          firstAudioAtMs ??= f.atMs;
          lastAudioAtMs = f.atMs + Math.round((f.pcm.length / f.sampleRate) * 1000);
          sawSpeech = true;
        }
      }
      if (sawSpeech && lastAudioAtMs !== undefined && Date.now() - lastAudioAtMs >= silenceMs) {
        stoppedAtMs = lastAudioAtMs;
        break;
      }
      await this.waitForFrame(Math.min(50, deadline - Date.now()));
    }
    if (sawSpeech && stoppedAtMs === undefined && lastAudioAtMs !== undefined) {
      stoppedAtMs = lastAudioAtMs;
    }
    const frames = this.framesAfter(opts.afterMs);
    const pcm = concatPcm16(frames.map((f) => f.pcm));
    return {
      pcm,
      sampleRate: frames[0]?.sampleRate ?? this.defaultSampleRate,
      firstAudioAtMs,
      lastAudioAtMs,
      stoppedAtMs,
    };
  }
}
