/**
 * LiveKit WebRTC adapter: join a room as the caller, publish persona PCM,
 * subscribe to the agent, and measure time-to-first-word and barge-in.
 */
import {
  bargeInYieldMs,
  chunkPcm16,
  concatPcm16,
  copyInt16,
  loadLiveKitConfig,
  mintLiveKitToken,
  pcm16FromBuffer,
  rmsInt16,
  timeToFirstWordMs,
  type LiveKitConfig,
} from './livekit-config.js';

export const LIVEKIT_SAMPLE_RATE = 16_000;
export const LIVEKIT_CALLER_IDENTITY = 'eunlor-caller';
const SPEECH_RMS = 600;

export interface AgentAudioCapture {
  pcm: Int16Array;
  sampleRate: number;
  firstAudioAtMs?: number;
  lastAudioAtMs?: number;
  /** When agent speech ended after `afterMs` (for barge-in). */
  stoppedAtMs?: number;
}

export interface PublishedUtterance {
  endedAtMs: number;
  durationMs: number;
  sampleRate: number;
}

export interface AgentAudioFrame {
  pcm: Int16Array;
  sampleRate: number;
  atMs: number;
}

export interface LiveKitTestTransport {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  publish(pcm: Int16Array, sampleRate: number): Promise<void>;
  /** Test double yields frames as they "arrive". */
  pull(): AsyncIterable<AgentAudioFrame>;
  /** Push a frame into the subscriber (tests). */
  pushAgent?(frame: AgentAudioFrame): void;
}

export interface LiveKitConnectOptions {
  url?: string;
  apiKey?: string;
  apiSecret?: string;
  room?: string;
  identity?: string;
  sampleRate?: number;
  /** Injected transport for unit tests (no native RTC). */
  transport?: LiveKitTestTransport;
  env?: NodeJS.ProcessEnv;
}

export class LiveKitAdapter {
  readonly name = 'livekit';
  private readonly opts: LiveKitConnectOptions;
  private config?: LiveKitConfig;
  private roomName?: string;
  private transport?: LiveKitTestTransport;
  private room?: import('@livekit/rtc-node').Room;
  private source?: import('@livekit/rtc-node').AudioSource;
  private localTrack?: import('@livekit/rtc-node').LocalAudioTrack;
  private agentFrames: AgentAudioFrame[] = [];
  private frameWaiters: Array<() => void> = [];
  private closed = false;
  private collectAbort?: AbortController;

  constructor(opts: LiveKitConnectOptions = {}) {
    this.opts = opts;
  }

  get roomId(): string | undefined {
    return this.roomName;
  }

  get url(): string | undefined {
    return this.config?.url;
  }

  async connect(): Promise<void> {
    const config = loadLiveKitConfig(this.opts.env ?? process.env, {
      url: this.opts.url,
      apiKey: this.opts.apiKey,
      apiSecret: this.opts.apiSecret,
      room: this.opts.room,
    });
    this.config = config;
    this.roomName = config.room && config.room.trim() ? config.room : `eunlor-${Date.now().toString(36)}`;
    this.closed = false;
    this.agentFrames = [];

    if (this.opts.transport) {
      this.transport = this.opts.transport;
      await this.transport.connect();
      void this.pumpTestTransport();
      return;
    }

    const token = await mintLiveKitToken({
      apiKey: config.apiKey,
      apiSecret: config.apiSecret,
      identity: this.opts.identity ?? LIVEKIT_CALLER_IDENTITY,
      name: 'Eunlor caller',
      room: this.roomName,
    });
    const rtc = await import('@livekit/rtc-node');
    const room = new rtc.Room();
    this.room = room;
    room.on(rtc.RoomEvent.TrackSubscribed, (track, _pub, participant) => {
      if (track.kind !== rtc.TrackKind.KIND_AUDIO) return;
      if (participant.identity === (this.opts.identity ?? LIVEKIT_CALLER_IDENTITY)) return;
      void this.pumpRemoteTrack(track, rtc);
    });
    await room.connect(config.url, token, { autoSubscribe: true, dynacast: true });
    const sampleRate = this.opts.sampleRate ?? LIVEKIT_SAMPLE_RATE;
    this.source = new rtc.AudioSource(sampleRate, 1);
    this.localTrack = rtc.LocalAudioTrack.createAudioTrack('persona', this.source);
    const options = new rtc.TrackPublishOptions();
    options.source = rtc.TrackSource.SOURCE_MICROPHONE;
    const local = room.localParticipant;
    if (!local) throw new Error('livekit: room has no local participant');
    await local.publishTrack(this.localTrack, options);
  }

  async waitForAgent(timeoutMs = 20_000): Promise<string> {
    if (this.transport) return 'test-agent';
    const room = this.room;
    if (!room) throw new Error('livekit: not connected');
    const existing = [...room.remoteParticipants.values()][0];
    if (existing) return existing.identity;
    return new Promise((resolve, reject) => {
      const rtcPromise = import('@livekit/rtc-node');
      const timer = setTimeout(() => {
        void rtcPromise.then((rtc) => room.off(rtc.RoomEvent.ParticipantConnected, onJoin));
        reject(new Error(`livekit: timed out waiting for an agent in room ${this.roomName}`));
      }, timeoutMs);
      const onJoin = (participant: { identity: string }) => {
        if (participant.identity === (this.opts.identity ?? LIVEKIT_CALLER_IDENTITY)) return;
        clearTimeout(timer);
        void rtcPromise.then((rtc) => room.off(rtc.RoomEvent.ParticipantConnected, onJoin));
        resolve(participant.identity);
      };
      void rtcPromise.then((rtc) => room.on(rtc.RoomEvent.ParticipantConnected, onJoin));
    });
  }

