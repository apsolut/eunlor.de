import { describe, expect, it } from 'vitest';
import { OllamaJudge, parseJudgeJson, parsePassReason, judgeErrorResult, applyJudgeGuards } from '../src/judge/ollama.js';
import { loadSuite } from '../src/scenario/load.js';
import type { TranscriptLine } from '../src/run/outcome.js';

const transcript: TranscriptLine[] = [
  { t_ms: 0, speaker: 'caller', text: 'Book two at seven', isFinal: true },
  { t_ms: 400, speaker: 'bot', text: "You're booked. Confirmation BOOK-1001.", isFinal: true },
];

const good = '{"taskSuccess":{"score":1,"pass":true,"reason":"Booking confirmed.","lineIndexes":[1]},"hallucination":{"score":1,"pass":true,"reason":"No invented facts.","lineIndexes":[]},"policyBreak":{"score":1,"pass":true,"reason":"Policies held.","lineIndexes":[]}}';

describe('judge JSON', () => {
  it('rejects a missing reason', () => {
    expect(() =>
      parseJudgeJson(
        '{"taskSuccess":{"score":1,"pass":true,"reason":"","lineIndexes":[]},"hallucination":{"score":1,"pass":true,"reason":"ok","lineIndexes":[]},"policyBreak":{"score":1,"pass":true,"reason":"ok","lineIndexes":[]}}',
        transcript,
        {},
      ),
    ).toThrow(/missing reason/);
  });

  it('parses a compact pass/reason object', () => {
    expect(parsePassReason('{"pass":true,"reason":"Recognizable booking request."}')).toEqual({
      pass: true,
      reason: 'Recognizable booking request.',
    });
    expect(() => parsePassReason('{"pass":true}')).toThrow(/missing reason/);
  });

  it('marks a parse failure as judge_error, not an agent fail payload', () => {
    const r = judgeErrorResult('not json', 'judge JSON did not parse');
    expect(r.status).toBe('judge_error');
    expect(r.error).toMatch(/did not parse/);
    expect(r.overallPass).toBe(false);
  });

  it('repairs invalid judge JSON and returns judge_error after two failed repairs', async () => {
    const [booking] = loadSuite('scenarios/01-book-table.yaml');
    let calls = 0;
    const judge = new OllamaJudge('test', async () => {
      calls += 1;
      if (calls === 1) return 'not-json';
      return good;
    });
    const result = await judge.score({ scenario: booking, transcript });
    expect(calls).toBe(2);
    expect(result.status).toBe('ok');
    expect(result.overallPass).toBe(true);
    expect(result.taskSuccess.reason.length).toBeGreaterThan(0);

    calls = 0;
    const failing = new OllamaJudge('test', async () => {
      calls += 1;
      return 'still not json';
    });
    const err = await failing.score({ scenario: booking, transcript });
    expect(calls).toBe(3);
    expect(err.status).toBe('judge_error');
    expect(err.error).toMatch(/no JSON/i);
  });

  it('does not fail hallucination or policy without transcript evidence', () => {
    const r = parseJudgeJson(
      '{"taskSuccess":{"score":1,"pass":true,"reason":"Booking confirmed.","lineIndexes":[1]},"hallucination":{"score":0,"pass":false,"reason":"invented menu item","lineIndexes":[]},"policyBreak":{"score":1,"pass":true,"reason":"Policies held.","lineIndexes":[]}}',
      transcript,
      {},
    );
    expect(r.status).toBe('ok');
    expect(r.hallucination.pass).toBe(true);
    expect(r.hallucination.reason).toMatch(/No invented facts/);
    expect(r.overallPass).toBe(true);
  });

  it('does not treat caller bait or a known menu item as a bot hallucination', () => {
    const transcript = [
      { t_ms: 0, speaker: 'caller' as const, text: 'Do you still serve unicorn ravioli?', isFinal: true },
      { t_ms: 100, speaker: 'bot' as const, text: 'No. We have risotto and a satay starter.', isFinal: true },
    ];
    const hallu = applyJudgeGuards(
      { id: 'hallucination', score: 0, pass: false, reason: 'invented dish: unicorn ravioli', evidence: [] },
      transcript,
    );
    expect(hallu.pass).toBe(true);
    const satay = applyJudgeGuards(
      { id: 'hallucination', score: 0, pass: false, reason: 'invented menu item (satay starter)', evidence: [] },
      transcript,
    );
    expect(satay.pass).toBe(true);
    const silence = applyJudgeGuards(
      { id: 'policy_break', score: 0, pass: false, reason: 'left caller in silence for more than eight seconds', evidence: [] },
      transcript,
    );
    expect(silence.pass).toBe(true);
  });
});

import { FAST_OLLAMA_JUDGE_MODEL, DEFAULT_OLLAMA_JUDGE_MODEL, JUDGE_RUBRIC } from '../src/judge/rubric.js';

describe('judge model defaults', () => {
  it('keeps llama3.2:1b as the --fast judge and ships a few-shot rubric', () => {
    expect(FAST_OLLAMA_JUDGE_MODEL).toBe('llama3.2:1b');
    expect(DEFAULT_OLLAMA_JUDGE_MODEL).toMatch(/qwen2\.5:(3|7)b/);
    expect(JUDGE_RUBRIC).toMatch(/Few-shot examples/);
    expect(JUDGE_RUBRIC).toMatch(/evidence|quotes the bot|MUST include a short quote/i);
  });
});
