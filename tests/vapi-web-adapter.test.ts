import { describe, expect, it, vi } from 'vitest';
import {
  finalTranscripts,
  loadVapiWebConfig,
  parseVapiTarget,
  redactVapiSecrets,
  VAPI_MAX_CALL_SECONDS,
} from '../src/adapters/vapi-web-config.js';
import { AgentFrameBuffer } from '../src/adapters/agent-frames.js';
import { VapiWebAdapter } from '../src/adapters/vapi-web.js';
import type { VapiDriver, VapiPageEvent } from '../src/adapters/vapi-web-driver.js';
import { parseTarget } from '../src/agent/demo/policy.js';
import { runScenario } from '../src/run/scenario-runner.js';

const ID = '00000000-1111-4222-8333-444444444444';
const KEY = 'pk-test-0000-secret-key';

function tone(sampleRate: number, ms: number, amp = 8000): Int16Array {
  const n = Math.round((sampleRate * ms) / 1000);
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = Math.round(Math.sin((2 * Math.PI * 440 * i) / sampleRate) * amp);
  return out;
}

class FakeDriver implements VapiDriver {
  onFrame!: (pcm: Int16Array, sr: number, at: number) => void;
  onEvent!: (e: VapiPageEvent) => void;
  started?: { publicKey: string; assistantId: string; maxSeconds: number };
  played: Int16Array[] = [];
  stops = 0;
  closed = false;
  startError?: Error;
  autoCallStart = true;

  async launch(h: { onFrame: FakeDriver['onFrame']; onEvent: FakeDriver['onEvent'] }): Promise<void> {
    this.onFrame = h.onFrame;
    this.onEvent = h.onEvent;
  }
  async start(o: { publicKey: string; assistantId: string; maxSeconds: number }): Promise<{ callId?: string }> {
    if (this.startError) throw this.startError;
    this.started = o;
    if (this.autoCallStart) this.onEvent({ type: 'call-start', at: Date.now() });
    return { callId: 'call-1' };
  }
  async play(pcm: Int16Array): Promise<number> {
    this.played.push(pcm);
    return Date.now();
  }
  async stop(): Promise<void> {
    this.stops += 1;
  }
  async close(): Promise<void> {
    this.closed = true;
  }
}

describe('vapi target parsing and config', () => {
  it('parses vapi, vapi:<uuid>, and rejects junk', () => {
    expect(parseVapiTarget('vapi')).toEqual({});
    expect(parseVapiTarget(`vapi:${ID}`)).toEqual({ assistantId: ID });
    expect(parseVapiTarget('livekit')).toBeUndefined();
    expect(() => parseVapiTarget('vapi:nope')).toThrow(/vapi:<assistant-uuid>/);
    expect(parseTarget(`vapi:${ID}`)).toMatchObject({ kind: 'vapi', assistantId: ID });
    expect(parseTarget('vapi')).toEqual({ kind: 'vapi', variant: 'ok' });
  });

  it('reads the key and assistant from env, requires both, and caps the call length', () => {
    expect(() => loadVapiWebConfig({})).toThrow(/VAPI_PUBLIC_KEY/);
    expect(() => loadVapiWebConfig({ VAPI_PUBLIC_KEY: KEY })).toThrow(/assistant id/);
    expect(() => loadVapiWebConfig({ VAPI_PUBLIC_KEY: KEY, VAPI_ASSISTANT_ID: 'x' })).toThrow(/UUID/);
    const cfg = loadVapiWebConfig({ VAPI_PUBLIC_KEY: KEY, VAPI_ASSISTANT_ID: ID });
    expect(cfg).toMatchObject({ assistantId: ID, maxCallSeconds: VAPI_MAX_CALL_SECONDS });
    expect(loadVapiWebConfig({ VAPI_PUBLIC_KEY: KEY }, { assistantId: ID, maxCallSeconds: 600 }).maxCallSeconds).toBe(60);
    expect(loadVapiWebConfig({ VAPI_PUBLIC_KEY: KEY }, { assistantId: ID, maxCallSeconds: 1 }).maxCallSeconds).toBe(10);
  });

  it('redacts the key from text', () => {
    expect(redactVapiSecrets(`bad ${KEY} and ${KEY}`, [KEY])).toBe('bad [redacted] and [redacted]');
  });

  it('keeps only final transcript messages', () => {
    const lines = finalTranscripts([
      { type: 'message', at: 1, data: { type: 'transcript', role: 'assistant', transcriptType: 'partial', transcript: 'Hel' } },
      { type: 'message', at: 2, data: { type: 'transcript', role: 'assistant', transcriptType: 'final', transcript: ' Hello ' } },
      { type: 'message', at: 3, data: { type: 'transcript', role: 'user', transcriptType: 'final', transcript: 'Hi' } },
      { type: 'speech-start', at: 4 },
    ]);
    expect(lines).toEqual([
      { atMs: 2, role: 'assistant', text: 'Hello' },
      { atMs: 3, role: 'user', text: 'Hi' },
    ]);
  });
});

