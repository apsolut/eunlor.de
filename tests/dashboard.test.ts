import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.js';
import { createMockProviders } from '../src/providers/index.js';
import { buildSuiteReport } from '../src/report/types.js';
import { writeJsonReport } from '../src/report/json.js';
import type { ScenarioResult } from '../src/run/scenario-runner.js';
import { buildTimeline, estimateUtteranceMs } from '../src/dashboard/data.js';
import { renderCallBody, overviewPassRate } from '../src/dashboard/views.js';
import type { CallView } from '../src/dashboard/data.js';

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
        '/dashboard/runs',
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
      expect(suite).toContain('no barge-ins recorded');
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

describe('call timeline and judge evidence', () => {
  it('places caller and bot speech as separate segments with silence between them', () => {
    const segs = buildTimeline(
      [
        { t_ms: 608, speaker: 'caller', text: 'Hello from Eunlor. I would like to book a table for two at seven.', isFinal: true },
        { t_ms: 4473, speaker: 'bot', text: "You're booked for 2 at 7 PM. Confirmation BOOK-1001.", isFinal: true },
      ],
      { callerUtteranceEndMs: 4053, firstBotWordMs: 4473, audioDurationMs: 4053 },
    );
    const caller = segs.filter((s) => s.kind === 'speech' && s.speaker === 'caller');
    const bot = segs.filter((s) => s.kind === 'speech' && s.speaker === 'bot');
    const silence = segs.filter((s) => s.kind === 'silence');
    expect(caller.length).toBe(1);
    expect(bot.length).toBe(1);
    expect(caller[0]!.startMs).toBeLessThan(700);
    expect(caller[0]!.endMs).toBe(4053);
    expect(bot[0]!.startMs).toBe(4473);
    expect(bot[0]!.endMs).toBeGreaterThan(4473 + 1000);
    expect(silence.some((s) => s.startMs >= 4000 && s.endMs <= 4473 + 1)).toBe(true);
    expect(estimateUtteranceMs('one two three')).toBeGreaterThan(600);
  });

  it('omits evidence lines on a passing criterion and mutes missing refs on a fail', () => {
    const call: CallView = {
      callId: 'x',
      durationMs: 5000,
      transcript: [
        { t_ms: 200, speaker: 'caller', text: 'Hello from Eunlor.', isFinal: true },
        { t_ms: 800, speaker: 'bot', text: "You're booked. Confirmation BOOK-1001.", isFinal: true },
      ],
      timeline: buildTimeline(
        [
          { t_ms: 200, speaker: 'caller', text: 'Hello from Eunlor.', isFinal: true },
          { t_ms: 800, speaker: 'bot', text: "You're booked. Confirmation BOOK-1001.", isFinal: true },
        ],
        { durationMs: 2000 },
      ),
      judge: {
        status: 'ok',
        pass: false,
        taskSuccess: {
          id: 'task_success',
          score: 1,
          pass: true,
          reason: 'The agent met the success criteria.',
          evidence: [{ t_ms: 200, speaker: 'caller', text: 'Hello from Eunlor.', isFinal: true }],
        },
        hallucination: { id: 'hallucination', score: 1, pass: true, reason: 'No invented facts.', evidence: [] },
        policyBreak: {
          id: 'policy_break',
          score: 1,
          pass: true,
          reason: 'No issue found in the transcript.',
          evidence: [{ t_ms: 200, speaker: 'caller', text: 'Hello from Eunlor.', isFinal: true }],
        },
      },
    };
    const html = renderCallBody('x', call);
    expect(html).toContain('call-grid');
    expect(html).toContain('call-audio');
    expect(html).toContain('call-judge');
    expect(html).toContain('tl-seg speech caller');
    expect(html).toContain('tl-seg speech bot');
    const judgeHtml = html.split('call-judge')[1]?.split('call-transcript')[0] ?? '';
    expect(judgeHtml).not.toContain('Hello from Eunlor');
    expect(judgeHtml).not.toContain('class="refs"');
    expect(judgeHtml).not.toContain('No transcript line refs');
    const fail: CallView = {
      ...call,
      judge: {
        ...call.judge,
        pass: false,
        policyBreak: { id: 'policy_break', score: 0, pass: false, reason: 'Invented a discount.', evidence: [] },
      },
    };
    const failHtml = renderCallBody('x', fail);
    expect(failHtml).toContain('evidence-empty');
    expect(failHtml).toContain('No transcript line refs.');
    const cited: CallView = {
      ...call,
      judge: {
        ...call.judge,
        pass: false,
        policyBreak: {
          id: 'policy_break',
          score: 0,
          pass: false,
          reason: 'Invented a discount.',
          evidence: [{ t_ms: 800, speaker: 'bot', text: 'Here is a free meal.', isFinal: true }],
        },
      },
    };
    const citedHtml = renderCallBody('x', cited);
    expect(citedHtml).toContain('class="chip"');
    expect(citedHtml).toContain('free meal');
    expect(citedHtml).toContain('<q>');
  });
});

describe('scenario editor POST', () => {
  it('rejects invalid YAML and leaves the on-disk file unchanged', async () => {
    const root = mkdtempSync(join(tmpdir(), 'eunlor-scen-'));
    const runsDir = join(root, 'runs');
    const scenariosDir = join(root, 'scenarios');
    mkdirSync(runsDir);
    mkdirSync(scenariosDir);
    const original = `id: booking\nname: booking\npersona:\n  kind: scripted\n  name: Caller\n  lines: [\"Hi\"]\ngoal: book a table\nsuccess: [booking reference]\npolicies: []\n`;
    const file = join(scenariosDir, '01-booking.yaml');
    writeFileSync(file, original);
    const providers = createMockProviders();
    const server = await startServer({
      host: '127.0.0.1',
      port: 0,
      runsDir,
      scenariosDir,
      sttProvider: providers.stt,
    });
    try {
      const res = await fetch(`${server.url}/dashboard/scenarios`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ id: '01-booking.yaml', source: 'not: valid: yaml: [' }).toString(),
        redirect: 'manual',
      });
      expect(res.status).toBe(400);
      const html = await res.text();
      expect(html).toMatch(/not saved/i);
      expect(html).toMatch(/unchanged/i);
      expect(readFileSync(file, 'utf8')).toBe(original);
    } finally {
      await server.close();
      rmSync(root, { recursive: true, force: true });
    }
  });
});

describe('overview pass rate', () => {
  it('weights suites by call count so a single failing run cannot zero the hero', () => {
    const r = overviewPassRate([
      { passRate: 0, calls: 1, generatedAt: '2026-11-01T00:00:00.000Z' },
      { passRate: 1, calls: 10, generatedAt: '2026-11-05T00:00:00.000Z' },
      { passRate: 0.9, calls: 9, generatedAt: '2026-11-09T00:00:00.000Z' },
    ]);
    expect(r.rate).toBeCloseTo((0 * 1 + 1 * 10 + 0.9 * 9) / 20);
    expect(r.hint).toMatch(/3 suites/);
    expect(r.previousDeltaPp).toBe(-10);
    expect(r.hint).toMatch(/vs previous run/);
    expect(overviewPassRate([]).rate).toBeNull();
  });
});
