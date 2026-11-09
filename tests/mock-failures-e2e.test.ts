import { describe, expect, it, afterEach } from 'vitest';
import { rmSync } from 'node:fs';
import { runInstrumentedMockCall, type InstrumentedCallResult } from './helpers/run-mock-call.js';
import { runScenario } from '../src/run/scenario-runner.js';
import { buildSuiteReport, reportToJunit, reportToMarkdown } from '../src/report/index.js';
import type { CallFailure } from '../src/run/outcome.js';
import type { EunlorServer } from '../src/server.js';

const servers: EunlorServer[] = [];
const dirs: string[] = [];

afterEach(async () => {
  while (servers.length) {
    const s = servers.pop();
    if (s) await s.close();
  }
  while (dirs.length) {
    const d = dirs.pop();
    if (d) rmSync(d, { recursive: true, force: true });
  }
});

async function run(opts: Parameters<typeof runInstrumentedMockCall>[0]): Promise<InstrumentedCallResult> {
  const result = await runInstrumentedMockCall(opts);
  servers.push(result.server);
  dirs.push(result.runsDir);
  return result;
}

describe('mock agent failure e2e', () => {
  it('scores a clean mock call as passed', async () => {
    const { outcome } = await run({ callId: 'ok-1', behaviour: 'ok', scenarioId: 'greeting' });
    expect(outcome.verdict).toBe('passed');
    expect(outcome.failure).toBeUndefined();
  });

  it('treats an early hang-up as an agent drop with a timestamp', async () => {
    const { outcome, session } = await run({
      callId: 'hang-1',
      behaviour: 'hangup',
      scenarioId: 'hang-up',
    });
    expect(session.endedBy).toBe('close');
    expect(outcome.verdict).toBe('failed');
    expect(outcome.failure?.kind).toBe('drop');
    expect(outcome.failure?.message).toMatch(/hangup|dead_stream/);
    expect(outcome.failure?.dropAtMs).toBeDefined();
    expect(outcome.failure!.dropAtMs!).toBeGreaterThanOrEqual(0);
  });

  it('detects mid-call silence as a drop', async () => {
    const { outcome, session } = await run({
      callId: 'silent-1',
      behaviour: 'silent',
      scenarioId: 'goes-quiet',
      silenceMs: 400,
    });
    expect(session.drop?.reason).toBe('silence');
    expect(outcome.verdict).toBe('failed');
    expect(outcome.failure?.kind).toBe('drop');
    expect(outcome.failure?.message).toContain('silence');
    expect(outcome.failure?.dropAtMs).toBeGreaterThanOrEqual(180);
  });

  it('detects a dead stream as a drop', async () => {
    const { outcome, session } = await run({
      callId: 'dead-1',
      behaviour: 'dead',
      scenarioId: 'dead-air',
      silenceMs: 400,
      waitForDropMs: 900,
    });
    expect(session.drop?.reason).toBe('dead_stream');
    expect(outcome.verdict).toBe('failed');
    expect(outcome.failure?.kind).toBe('drop');
    expect(outcome.failure?.dropAtMs).toBeDefined();
  });

  it('runs a mixed scenario end-to-end and exports JUnit + Markdown', async () => {
    const hang = await run({ callId: 'mix-hang', behaviour: 'hangup', scenarioId: 'mix' });
    const ok = await run({ callId: 'mix-ok', behaviour: 'ok', scenarioId: 'mix' });
    let n = 0;
    const result = await runScenario(
      { id: 'mix', name: 'Mixed agent' },
      async () => {
        n++;
        if (n === 1) return hang.outcome.failure as CallFailure;
        if (n === 2) return ok.outcome.failure;
        return {
          kind: 'behaviour',
          message: 'invented a confirmation number',
          transcriptLines: [{ t_ms: 900, speaker: 'bot', text: 'Your number is 0000' }],
        } satisfies CallFailure;
      },
      { runs: 3, sleep: async () => undefined },
    );
    expect(result.flaky).toBe(true);
    expect(result.passRate).toBeCloseTo(1 / 3);
    const report = buildSuiteReport([result]);
    const junit = reportToJunit(report);
    const md = reportToMarkdown(report);
    expect(junit).toContain('<failure type="drop"');
    expect(junit).toContain('<failure type="behaviour"');
    expect(md).toContain('invented a confirmation number');
    expect(md).toContain('| Mixed agent | 33.3% | yes |');
  });
});
