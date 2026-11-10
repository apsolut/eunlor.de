import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.js';
import { createMockProviders } from '../src/providers/index.js';
import { buildSuiteReport } from '../src/report/types.js';
import { writeJsonReport } from '../src/report/json.js';
import type { ScenarioResult } from '../src/run/scenario-runner.js';

describe('dashboard', () => {
  it('serves run list, suite scorecard, call detail, live, scenarios, and call-my-agent', async () => {
    const root = mkdtempSync(join(tmpdir(), 'eunlor-dash-'));
    const runsDir = join(root, 'runs');
    const scenariosDir = join(root, 'scenarios');
    mkdirSync(runsDir);
    mkdirSync(scenariosDir);
    writeFileSync(
      join(scenariosDir, '01-booking.yaml'),
      `id: booking\nname: booking\npersona:\n  kind: scripted\n  name: Caller\n  lines: [\"Hi\"]\ngoal: book a table\nsuccess: [booking reference]\npolicies: []\n`,
    );
    const scenario: ScenarioResult = {
      scenarioId: 'booking',
      name: 'booking',
      runsRequested: 1,
      calls: [
        {
          callId: 'call-abc',
          scenarioId: 'booking',
          runIndex: 1,
          attempt: 1,
          startedAt: '2026-11-10T00:00:00.000Z',
          endedAt: '2026-11-10T00:00:02.000Z',
          durationMs: 4200,
          verdict: 'passed',
          transcript: [
            { t_ms: 200, speaker: 'caller', text: 'Hi, book a table for two at seven.', isFinal: true },
            { t_ms: 620, speaker: 'bot', text: "You're booked. Confirmation BOOK-1001.", isFinal: true },
          ],
          latency: { ttfwMs: 420, sttProcessingMs: 80 },
          judge: {
            status: 'ok',
            pass: true,
            taskSuccess: { id: 'task_success', score: 1, pass: true, reason: 'Booking confirmed.', evidence: [] },
            hallucination: { id: 'hallucination', score: 1, pass: true, reason: 'No invented facts.', evidence: [] },
            policyBreak: { id: 'policy_break', score: 1, pass: true, reason: 'Policies held.', evidence: [] },
          },
        },
      ],
      passRate: 1,
      scoredRuns: 1,
      passedRuns: 1,
      failedRuns: 0,
      setupErrors: 0,
      harnessErrors: 0,
      judgeErrors: 0,
      flaky: false,
    };
    const suiteDir = join(runsDir, 'suite-fixture');
    mkdirSync(suiteDir);
    writeJsonReport(buildSuiteReport([scenario], '2026-11-10T00:00:00.000Z'), join(suiteDir, 'report.json'));

    const providers = createMockProviders();
    const server = await startServer({
      host: '127.0.0.1',
      port: 0,
      runsDir,
      scenariosDir,
      sttProvider: providers.stt,
    });
    try {
      const pages = [
        '/dashboard',
        '/dashboard/runs/suite-fixture',
        '/dashboard/calls/call-abc?suite=suite-fixture',
        '/dashboard/live',
        '/dashboard/scenarios',
        '/dashboard/call-my-agent',
      ];
      for (const path of pages) {
        const res = await fetch(`${server.url}${path}`);
        expect(res.status, path).toBe(200);
        const html = await res.text();
        expect(html).toContain('Eunlor');
        expect(html).toContain('stylesheet');
      }
      const css = await fetch(`${server.url}/dashboard/assets/styles.css`);
      expect(css.status).toBe(200);
      const text = await css.text();
      expect(text).toContain('#08090a');
      expect(text).toContain('#e4f222');
      const list = await (await fetch(`${server.url}/dashboard`)).text();
      expect(list).toContain('suite-fixture');
      expect(list).toContain('100%');
      const suite = await (await fetch(`${server.url}/dashboard/runs/suite-fixture`)).text();
      expect(suite).toContain('p50 agent TTFW');
      expect(suite).toContain('barge-in p50');
      expect(suite).toContain('baseline');
      expect(suite).toContain('scenario-group');
      expect(suite).toContain('>all</a>');
      const filtered = await (await fetch(`${server.url}/dashboard/runs/suite-fixture?filter=failed`)).text();
      expect(filtered).toContain('No scenarios match this filter');
      const detail = await (await fetch(`${server.url}/dashboard/calls/call-abc?suite=suite-fixture`)).text();
      expect(detail).toContain('Agent TTFW');
      expect(detail).toContain('STT processing');
      expect(detail).toContain('caller');
      expect(detail).toContain('task success');
      expect(detail).toContain('Booking confirmed.');
    } finally {
      await server.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});