describe('AgentFrameBuffer', () => {
  it('finds first speech and the moment the agent goes quiet', async () => {
    const buf = new AgentFrameBuffer(16_000);
    const start = Date.now();
    buf.push({ pcm: new Int16Array(320), sampleRate: 16_000, atMs: start });
    buf.push({ pcm: tone(16_000, 200), sampleRate: 16_000, atMs: start + 50 });
    buf.push({ pcm: new Int16Array(16_000), sampleRate: 16_000, atMs: start + 250 });
    expect(await buf.waitForSpeech({ afterMs: start, timeoutMs: 500 })).toBe(start + 50);
    const cap = await buf.collect({ afterMs: start, timeoutMs: 1500, silenceMs: 100 });
    expect(cap.firstAudioAtMs).toBe(start + 50);
    expect(cap.stoppedAtMs).toBe(start + 250);
  });
});

describe('VapiWebAdapter with a fake driver', () => {
  const config = { publicKey: KEY, assistantId: ID, maxCallSeconds: 60 };

  it('starts a web call with the assistant id and a time cap, and measures TTFW from the agent audio', async () => {
    const driver = new FakeDriver();
    const adapter = new VapiWebAdapter({ config, driver });
    await adapter.connect(1000);
    expect(driver.started).toEqual({ publicKey: KEY, assistantId: ID, maxSeconds: 60 });
    expect(adapter.callId).toBe('call-1');

    const pub = await adapter.publishPcm16(tone(16_000, 300));
    expect(driver.played).toHaveLength(1);
    setTimeout(() => {
      driver.onFrame(tone(16_000, 100), 16_000, pub.endedAtMs + 400);
      driver.onFrame(new Int16Array(16_000), 16_000, pub.endedAtMs + 500);
    }, 20);
    const cap = await adapter.collectAgentAudio({ afterMs: pub.endedAtMs, timeoutMs: 2000, silenceMs: 100 });
    expect(adapter.latencyFrom(pub, cap).ttfwMs).toBe(400);
    expect(adapter.allAgentFrames().pcm.length).toBeGreaterThan(0);
    await adapter.close();
    expect(driver.closed).toBe(true);
  });

  it('never puts the public key in a start error', async () => {
    const driver = new FakeDriver();
    driver.startError = new Error(`401 for key ${KEY}`);
    const adapter = new VapiWebAdapter({ config, driver });
    const err = await adapter.connect(500).then(
      () => undefined,
      (e: Error) => e,
    );
    expect(err?.message).toMatch(/could not start the web call/);
    expect(err?.message).not.toContain(KEY);
    await adapter.close();
  });

  it('fails fast on a page error before call-start and redacts it', async () => {
    const driver = new FakeDriver();
    driver.autoCallStart = false;
    const adapter = new VapiWebAdapter({ config, driver });
    const pending = adapter.connect(2000);
    setTimeout(() => driver.onEvent({ type: 'error', at: Date.now(), data: { message: `forbidden ${KEY}` } }), 30);
    const err = await pending.then(
      () => undefined,
      (e: Error) => e,
    );
    expect(err?.message).toMatch(/forbidden \[redacted\]/);
    await adapter.close();
  });

  it('stops the call at the time cap', async () => {
    vi.useFakeTimers();
    try {
      const driver = new FakeDriver();
      const adapter = new VapiWebAdapter({ config: { ...config, maxCallSeconds: 10 }, driver });
      await adapter.connect(1000);
      await vi.advanceTimersByTimeAsync(10_001);
      expect(driver.stops).toBe(1);
      await adapter.close();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('runScenario exactRuns', () => {
  it('runs a single call when exactRuns is set, and clamps to 3 otherwise', async () => {
    const execute = vi.fn(async () => ({}));
    const spec = { id: 'a', name: 'A' };
    await runScenario(spec, execute, { runs: 1, exactRuns: true, retries: 0 });
    expect(execute).toHaveBeenCalledTimes(1);
    execute.mockClear();
    await runScenario(spec, execute, { runs: 1 });
    expect(execute).toHaveBeenCalledTimes(3);
  });

  it('does not retry a failing setup when retries is 0', async () => {
    const execute = vi.fn(async () => {
      throw new Error('boom');
    });
    const out = await runScenario({ id: 'b', name: 'B' }, execute, { runs: 1, exactRuns: true, retries: 0 });
    expect(execute).toHaveBeenCalledTimes(1);
    expect(out.calls).toHaveLength(1);
  });
});