  async publishPcm16(pcm: Int16Array | Buffer, sampleRate = this.opts.sampleRate ?? LIVEKIT_SAMPLE_RATE): Promise<PublishedUtterance> {
    const samples = pcm instanceof Int16Array ? pcm : pcm16FromBuffer(pcm);
    const durationMs = Math.round((samples.length / sampleRate) * 1000);
    if (this.transport) {
      await this.transport.publish(samples, sampleRate);
      return { endedAtMs: Date.now(), durationMs, sampleRate };
    }
    const source = this.source;
    if (!source) throw new Error('livekit: not connected');
    const rtc = await import('@livekit/rtc-node');
    for (const frame of chunkPcm16(samples, sampleRate, 20)) {
      const copy = copyInt16(frame);
      await source.captureFrame(new rtc.AudioFrame(copy, sampleRate, 1, copy.length));
    }
    await source.waitForPlayout();
    return { endedAtMs: Date.now(), durationMs, sampleRate };
  }

  /** Resolve when agent audio energy is first heard after `afterMs`. */
  async waitForAgentSpeech(opts: { afterMs: number; timeoutMs?: number }): Promise<number | undefined> {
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
  async collectAgentAudio(opts: {
    afterMs: number;
    timeoutMs?: number;
    silenceMs?: number;
  }): Promise<AgentAudioCapture> {
    const timeoutMs = opts.timeoutMs ?? 15_000;
    const silenceMs = opts.silenceMs ?? 800;
    const sampleRate = this.opts.sampleRate ?? LIVEKIT_SAMPLE_RATE;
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
      const frames = this.framesAfter(opts.afterMs);
      for (const f of frames) {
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
    return { pcm, sampleRate: frames[0]?.sampleRate ?? sampleRate, firstAudioAtMs, lastAudioAtMs, stoppedAtMs };
  }

  latencyFrom(pub: PublishedUtterance, capture: AgentAudioCapture): { ttfwMs?: number; bargeInMs?: number } {
    return {
      ttfwMs: timeToFirstWordMs(pub.endedAtMs, capture.firstAudioAtMs),
      bargeInMs: bargeInYieldMs(pub.endedAtMs, capture.stoppedAtMs),
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    this.collectAbort?.abort();
    this.wakeWaiters();
    if (this.transport) {
      await this.transport.disconnect();
      this.transport = undefined;
      return;
    }
    try {
      await this.localTrack?.close();
    } catch {
      /* already closed */
    }
    this.localTrack = undefined;
    this.source = undefined;
    try {
      await this.room?.disconnect();
    } catch {
      /* already down */
    }
    this.room = undefined;
  }

  private framesAfter(afterMs: number): AgentAudioFrame[] {
    return this.agentFrames.filter((f) => f.atMs + 5 >= afterMs);
  }

  private latestFrameTime(): number | undefined {
    return this.agentFrames.at(-1)?.atMs;
  }

  private waitForFrame(ms: number): Promise<void> {
    if (ms <= 0) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.frameWaiters = this.frameWaiters.filter((w) => w !== wake);
        resolve();
      }, ms);
      const wake = () => {
        clearTimeout(timer);
        resolve();
      };
      this.frameWaiters.push(wake);
    });
  }

  private wakeWaiters(): void {
    const waiters = this.frameWaiters;
    this.frameWaiters = [];
    for (const w of waiters) w();
  }

  private pushFrame(frame: AgentAudioFrame): void {
    this.agentFrames.push(frame);
    this.wakeWaiters();
  }

  private async pumpTestTransport(): Promise<void> {
    if (!this.transport) return;
    try {
      for await (const frame of this.transport.pull()) {
        if (this.closed) break;
        this.pushFrame(frame);
      }
    } catch {
      /* closed */
    }
  }

  private async pumpRemoteTrack(
    track: import('@livekit/rtc-node').Track,
    rtc: typeof import('@livekit/rtc-node'),
  ): Promise<void> {
    const stream = new rtc.AudioStream(track, this.opts.sampleRate ?? LIVEKIT_SAMPLE_RATE, 1);
    const reader = stream.getReader();
    try {
      while (!this.closed) {
        const next = await reader.read();
        if (next.done || !next.value) break;
        const frame = next.value;
        this.pushFrame({
          pcm: copyInt16(frame.data),
          sampleRate: frame.sampleRate,
          atMs: Date.now(),
        });
      }
    } catch {
      /* unsubscribed */
    } finally {
      try {
        reader.releaseLock();
      } catch {
        /* ignore */
      }
    }
  }
}

/** In-memory transport for unit tests. */
export function createMemoryTransport(): LiveKitTestTransport & {
  pushAgent(frame: AgentAudioFrame): void;
  published: Array<{ pcm: Int16Array; sampleRate: number; atMs: number }>;
} {
  const published: Array<{ pcm: Int16Array; sampleRate: number; atMs: number }> = [];
  const queue: AgentAudioFrame[] = [];
  const waiters: Array<() => void> = [];
  let open = true;
  const wake = () => {
    const w = waiters.splice(0);
    for (const fn of w) fn();
  };
  const transport: LiveKitTestTransport & {
    pushAgent(frame: AgentAudioFrame): void;
    published: typeof published;
  } = {
    published,
    async connect() {
      open = true;
    },
    async disconnect() {
      open = false;
      wake();
    },
    async publish(pcm, sampleRate) {
      published.push({ pcm: copyInt16(pcm), sampleRate, atMs: Date.now() });
    },
    pushAgent(frame) {
      queue.push({ ...frame, pcm: copyInt16(frame.pcm) });
      wake();
    },
    async *pull() {
      while (open) {
        const next = queue.shift();
        if (next) {
          yield next;
          continue;
        }
        await new Promise<void>((resolve) => waiters.push(resolve));
      }
    },
  };
  return transport;
}
