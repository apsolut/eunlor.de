import { randomUUID } from 'node:crypto';
import {
  type CallFailure,
  type CallOutcome,
  failureFromError,
  isScoredAgainstAgent,
  SetupError,
  verdictFromFailure,
} from './outcome.js';
import { retrySetup } from './retry.js';

export interface ScenarioSpec {
  id: string;
  name: string;
  /** Number of scored attempts to run. Clamped to 3–5. */
  runs?: number;
}

export type CallExecutor = (ctx: {
  scenario: ScenarioSpec;
  runIndex: number;
  callId: string;
}) => Promise<CallFailure | void>;

export interface ScenarioRunOptions {
  /** Default 3. */
  runs?: number;
  retries?: number;
  initialBackoffMs?: number;
  now?: () => Date;
  newCallId?: () => string;
  sleep?: (ms: number) => Promise<void>;
}

export interface ScenarioResult {
  scenarioId: string;
  name: string;
  runsRequested: number;
  calls: CallOutcome[];
  /** passed / (passed + failed). Setup and harness rows are excluded. */
  passRate: number | null;
  scoredRuns: number;
  passedRuns: number;
  failedRuns: number;
  setupErrors: number;
  harnessErrors: number;
  /** True when some scored runs passed and some failed. */
  flaky: boolean;
}

export async function runScenario(
  scenario: ScenarioSpec,
  execute: CallExecutor,
  opts: ScenarioRunOptions = {},
): Promise<ScenarioResult> {
  const runsRequested = clampRuns(opts.runs ?? scenario.runs ?? 3);
  const now = opts.now ?? (() => new Date());
  const newCallId = opts.newCallId ?? (() => randomUUID());
  const calls: CallOutcome[] = [];

  for (let runIndex = 1; runIndex <= runsRequested; runIndex++) {
    const started = now();
    const callId = newCallId();
    let attempts = 1;
    let failure: CallFailure | undefined;
    try {
      const retried = await retrySetup(
        async () => {
          const result = await execute({ scenario, runIndex, callId });
          return result;
        },
        {
          retries: opts.retries ?? 2,
          initialBackoffMs: opts.initialBackoffMs ?? 200,
          sleep: opts.sleep,
        },
      );
      attempts = retried.attempts;
      failure = retried.value ?? undefined;
    } catch (err) {
      failure = err instanceof SetupError ? failureFromError(err) : failureFromError(err);
      if (err instanceof SetupError) {
        attempts = (opts.retries ?? 2) + 1;
      }
    }
    const ended = now();
    calls.push({
      callId,
      scenarioId: scenario.id,
      runIndex,
      attempt: attempts,
      startedAt: started.toISOString(),
      endedAt: ended.toISOString(),
      durationMs: Math.max(0, ended.getTime() - started.getTime()),
      verdict: verdictFromFailure(failure),
      failure,
    });
  }

  return summariseScenario(scenario, runsRequested, calls);
}

export function summariseScenario(
  scenario: Pick<ScenarioSpec, 'id' | 'name'>,
  runsRequested: number,
  calls: CallOutcome[],
): ScenarioResult {
  const scored = calls.filter(isScoredAgainstAgent);
  const passedRuns = scored.filter((c) => c.verdict === 'passed').length;
  const failedRuns = scored.filter((c) => c.verdict === 'failed').length;
  const setupErrors = calls.filter((c) => c.verdict === 'setup_error').length;
  const harnessErrors = calls.filter((c) => c.verdict === 'harness_error').length;
  const scoredRuns = scored.length;
  const passRate = scoredRuns === 0 ? null : passedRuns / scoredRuns;
  const flaky = passedRuns > 0 && failedRuns > 0;
  return {
    scenarioId: scenario.id,
    name: scenario.name,
    runsRequested,
    calls,
    passRate,
    scoredRuns,
    passedRuns,
    failedRuns,
    setupErrors,
    harnessErrors,
    flaky,
  };
}

export function clampRuns(n: number): number {
  if (!Number.isFinite(n)) return 3;
  return Math.min(5, Math.max(3, Math.round(n)));
}
