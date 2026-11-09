import { describe, expect, it } from 'vitest';
import { HarnessError, SetupError, type CallFailure } from '../src/run/outcome.js';
import { clampRuns, runScenario } from '../src/run/scenario-runner.js';

const instant = { sleep: async () => undefined };

describe('runScenario', () => {
  it('clamps runs to 3–5', () => {
    expect(clampRuns(1)).toBe(3);
    expect(clampRuns(3)).toBe(3);
    expect(clampRuns(5)).toBe(5);
    expect(clampRuns(9)).toBe(5);
  });

  it('computes pass rate over scored runs and flags flaky mixed results', async () => {
    let i = 0;
    const result = await runScenario(
      { id: 'book-table', name: 'Book a table' },
      async () => {
        i++;
        if (i === 2) {
          return {
            kind: 'behaviour',
            message: 'wrong restaurant',
            transcriptLines: [{ t_ms: 1200, speaker: 'bot', text: 'Booked at Luigi\'s' }],
          } satisfies CallFailure;
        }
      },
      { runs: 3, ...instant },
    );
    expect(result.scoredRuns).toBe(3);
    expect(result.passedRuns).toBe(2);
    expect(result.failedRuns).toBe(1);
    expect(result.passRate).toBeCloseTo(2 / 3);
    expect(result.flaky).toBe(true);
  });

  it('retries setup errors and excludes them from the pass rate', async () => {
    let attempts = 0;
    const result = await runScenario(
      { id: 'setup', name: 'Setup flake' },
      async () => {
        attempts++;
        if (attempts <= 2) throw new SetupError('twilio 503');
      },
      { runs: 3, retries: 2, ...instant },
    );
    expect(attempts).toBe(5); // first call: 2 failures + success, then 2 clean runs
    expect(result.calls[0]?.attempt).toBe(3);
    expect(result.calls[0]?.verdict).toBe('passed');
    expect(result.setupErrors).toBe(0);
    expect(result.passRate).toBe(1);
    expect(result.flaky).toBe(false);
  });

  it('records a setup_error after retries are exhausted, not scored', async () => {
    const result = await runScenario(
      { id: 'down', name: 'Always down' },
      async () => {
        throw new SetupError('no audio socket');
      },
      { runs: 3, retries: 2, ...instant },
    );
    expect(result.calls.every((c) => c.verdict === 'setup_error')).toBe(true);
    expect(result.calls[0]?.attempt).toBe(3);
    expect(result.scoredRuns).toBe(0);
    expect(result.passRate).toBeNull();
    expect(result.flaky).toBe(false);
  });

  it('treats harness crashes as separate, unscored errors', async () => {
    const result = await runScenario(
      { id: 'boom', name: 'Harness boom' },
      async () => {
        throw new HarnessError('null ref in recorder');
      },
      { runs: 3, ...instant },
    );
    expect(result.harnessErrors).toBe(3);
    expect(result.scoredRuns).toBe(0);
    expect(result.passRate).toBeNull();
    expect(result.calls[0]?.failure?.kind).toBe('harness');
  });
});
