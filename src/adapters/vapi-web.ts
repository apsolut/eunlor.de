/**
 * VAPI web-call adapter: starts a real web call (Daily WebRTC) through the
 * official SDK in headless Chrome, publishes persona PCM as the caller, and
 * exposes the same timing probes as the LiveKit adapter (TTFW, barge-in).
 * Not to be confused with `VapiAdapter` (src/adapters/vapi.ts), the mock
 * WebSocket dialect used in unit tests.
 */
import { AgentFrameBuffer, type AgentAudioCapture } from './agent-frames.js';
import { PlaywrightVapiDriver, type VapiDriver, type VapiPageEvent } from './vapi-web-driver.js';
import { finalTranscripts, redactVapiSecrets, type VapiWebConfig, type VendorTranscriptLine } from './vapi-web-config.js';
import { timeToFirstWordMs, bargeInYieldMs } from './livekit-config.js';

export const VAPI_SAMPLE_RATE = 16_000;

export interface VapiWebAdapterOptions {
  config: VapiWebConfig;
  driver?: VapiDriver;
}

export class VapiWebAdapter {
  readonly name = 'vapi-web';
  private readonly driver: VapiDriver;
  private readonly frames = new AgentFrameBuffer(VAPI_SAMPLE_RATE);
  private readonly events: VapiPageEvent[] = [];
  private closed = false;
  private startedAtMs?: number;
  private hardStop?: NodeJS.Timeout;
  callId?: string;
  private pageError?: string;
  private callEnded = false;

  constructor(private readonly opts: VapiWebAdapterOptions) {
    this.driver = opts.driver ?? new PlaywrightVapiDriver();
  }

  /** Launch the browser, start the call, and wait for `call-start`. */
  async connect(timeoutMs = 25_000): Promise<void> {
    this.closed = false;
    this.frames.reset();
    await this.driver.launch({
      onFrame: (pcm, sampleRate, atMs) => this.frames.push({ pcm, sampleRate, atMs }),
      onEvent: (e) => this.onEvent(e),
    });
    const { config } = this.opts;
    try {
      const started = await this.driver.start({
        publicKey: config.publicKey,
        assistantId: config.assistantId,
        maxSeconds: config.maxCallSeconds,
      });
      this.callId = started.callId;
    } catch (err) {
      throw new Error(`vapi: could not start the web call: ${this.redact(err instanceof Error ? err.message : String(err))}`);
    }
    // Billing starts about here: a hard stop keeps every call under the cap.
    this.startedAtMs = Date.now();
    this.hardStop = setTimeout(() => void this.driver.stop(), config.maxCallSeconds * 1000);
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      if (this.events.some((e) => e.type === 'call-start')) return;
      if (this.pageError) throw new Error(`vapi: ${this.pageError}`);
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('vapi: timed out waiting for call-start');
  }

  get connectedAtMs(): number | undefined {
    return this.startedAtMs;
  }

  get ended(): boolean {
    return this.callEnded;
  }

  async publishPcm16(pcm: Int16Array, sampleRate = VAPI_SAMPLE_RATE): Promise<{ endedAtMs: number; durationMs: number; sampleRate: number }> {
    const durationMs = Math.round((pcm.length / sampleRate) * 1000);
    const endedAtMs = await this.driver.play(pcm, sampleRate);
    return { endedAtMs, durationMs, sampleRate };
  }

  waitForAgentSpeech(opts: { afterMs: number; timeoutMs?: number }): Promise<number | undefined> {
    return this.frames.waitForSpeech(opts);
  }

  collectAgentAudio(opts: { afterMs: number; timeoutMs?: number; silenceMs?: number }): Promise<AgentAudioCapture> {
    return this.frames.collect(opts);
  }

  latencyFrom(pub: { endedAtMs: number }, capture: AgentAudioCapture): { ttfwMs?: number; bargeInMs?: number } {
    return {
      ttfwMs: timeToFirstWordMs(pub.endedAtMs, capture.firstAudioAtMs),
      bargeInMs: bargeInYieldMs(pub.endedAtMs, capture.stoppedAtMs),
    };
  }

  /** Final transcript lines VAPI itself produced (both sides), for cross-checking whisper. */
  vendorTranscript(): VendorTranscriptLine[] {
    return finalTranscripts(this.events);
  }

  /** Every audio frame heard from the agent, for saving a recording. */
  allAgentFrames(): AgentAudioCapture {
    const frames = this.frames.all();
    const total = frames.reduce((n, f) => n + f.pcm.length, 0);
    const pcm = new Int16Array(total);
    let o = 0;
    for (const f of frames) {
      pcm.set(f.pcm, o);
      o += f.pcm.length;
    }
    return { pcm, sampleRate: VAPI_SAMPLE_RATE };
  }

  /** Whole-call duration so far in ms (0 before connect). */
  elapsedMs(): number {
    return this.startedAtMs === undefined ? 0 : Date.now() - this.startedAtMs;
  }

  async close(): Promise<void> {
    if (this.hardStop) clearTimeout(this.hardStop);
    this.hardStop = undefined;
    this.closed = true;
    this.frames.wake();
    await this.driver.close().catch(() => undefined);
  }

  private onEvent(e: VapiPageEvent): void {
    if (this.closed) return;
    if (e.type === 'error') {
      const msg = (e.data as { message?: string } | undefined)?.message ?? 'unknown error';
      this.pageError = this.redact(msg);
    }
    if (e.type === 'call-end') this.callEnded = true;
    this.events.push(e);
  }

  private redact(text: string): string {
    return redactVapiSecrets(text, [this.opts.config.publicKey]);
  }
}
