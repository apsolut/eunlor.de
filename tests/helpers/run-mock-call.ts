import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, type EunlorServer } from '../../src/server.js';
import { createMockProviders } from '../../src/providers/index.js';
import { runMockTwilioClient, type MockTwilioClientOptions } from '../../src/mock/twilio-client.js';
import type { CallSession } from '../../src/telephony/media-stream.js';
import { outcomeFromSession, type SessionJudge } from '../../src/run/from-session.js';
import type { CallOutcome } from '../../src/run/outcome.js';

export type MockAgentBehaviour = 'ok' | 'hangup' | 'silent' | 'dead';

export interface InstrumentedCallOptions {
  callId: string;
  scenarioId?: string;
  behaviour: MockAgentBehaviour;
  silenceMs?: number;
  runsDir?: string;
  judge?: SessionJudge;
  waitForDropMs?: number;
}

export interface InstrumentedCallResult {
  outcome: CallOutcome;
  session: CallSession;
  server: EunlorServer;
  runsDir: string;
}

/**
 * Drive one mock-telephony call with a chosen mid-call behaviour and
 * return a typed CallOutcome. Caller must close the server.
 */
export async function runInstrumentedMockCall(
  opts: InstrumentedCallOptions,
): Promise<InstrumentedCallResult> {
  const runsDir = opts.runsDir ?? mkdtempSync(join(tmpdir(), 'eunlor-call-'));
  const providers = createMockProviders();
  const server = await startServer({
    host: '127.0.0.1',
    port: 0,
    runsDir,
    sttProvider: providers.stt,
    publicBaseUrl: 'http://127.0.0.1',
    silenceMs: opts.silenceMs,
  });

  const mediaWsUrl = `ws://127.0.0.1:${server.port}/media-stream?callId=${encodeURIComponent(opts.callId)}`;
  await providers.telephony.startCall({
    to: providers.agent.address,
    callId: opts.callId,
    mediaWsUrl,
  });

  const clientOpts: MockTwilioClientOptions = {
    mediaWsUrl,
    callId: opts.callId,
    maxDurationMs: opts.behaviour === 'ok' ? 800 : 1500,
  };
  if (opts.behaviour === 'hangup') {
    clientOpts.hangUpAfterMs = 200;
  } else if (opts.behaviour === 'silent') {
    clientOpts.silenceAfterMs = 200;
    clientOpts.maxDurationMs = 900;
  } else if (opts.behaviour === 'dead') {
    clientOpts.deadAfterMs = 200;
  }

  const clientDone = runMockTwilioClient(clientOpts);
  const session = await waitUntil(() => server.mediaHandler.getSessions()[0], 2000);

  if (opts.behaviour === 'dead') {
    await clientDone;
    const budget = opts.waitForDropMs ?? (opts.silenceMs ?? 8000) + 400;
    await waitUntil(() => session.drop, budget);
    session.ws.close();
    await waitUntil(() => session.endedBy, 1000);
  } else {
    await clientDone;
    await waitUntil(() => session.endedBy, 1500);
  }

  const outcome = outcomeFromSession(session, {
    scenarioId: opts.scenarioId ?? 'mock-call',
    judge: opts.judge,
  });

  return { outcome, session, server, runsDir };
}

async function waitUntil<T>(fn: () => T | undefined | null | false, timeoutMs: number): Promise<T> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const value = fn();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error(`timed out after ${timeoutMs}ms`);
}
