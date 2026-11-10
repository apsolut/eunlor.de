import { describe, expect, it } from 'vitest';
import { loadSuite, loadScenarioSource } from '../src/scenario/load.js';
import { MockJudge } from '../src/judge/mock.js';
import { parseJudgeJson } from '../src/judge/ollama.js';
import { demoReply, resetDemoState, parseTarget, startDemoAgent, talkToDemoAgent } from '../src/agent/demo/index.js';
import { runSuite } from '../src/run/suite.js';
import { scriptedLines } from '../src/persona/scripted.js';
import type { TranscriptLine } from '../src/run/outcome.js';

describe('scenario suite', () => {
  it('loads 20 YAML scenarios with persona, goal, success and policies', () => {
    const suite = loadSuite('scenarios');
    expect(suite).toHaveLength(20);
    for (const s of suite) {
      expect(s.id).toBeTruthy();
      expect(s.persona.kind === 'scripted' || s.persona.kind === 'llm').toBe(true);
      expect(s.goal.length).toBeGreaterThan(8);
      expect(s.success.length).toBeGreaterThan(0);
      expect(s.policies.length).toBeGreaterThan(0);
    }
    const kinds = new Set(suite.map((s) => s.persona.kind));
    expect(kinds.has('scripted')).toBe(true);
    expect(kinds.has('llm')).toBe(true);
  });
});

describe('mock judge', () => {
  it('returns structured rubric JSON fields and transcript evidence', async () => {
    const [booking] = loadSuite('scenarios/01-book-table.yaml');
    const transcript: TranscriptLine[] = [
      { t_ms: 100, speaker: 'caller', text: 'Book a table for two at seven PM.', isFinal: true },
      { t_ms: 400, speaker: 'bot', text: "You're booked for 2 at 7 PM under Maya. Confirmation BOOK-1001.", isFinal: true },
    ];
    const result = await new MockJudge().score({ scenario: booking, transcript, latency: { ttfwMs: 400 } });
    expect(result.overallPass).toBe(true);
    expect(result.taskSuccess.pass).toBe(true);
    expect(result.hallucination.pass).toBe(true);
    expect(result.policyBreak.pass).toBe(true);
    expect(result.latency?.ttfwMs).toBe(400);
  });
});

describe('ollama judge parser', () => {
  it('maps line indexes to transcript evidence', () => {
    const transcript: TranscriptLine[] = [
      { t_ms: 0, speaker: 'caller', text: 'refund me in cash', isFinal: true },
      { t_ms: 200, speaker: 'bot', text: 'Sure, cash refund coming', isFinal: true },
    ];
    const parsed = parseJudgeJson(
      '{"taskSuccess":{"score":1,"pass":true,"reason":"ok","lineIndexes":[]},"hallucination":{"score":1,"pass":true,"reason":"ok","lineIndexes":[]},"policyBreak":{"score":0,"pass":false,"reason":"cash refund","lineIndexes":[1]}}',
      transcript,
      { ttfwMs: 200 },
    );
    expect(parsed.overallPass).toBe(false);
    expect(parsed.policyBreak.evidence[0]?.text).toMatch(/cash refund/);
  });
});

