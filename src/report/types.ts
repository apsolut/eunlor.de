import type { ScenarioResult } from '../run/scenario-runner.js';

export interface SuiteSummary {
  generatedAt: string;
  scenarios: number;
  calls: number;
  passed: number;
  failed: number;
  setupErrors: number;
  harnessErrors: number;
  judgeErrors: number;
  scored: number;
  /** Overall scored pass rate, or null if nothing was scored. */
  passRate: number | null;
  flakyScenarios: number;
  /** Product name for this suite, e.g. "Core 20". */
  label?: string;
  /** Target the suite was run against, e.g. "Harbour Leaf". */
  target?: string;
  /** Where the calls came from: in-process mock, the local demo agent, or a real target. */
  origin?: 'mock' | 'demo-agent' | 'live';
}

export interface SuiteReport {
  summary: SuiteSummary;
  scenarios: ScenarioResult[];
}

export function buildSuiteReport(scenarios: ScenarioResult[], generatedAt = new Date().toISOString(), meta?: { label?: string; target?: string; origin?: SuiteSummary['origin'] }): SuiteReport {
  const calls = scenarios.flatMap((s) => s.calls);
  const passed = calls.filter((c) => c.verdict === 'passed').length;
  const failed = calls.filter((c) => c.verdict === 'failed' || (c.verdict as string) === 'drop').length;
  const setupErrors = calls.filter((c) => c.verdict === 'setup_error').length;
  const harnessErrors = calls.filter((c) => c.verdict === 'harness_error').length;
  const judgeErrors = calls.filter((c) => c.verdict === 'judge_error').length;
  const scored = passed + failed;
  return {
    summary: {
      generatedAt,
      scenarios: scenarios.length,
      calls: calls.length,
      passed,
      failed,
      setupErrors,
      harnessErrors,
      judgeErrors,
      scored,
      passRate: scored === 0 ? null : passed / scored,
      flakyScenarios: scenarios.filter((s) => s.flaky).length,
      label: meta?.label,
      target: meta?.target,
      origin: meta?.origin,
    },
    scenarios,
  };
}
