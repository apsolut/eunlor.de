import { describe, expect, it } from 'vitest';
import {
  bargeInYieldMs,
  loadLiveKitConfig,
  mintLiveKitToken,
  parseLiveKitTarget,
  peekJwtClaims,
  speechOffsetMs,
  speechOnsetMs,
  timeToFirstWordMs,
} from '../src/adapters/livekit-config.js';
import { LiveKitAdapter, createMemoryTransport } from '../src/adapters/livekit.js';
import { parseTarget } from '../src/agent/demo/policy.js';

function tone(sampleRate: number, ms: number, hz = 440, amp = 8000): Int16Array {
  const n = Math.round((sampleRate * ms) / 1000);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin((2 * Math.PI * hz * i) / sampleRate) * amp);
  return out;
}

function silence(sampleRate: number, ms: number): Int16Array {
  return new Int16Array(Math.round((sampleRate * ms) / 1000));
}

describe('parseLiveKitTarget / parseTarget', () => {
  it('parses livekit, a URL, a path room, and a fragment room', () => {
    expect(parseLiveKitTarget('livekit')).toEqual({ url: 'ws://127.0.0.1:7880' });
    expect(parseLiveKitTarget('livekit:ws://127.0.0.1:7880')).toEqual({ url: 'ws://127.0.0.1:7880' });
    expect(parseLiveKitTarget('livekit:ws://127.0.0.1:7880/eunlor-demo')).toEqual({
      url: 'ws://127.0.0.1:7880',
      room: 'eunlor-demo',
    });
    expect(parseLiveKitTarget('livekit:wss://example.livekit.cloud#qa-room')).toEqual({
      url: 'wss://example.livekit.cloud',
      room: 'qa-room',
    });
    expect(parseTarget('livekit')).toMatchObject({ kind: 'livekit', url: 'ws://127.0.0.1:7880' });
    expect(parseTarget('livekit:ws://10.0.0.5:7880/r1')).toMatchObject({
      kind: 'livekit',
      url: 'ws://10.0.0.5:7880',
      room: 'r1',
    });
  });

  it('rejects a livekit target that is not a URL', () => {
    expect(() => parseLiveKitTarget('livekit:not-a-url')).toThrow(/livekit:ws:\/\//);
  });
});

describe('loadLiveKitConfig', () => {
  it('uses loopback dev credentials only on localhost and requires env elsewhere', () => {
    const local = loadLiveKitConfig({ LIVEKIT_URL: 'ws://127.0.0.1:7880' });
    expect(local.url).toBe('ws://127.0.0.1:7880');
    expect(local.apiKey).toBeTruthy();
    expect(local.apiSecret).toBeTruthy();
    expect(() =>
      loadLiveKitConfig({ LIVEKIT_URL: 'wss://example.livekit.cloud' }, { url: 'wss://example.livekit.cloud' }),
    ).toThrow(/LIVEKIT_API_KEY/);
    const remote = loadLiveKitConfig(
      { LIVEKIT_API_KEY: 'k', LIVEKIT_API_SECRET: 's', LIVEKIT_ROOM: 'r' },
      { url: 'wss://example.livekit.cloud' },
    );
    expect(remote.room).toBe('r');
    expect(remote.apiKey).toBe('k');
  });
});

describe('mintLiveKitToken', () => {
  it('mints a join token with the requested identity and room (claims only)', async () => {
    const token = await mintLiveKitToken({
      apiKey: 'devkey',
      apiSecret: 'secret',
      identity: 'eunlor-caller',
      room: 'eunlor-demo',
      name: 'Eunlor caller',
    });
    const claims = peekJwtClaims(token);
    expect(claims.sub).toBe('eunlor-caller');
    const video = claims.video as Record<string, unknown>;
    expect(video.room).toBe('eunlor-demo');
    expect(video.roomJoin).toBe(true);
    expect(video.canPublish).toBe(true);
    expect(video.canSubscribe).toBe(true);
  });
});

describe('speech and latency helpers', () => {
  it('finds onset and offset in a tone with leading and trailing silence', () => {
    const sr = 16_000;
    const pcm = new Int16Array(sr); // 1s
    const toneStart = 1600; // 100ms
    for (let i = 0; i < 4800; i++) pcm[toneStart + i] = 4000; // 300ms of speech
    expect(speechOnsetMs(pcm, sr)).toBeGreaterThanOrEqual(80);
    expect(speechOnsetMs(pcm, sr)).toBeLessThan(140);
    const off = speechOffsetMs(pcm, sr, 600, 0);
    expect(off).toBeGreaterThanOrEqual(380);
    expect(off).toBeLessThan(440);
  });

  it('computes TTFW and barge-in yield', () => {
    expect(timeToFirstWordMs(1000, 1420)).toBe(420);
    expect(timeToFirstWordMs(1000, 900)).toBe(0);
    expect(timeToFirstWordMs(1000, undefined)).toBeUndefined();
    expect(bargeInYieldMs(2000, 2240)).toBe(240);
  });
});

describe('LiveKitAdapter with a memory transport', () => {
  it('publishes caller PCM and measures TTFW from agent audio', async () => {
    const transport = createMemoryTransport();
    const adapter = new LiveKitAdapter({
      url: 'ws://127.0.0.1:7880',
      room: 'eunlor-test',
      transport,
      env: { LIVEKIT_URL: 'ws://127.0.0.1:7880' },
    });
    try {
      await adapter.connect();
      expect(adapter.roomId).toBe('eunlor-test');
      const pub = await adapter.publishPcm16(tone(16_000, 200), 16_000);
      expect(pub.durationMs).toBeGreaterThanOrEqual(180);
      expect(transport.published).toHaveLength(1);
      const collect = adapter.collectAgentAudio({ afterMs: pub.endedAtMs, timeoutMs: 2_000, silenceMs: 200 });
      await new Promise((r) => setTimeout(r, 80));
      transport.pushAgent({ pcm: tone(16_000, 240), sampleRate: 16_000, atMs: Date.now() });
      await new Promise((r) => setTimeout(r, 250));
      transport.pushAgent({ pcm: silence(16_000, 50), sampleRate: 16_000, atMs: Date.now() });
      const cap = await collect;
      expect(cap.firstAudioAtMs).toBeGreaterThanOrEqual(pub.endedAtMs);
      const ttfw = timeToFirstWordMs(pub.endedAtMs, cap.firstAudioAtMs);
      expect(ttfw).toBeGreaterThanOrEqual(50);
      expect(ttfw).toBeLessThan(2000);
      expect(cap.pcm.length).toBeGreaterThan(0);
    } finally {
      await adapter.close();
    }
  });

  it('measures barge-in as the time until agent audio goes silent', async () => {
    const transport = createMemoryTransport();
    const adapter = new LiveKitAdapter({
      url: 'ws://127.0.0.1:7880',
      room: 'eunlor-barge',
      transport,
      env: { LIVEKIT_URL: 'ws://127.0.0.1:7880' },
    });
    try {
      await adapter.connect();
      const started = Date.now();
      transport.pushAgent({ pcm: tone(16_000, 200), sampleRate: 16_000, atMs: started });
      const collect = adapter.collectAgentAudio({ afterMs: started - 10, timeoutMs: 2_000, silenceMs: 150 });
      await new Promise((r) => setTimeout(r, 120));
      const interruptAt = Date.now();
      await adapter.publishPcm16(tone(16_000, 80), 16_000);
      await new Promise((r) => setTimeout(r, 160));
      const stoppedAt = Date.now();
      transport.pushAgent({ pcm: silence(16_000, 40), sampleRate: 16_000, atMs: stoppedAt });
      const cap = await collect;
      expect(cap.stoppedAtMs).toBeDefined();
      const yieldMs = bargeInYieldMs(interruptAt, cap.stoppedAtMs);
      expect(yieldMs).toBeGreaterThanOrEqual(0);
      expect(yieldMs).toBeLessThan(2000);
    } finally {
      await adapter.close();
    }
  });
});
