import { describe, expect, it } from 'vitest';
import { mkdtempSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.js';
import { createMockProviders } from '../src/providers/index.js';
import { runMockTwilioClient } from '../src/mock/twilio-client.js';
import type { TranscriptEvent } from '../src/stt/types.js';

describe('mock e2e', () => {
  it('server + mock Twilio client produces transcript + wav', async () => {
    const runsDir = mkdtempSync(join(tmpdir(), 'eunlor-e2e-'));
    const providers = createMockProviders();
    const server = await startServer({
      host: '127.0.0.1',
      port: 0, // ephemeral — Fastify may not support 0; fallback below
      runsDir,
      sttProvider: providers.stt,
      publicBaseUrl: 'http://127.0.0.1',
    });

    // If port 0 wasn't honored, use returned port
    const port = server.port;
    const callId = 'e2e-mock-1';
    const events: TranscriptEvent[] = [];
    const unsub = server.onTranscript((e) => events.push(e));

    await providers.telephony.startCall({
      to: providers.agent.address,
      callId,
      mediaWsUrl: `ws://127.0.0.1:${port}/media-stream?callId=${callId}`,
    });

    const result = await runMockTwilioClient({
      mediaWsUrl: `ws://127.0.0.1:${port}/media-stream?callId=${encodeURIComponent(callId)}`,
      callId,
      maxDurationMs: 1500,
      frameIntervalMs: 20,
    });

    // Wait for mock STT script + finalize
    await new Promise((r) => setTimeout(r, 2500));
    unsub();
    await server.close();

    expect(result.framesSent).toBeGreaterThan(10);
    expect(result.bytesSent).toBeGreaterThan(1000);

    const runDir = join(runsDir, callId);
    expect(existsSync(join(runDir, 'inbound.wav'))).toBe(true);
    expect(existsSync(join(runDir, 'meta.json'))).toBe(true);

    // Transcript may come from mock STT script (timing); accept sink file or live events
    const jsonlPath = join(runDir, 'transcript.jsonl');
    const hasJsonl = existsSync(jsonlPath) && readFileSync(jsonlPath, 'utf8').trim().length > 0;
    expect(hasJsonl || events.length > 0).toBe(true);

    const meta = JSON.parse(readFileSync(join(runDir, 'meta.json'), 'utf8')) as {
      callId: string;
      transcriptEvents: number;
    };
    expect(meta.callId).toBe(callId);

    rmSync(runsDir, { recursive: true, force: true });
  }, 20_000);
});
