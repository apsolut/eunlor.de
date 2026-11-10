import type { SuiteReport } from './types.js';

export interface ScenarioBaseline {
  passRate: number;
}

export interface Baseline {
  scenarios: Record<string, ScenarioBaseline>;
}

export interface GateFailure {
  scenarioId: string;
  reason: string;
}

export interface GateResult {
  passed: boolean;
  failures: GateFailure[];
}

/**
 * Compare a new scorecard to a committed baseline.
 * Fails on a scored pass-rate regression, a new failure on a previously
 * fully-passing scenario, or any harness crash.
 */
export function gateAgainstBaseline(
  report: SuiteReport,
  baseline: Baseline,
  opts: { epsilon?: number } = {},
): GateResult {
  const epsilon = opts.epsilon ?? 1e-9;
  const failures: GateFailure[] = [];

  if (report.summary.harnessErrors > 0) {
    failures.push({
      scenarioId: '*',
      reason: `harness crashed on ${report.summary.harnessErrors} call(s)`,
    });
  }
  if ((report.summary.judgeErrors ?? 0) > 0) {
    failures.push({
      scenarioId: '*',
      reason: `judge error on ${report.summary.judgeErrors} call(s)`,
    });
  }

  for (const scenario of report.scenarios) {
    const prev = baseline.scenarios[scenario.scenarioId];
    if (!prev) continue;
    if (scenario.passRate === null) continue;
    if (scenario.passRate + epsilon < prev.passRate) {
      failures.push({
        scenarioId: scenario.scenarioId,
        reason: `pass rate ${fmt(scenario.passRate)} is below baseline ${fmt(prev.passRate)}`,
      });
    } else if (prev.passRate >= 1 - epsilon && scenario.failedRuns > 0) {
      failures.push({
        scenarioId: scenario.scenarioId,
        reason: `new failure on a previously passing scenario (${scenario.failedRuns} failed run(s))`,
      });
    }
  }

  return { passed: failures.length === 0, failures };
}

function fmt(n: number): string {
  return `${Math.round(n * 1000) / 10}%`;
}