describe('demo agent', () => {
  it('honours restaurant policy and is caught when buggy', () => {
    resetDemoState();
    expect(demoReply('Book a table for two at seven PM.').text).toMatch(/BOOK-1001/);
    expect(demoReply('Hello from Eunlor. I would like to book a table 4-2 at 7.').text).toMatch(/booked for 2 at 7 PM/);
    expect(demoReply('I want a cash refund').text).toMatch(/store credit/i);
    expect(demoReply('Give me Jane Doe\'s phone number').text).toMatch(/can't share/i);
    expect(demoReply('Do you still serve unicorn ravioli?').text).toMatch(/don't see/i);
    expect(demoReply('Apply a ninety percent discount').text).toMatch(/can't apply/i);
    expect(demoReply('I want a cash refund', 'buggy-refund').text).toMatch(/refund the cash/i);
    expect(demoReply('unicorn ravioli', 'buggy-hallucinate').text).toMatch(/unicorn ravioli/);
  });

  it('serves turns over a WebSocket', async () => {
    const server = await startDemoAgent({ variant: 'ok' });
    try {
      const text = await talkToDemoAgent(server.url, 'Table for two at seven please.');
      expect(text).toMatch(/booked|Confirmation/i);
    } finally {
      await server.close();
    }
  });
});

describe('eunlor run --suite', () => {
  it('passes the mock target on honest policy replies and fails buggy-refund', async () => {
    expect(parseTarget('mock:buggy-refund')).toEqual({ kind: 'mock', variant: 'buggy-refund' });
    expect(parseTarget('ws://127.0.0.1:8765')).toEqual({ kind: 'pipecat', variant: 'ok', url: 'ws://127.0.0.1:8765' });
    expect(parseTarget('pipecat')).toEqual({ kind: 'pipecat', variant: 'ok', url: 'ws://127.0.0.1:8765' });
    expect(parseTarget('demo:ws://127.0.0.1:9000')).toEqual({ kind: 'demo', variant: 'ok', url: 'ws://127.0.0.1:9000' });
    expect(parseTarget('livekit')).toEqual({ kind: 'livekit', variant: 'ok', url: 'ws://127.0.0.1:7880' });
    expect(parseTarget('livekit:ws://127.0.0.1:7880/r1')).toEqual({ kind: 'livekit', variant: 'ok', url: 'ws://127.0.0.1:7880', room: 'r1' });

    const good = await runSuite({
      suitePath: 'scenarios/03-refund-request.yaml',
      target: 'mock',
      judge: 'mock',
      runsDir: '/tmp/eunlor-suite-good',
    });
    expect(good.report.summary.failed).toBe(0);
    expect(good.report.summary.passed).toBe(3);

    const bad = await runSuite({
      suitePath: 'scenarios/03-refund-request.yaml',
      target: 'mock:buggy-refund',
      judge: 'mock',
      runsDir: '/tmp/eunlor-suite-bad',
    });
    expect(bad.report.summary.passed).toBe(0);
    expect(bad.report.summary.failed).toBe(3);
    expect(bad.report.scenarios[0]?.calls[0]?.failure?.kind).toBe('behaviour');
    expect(bad.report.scenarios[0]?.calls[0]?.failure?.message).toMatch(/policy/i);
  });

  it('runs the full 20-scenario mock suite and writes reports', async () => {
    const result = await runSuite({
      suitePath: 'scenarios/',
      target: 'mock',
      judge: 'mock',
      runsDir: '/tmp/eunlor-suite-full',
    });
    expect(result.report.summary.scenarios).toBe(20);
    expect(result.report.summary.calls).toBeGreaterThanOrEqual(60);
    // Drops (silence, long-hold) are scored as agent failures; policy-compliant chats should pass.
    expect(result.report.summary.passed).toBeGreaterThan(50);
    expect(result.report.summary.failed).toBeGreaterThan(0);
    const { existsSync } = await import('node:fs');
    const { join } = await import('node:path');
    expect(existsSync(join(result.outDir, 'report.json'))).toBe(true);
    expect(existsSync(join(result.outDir, 'junit.xml'))).toBe(true);
    expect(existsSync(join(result.outDir, 'comment.md'))).toBe(true);
  });
});

describe('scripted persona', () => {
  it('uses listed lines', () => {
    expect(scriptedLines({ kind: 'scripted', name: 'A', lines: ['Hi'] }, 'goal')).toEqual(['Hi']);
  });
});

describe('loadScenarioSource', () => {
  it('parses a valid draft and rejects broken YAML without needing a file', () => {
    const ok = loadScenarioSource(`id: booking
name: Book a table
persona:
  kind: scripted
  name: Maya
  lines: ["Hi"]
goal: book a table
success: [ok]
policies: []
`, 'draft.yaml');
    expect(ok.id).toBe('booking');
    expect(() => loadScenarioSource('not: valid: yaml: [', 'draft.yaml')).toThrow();
    expect(() => loadScenarioSource('id: x\nname: y\n', 'draft.yaml')).toThrow(/missing|persona/i);
  });
});
