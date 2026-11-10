import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildLeaderboard, collectReports, metricsFromReport, renderLeaderboardHtml } from '../src/report/leaderboard.js';
import { buildSuiteReport } from '../src/report/types.js';
import type { ScenarioResult } from '../src/run/scenario-runner.js';
import type { CallOutcome } from '../src/run/outcome.js';

function call(partial: Partial<CallOutcome> & { callId: string; verdict: CallOutcome['verdict'] }): CallOutcome {
  return {
    scenarioId: 'book-table',
    runIndex: 1,
    attempt: 1,
    startedAt: '2026-11-10T01:00:00.000Z',
    endedAt: '2026-11-10T01:00:04.000Z',
    durationMs: 4000,
    latency: { ttfwMs: 400, bargeInMs: partial.latency?.bargeInMs, turnCount: 2 },
    ...partial,
  };
}

function scenario(calls: CallOutcome[], id = 'book-table'): ScenarioResult {
  const passed = calls.filter((c) => c.verdict === 'passed').length;
  const failed = calls.filter((c) => c.verdict === 'failed').length;
  const scored = passed + failed;
  return {
    scenarioId: id,
    name: id,
    runsRequested: calls.length,
    calls,
    passRate: scored ? passed / scored : null,
    scoredRuns: scored,
    passedRuns: passed,
    failedRuns: failed,
    setupErrors: 0,
    harnessErrors: 0,
    judgeErrors: 0,
    flaky: passed > 0 && failed > 0,
  };
}

describe('leaderboard', () => {
  it('aggregates pass rate, TTFW percentiles, barge-in and cost by target', () => {
    const leaf = buildSuiteReport(
      [scenario([
        call({ callId: 'a', verdict: 'passed', latency: { ttfwMs: 200, bargeInMs: 100 } }),
        call({ callId: 'b', verdict: 'passed', latency: { ttfwMs: 400 } }),
        call({ callId: 'c', verdict: 'failed', latency: { ttfwMs: 800 } }),
      ])],
      '2026-11-10T02:00:00.000Z',
      { label: 'Core', target: 'Pipecat Harbour Leaf' },
    );
    const mock = buildSuiteReport(
      [scenario([call({ callId: 'm', verdict: 'passed', latency: { ttfwMs: 300 } })])],
      '2026-11-10T03:00:00.000Z',
      { label: 'Mock suite', target: 'mock' },
    );
    const rows = [
      metricsFromReport(leaf, '/tmp/leaf/report.json'),
      metricsFromReport(mock, '/tmp/mock/report.json'),
    ];
    expect(rows[0]!.ttfwP50).toBe(400);
    expect(rows[0]!.ttfwP95).toBe(800);
    expect(rows[0]!.bargeInP50).toBe(100);
    expect(rows[0]!.costUsd).toBe(0);
    expect(rows[0]!.passRate).toBeCloseTo(2 / 3);
    const board = buildLeaderboard(rows, '2026-11-10T04:00:00.000Z');
    expect(board.targets.map((t) => t.target)).toEqual(['mock', 'Pipecat Harbour Leaf']);
    const html = renderLeaderboardHtml(board, { cwd: '/tmp' });
    expect(html).toContain('Pipecat Harbour Leaf');
    expect(html).toContain('title="no barge-ins recorded"');
    expect(html).toMatch(/>—</);
    expect(html).toContain('$0');
    expect(html).toContain('Top pass rate');
    expect(html).not.toMatch(/indigo|violet|#4f46e5/i);
  });

  it('collects report.json files from a runs tree', () => {
    const root = mkdtempSync(join(tmpdir(), 'eunlor-lb-'));
    const dir = join(root, 'suite-one');
    mkdirSync(dir);
    const report = buildSuiteReport(
      [scenario([call({ callId: 'z', verdict: 'passed' })])],
      '2026-11-09T12:00:00.000Z',
      { target: 'Harbour Leaf' },
    );
    writeFileSync(join(dir, 'report.json'), JSON.stringify(report));
    const found = collectReports([root]);
    expect(found).toHaveLength(1);
    expect(found[0]!.target).toBe('Harbour Leaf');
  });
});
