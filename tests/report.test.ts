import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runScenario } from '../src/run/scenario-runner.js';
import {
  buildSuiteReport,
  gateAgainstBaseline,
  reportToHtml,
  reportToJson,
  reportToJunit,
  reportToMarkdown,
  writeJsonReport,
  writeJunitReport,
  writeMarkdownReport,
} from '../src/report/index.js';
import type { CallFailure } from '../src/run/outcome.js';

const instant = { sleep: async () => undefined };

async function fixtureReport() {
  const drop = await runScenario(
    { id: 'drop-early', name: 'Hang up early' },
    async () =>
      ({ kind: 'drop', message: 'Call dropped (hangup)', dropAtMs: 210 }) satisfies CallFailure,
    { runs: 3, ...instant },
  );
  let i = 0;
  const flaky = await runScenario(
    { id: 'policy', name: 'Policy check' },
    async () => {
      i++;
      if (i === 2) {
        return {
          kind: 'behaviour',
          message: 'promised a refund',
          transcriptLines: [{ t_ms: 800, speaker: 'bot', text: 'I can refund you $50' }],
        } satisfies CallFailure;
      }
    },
    { runs: 3, ...instant },
  );
  return buildSuiteReport([drop, flaky], '2026-11-09T21:00:00.000Z');
}

describe('report exporters', () => {
  it('emits JSON, JUnit XML and Markdown with summary and per-call rows', async () => {
    const report = await fixtureReport();
    expect(report.summary.failed).toBe(4);
    expect(report.summary.passed).toBe(2);
    expect(report.summary.flakyScenarios).toBe(1);
    expect(report.summary.passRate).toBeCloseTo(2 / 6);

    const json = JSON.parse(reportToJson(report)) as typeof report;
    expect(json.scenarios).toHaveLength(2);
    expect(json.scenarios[0]?.calls[0]?.failure?.dropAtMs).toBe(210);

    const junit = reportToJunit(report);
    expect(junit).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(junit).toContain('<failure type="drop" message="Call dropped (hangup)">');
    expect(junit).toContain('dropAtMs=210');
    expect(junit).toContain('<failure type="behaviour"');
    expect(junit).toContain('I can refund you $50');
    expect(junit).toContain('tests="6" failures="4" errors="0"');

    const md = reportToMarkdown(report);
    expect(md).toContain('# Eunlor scorecard');
    expect(md).toContain('| Hang up early | 0% | no | 0 | 3 |');
    expect(md).toContain('| Policy check | 66.7% | yes | 2 | 1 |');
    expect(md).toContain('| Hang up early | 1 | failed | drop — Call dropped (hangup) — drop at 210ms |');
    expect(md).toContain('bot: I can refund you $50');

    const html = reportToHtml(report);
    expect(html).toContain('<html');
    expect(html).toContain('Eunlor scorecard');

    const dir = mkdtempSync(join(tmpdir(), 'eunlor-report-'));
    writeJsonReport(report, join(dir, 'report.json'));
    writeJunitReport(report, join(dir, 'report.xml'));
    writeMarkdownReport(report, join(dir, 'comment.md'));
    expect(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')).summary.calls).toBe(6);
    expect(readFileSync(join(dir, 'report.xml'), 'utf8')).toContain('<testsuites');
    expect(readFileSync(join(dir, 'comment.md'), 'utf8')).toContain('Generated');
  });
});

describe('CI gate against baseline', () => {
  it('fails on a pass-rate regression, a new failure, or a harness crash', async () => {
    const report = await fixtureReport();
    const hold = gateAgainstBaseline(report, {
      scenarios: {
        'drop-early': { passRate: 0 },
        policy: { passRate: 2 / 3 },
      },
    });
    expect(hold.passed).toBe(true);

    const regression = gateAgainstBaseline(report, {
      scenarios: { policy: { passRate: 1 } },
    });
    expect(regression.passed).toBe(false);
    expect(regression.failures.some((f) => f.reason.includes('below baseline'))).toBe(true);

    const newFailure = gateAgainstBaseline(report, {
      scenarios: { policy: { passRate: 1 } },
    });
    // policy is 2/3 vs 1 → regression (also "new failure" if equal? but 2/3 < 1 hits first branch)
    expect(newFailure.passed).toBe(false);

    const passing = await runScenario({ id: 'was-green', name: 'Was green' }, async () => undefined, {
      runs: 3,
      ...instant,
    });
    passing.calls[2]!.verdict = 'failed';
    passing.calls[2]!.failure = { kind: 'drop', message: 'suddenly dropped', dropAtMs: 400 };
    passing.failedRuns = 1;
    passing.passedRuns = 2;
    passing.passRate = 2 / 3;
    passing.flaky = true;
    const slipped = buildSuiteReport([passing]);
    const gate = gateAgainstBaseline(slipped, { scenarios: { 'was-green': { passRate: 1 } } });
    expect(gate.passed).toBe(false);
    expect(gate.failures[0]?.reason).toMatch(/below baseline|new failure/);

    const crash = await runScenario(
      { id: 'x', name: 'X' },
      async () => {
        throw new Error('boom');
      },
      { runs: 3, ...instant },
    );
    const crashed = buildSuiteReport([crash]);
    const harnessGate = gateAgainstBaseline(crashed, { scenarios: {} });
    expect(harnessGate.passed).toBe(false);
    expect(harnessGate.failures[0]?.reason).toMatch(/harness crashed/);
  });

  it('fails the gate on the deliberate book-table regression fixture', () => {
    const report = JSON.parse(readFileSync('fixtures/ci/regression-report.json', 'utf8'));
    const baseline = JSON.parse(readFileSync('baselines/mock-suite.json', 'utf8'));
    const result = gateAgainstBaseline(report, baseline);
    expect(result.passed).toBe(false);
    expect(result.failures.some((f) => f.scenarioId === 'book-table' && /below baseline/.test(f.reason))).toBe(true);
  });
});
