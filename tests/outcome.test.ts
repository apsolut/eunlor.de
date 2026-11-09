import { describe, expect, it } from 'vitest';
import {
  failureFromError,
  HarnessError,
  isScoredAgainstAgent,
  SetupError,
  verdictFromFailure,
  type CallOutcome,
} from '../src/run/outcome.js';

function outcome(verdict: CallOutcome['verdict']): CallOutcome {
  return {
    callId: 'c',
    scenarioId: 's',
    runIndex: 1,
    attempt: 1,
    startedAt: '2026-11-09T00:00:00.000Z',
    endedAt: '2026-11-09T00:00:01.000Z',
    durationMs: 1000,
    verdict,
  };
}

describe('CallOutcome taxonomy', () => {
  it('scores only passed and failed against the agent', () => {
    expect(isScoredAgainstAgent(outcome('passed'))).toBe(true);
    expect(isScoredAgainstAgent(outcome('failed'))).toBe(true);
    expect(isScoredAgainstAgent(outcome('setup_error'))).toBe(false);
    expect(isScoredAgainstAgent(outcome('harness_error'))).toBe(false);
  });

  it('maps failure kinds to verdicts', () => {
    expect(verdictFromFailure(undefined)).toBe('passed');
    expect(verdictFromFailure({ kind: 'setup', message: 'no ws' })).toBe('setup_error');
    expect(verdictFromFailure({ kind: 'harness', message: 'boom' })).toBe('harness_error');
    expect(verdictFromFailure({ kind: 'drop', message: 'silence', dropAtMs: 8120 })).toBe('failed');
    expect(
      verdictFromFailure({
        kind: 'behaviour',
        message: 'hallucinated price',
        transcriptLines: [{ t_ms: 400, speaker: 'bot', text: 'That will be $9' }],
      }),
    ).toBe('failed');
  });

  it('classifies thrown errors, defaulting unknown errors to harness', () => {
    expect(failureFromError(new SetupError('dial failed'))).toEqual({
      kind: 'setup',
      message: 'dial failed',
    });
    expect(failureFromError(new HarnessError('assert blew up'))).toEqual({
      kind: 'harness',
      message: 'assert blew up',
    });
    expect(failureFromError(new Error('unexpected'))).toEqual({
      kind: 'harness',
      message: 'unexpected',
    });
  });
});
