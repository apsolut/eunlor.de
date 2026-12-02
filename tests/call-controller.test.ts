import { describe, expect, it, vi } from 'vitest';
import { copyFileSync, mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const suiteCalls: Array<Record<string, unknown>> = [];
const twilioCalls: Array<Record<string, unknown>> = [];

vi.mock('../src/run/suite.js', () => ({
  runSuite: vi.fn(async (opts: Record<string, unknown>) => {
    suiteCalls.push(opts);
    const live = opts.live as { callStart(m: unknown): void; line(l: unknown): void; callEnd(e: unknown): void };
    live.callStart({ callId: 'c1', scenario: 'Book a table', persona: 'Maya', target: 'fake', success: ['Confirms booking'] });
    live.line({ t_ms: 100, speaker: 'caller', text: 'Hi', isFinal: true });
    live.line({ t_ms: 900, speaker: 'bot', text: 'Booked, confirmation BOOK-1', isFinal: true });
    live.callEnd({ pass: true });
    return {
      outDir: '/tmp/runs/suite-test',
      report: { summary: { passed: 1, failed: 0, setupErrors: 0, harnessErrors: 0, judgeErrors: 0, calls: 1 }, scenarios: [{ calls: [{ verdict: 'passed' }] }] },
    };
  }),
}));

vi.mock('../src/run/twilio-live.js', () => ({
  runTwilioLiveCall: vi.fn(async (opts: Record<string, unknown>) => {
    twilioCalls.push(opts);
    return { callId: 'phone-1', status: 'completed', connected: true, overallPass: true, judge: { status: 'ok' } };
  }),
}));

import { LiveHub } from '../src/live/session.js';
import { CallController, planCall } from '../src/dashboard/calls.js';
import { evaluateReadiness } from '../src/run/readiness.js';

const env = {
  TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_FROM_NUMBER: '+4930111111', PUBLIC_BASE_URL: 'https://x.ngrok.app',
  VAPI_PUBLIC_KEY: 'pk',
} as NodeJS.ProcessEnv;
const probes = { kokoro: true, whisper: true, ollama: false, chrome: true, livekitServer: true, livekitAgent: true };
const UUID = 'e1d3c96e-00c8-4763-88b0-bc2f9f277df5';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'eunlor-ctl-'));
  const scenariosDir = join(root, 'scenarios');
  mkdirSync(scenariosDir);
  copyFileSync(join(process.cwd(), 'scenarios', '01-book-table.yaml'), join(scenariosDir, '01-book-table.yaml'));
  const liveHub = new LiveHub();
  const ended: unknown[] = [];
  const server = { host: '127.0.0.1', port: 8080, endLive: (o: unknown) => ended.push(o) } as never;
  const controller = new CallController({ runsDir: join(root, 'runs'), scenariosDir, liveHub, getServer: () => server, env });
  return { controller, liveHub, ended };
}

async function settle(c: CallController): Promise<void> {
  for (let i = 0; i < 100 && c.busy; i++) await new Promise((r) => setTimeout(r, 10));
}

describe('CallController wiring (no real calls)', () => {
  it('runs a VAPI call through runSuite with one call, a 60 s cap, and streams it to the live hub', async () => {
    const { controller, liveHub } = setup();
    const plan = planCall(
      { kind: 'vapi', assistantId: UUID, mode: 'single', scenarios: ['01-book-table.yaml'], judge: 'auto', runs: 9, maxCalls: 9 },
      evaluateReadiness(env, probes), env, ['01-book-table.yaml'],
    );
    if (!plan.ok) throw new Error(plan.error);
    expect(controller.startBackground(plan.plan).ok).toBe(true);
    // a second click while busy is refused
    expect(controller.startBackground(plan.plan).ok).toBe(false);
    await settle(controller);
    const opts = suiteCalls.at(-1)!;
    expect(opts.target).toBe(`vapi:${UUID}`);
    expect(opts.runs).toBe(1);
    expect(opts.exactRuns).toBe(true);
    expect(opts.maxCalls).toBe(1);
    expect(opts.maxCallSeconds).toBe(60);
    expect(opts.judge).toBe('auto');
    const live = liveHub.snapshot();
    expect(live.status).toBe('ended');
    expect(live.lines.map((l) => l.text)).toEqual(['Hi', 'Booked, confirmation BOOK-1']);
    expect(live.reportHref).toBe('/dashboard/runs/suite-test');
    expect(live.goals[0]?.status).toBe('done');
    expect(controller.snapshot().last?.ok).toBe(true);
  });

  it('runs a phone call through the dashboard server, capped at 60 s, without leaking the number into state', async () => {
    const { controller, ended } = setup();
    const plan = planCall(
      { kind: 'phone', phone: '+4915112345678', mode: 'single', scenarios: ['01-book-table.yaml'], judge: 'mock', runs: 1, maxCalls: 1 },
      evaluateReadiness(env, probes), env, ['01-book-table.yaml'],
    );
    if (!plan.ok) throw new Error(plan.error);
    controller.startBackground(plan.plan);
    await settle(controller);
    const opts = twilioCalls.at(-1)!;
    expect(opts.to).toBe('+4915112345678');
    expect(opts.timeLimitSec).toBe(60);
    expect(opts.timeoutMs).toBe(60_000);
    expect(opts.publicBaseUrl).toBe('https://x.ngrok.app');
    expect(opts.server).toBeTruthy();
    expect(ended).toHaveLength(1);
    expect(JSON.stringify(controller.snapshot())).not.toContain('4915112345678');
  });

  it('shows why a call could not start on the live page', async () => {
    const { controller, liveHub } = setup();
    const { runSuite } = await import('../src/run/suite.js');
    vi.mocked(runSuite).mockRejectedValueOnce(new Error('Kokoro TTS is required'));
    const plan = planCall(
      { kind: 'livekit', mode: 'single', scenarios: ['01-book-table.yaml'], judge: 'mock', runs: 1, maxCalls: 1 },
      evaluateReadiness(env, probes), env, ['01-book-table.yaml'],
    );
    if (!plan.ok) throw new Error(plan.error);
    controller.startBackground(plan.plan);
    await settle(controller);
    expect(liveHub.snapshot().notice).toEqual({ kind: 'error', text: expect.stringContaining('Kokoro TTS is required') });
    expect(controller.snapshot().last?.ok).toBe(false);
  });
});
