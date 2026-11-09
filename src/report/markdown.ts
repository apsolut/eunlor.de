import { writeFileSync } from 'node:fs';
import type { CallOutcome } from '../run/outcome.js';
import type { SuiteReport } from './types.js';

export function reportToMarkdown(report: SuiteReport): string {
  const s = report.summary;
  const pass = fmtRate(s.passRate);
  const lines = [
    `# Eunlor scorecard`,
    '',
    `Generated ${s.generatedAt}.`,
    '',
    `**${s.passed} passed**, ${s.failed} failed, ${s.setupErrors} setup errors, ${s.harnessErrors} harness errors (${s.calls} calls across ${s.scenarios} scenarios). Scored pass rate: **${pass}**. Flaky scenarios: ${s.flakyScenarios}.`,
    '',
    '## Scenarios',
    '',
    '| Scenario | Pass rate | Flaky | Passed | Failed | Setup | Harness |',
    '|---|---:|---|---:|---:|---:|---:|',
  ];
  for (const sc of report.scenarios) {
    lines.push(
      `| ${sc.name} | ${fmtRate(sc.passRate)} | ${sc.flaky ? 'yes' : 'no'} | ${sc.passedRuns} | ${sc.failedRuns} | ${sc.setupErrors} | ${sc.harnessErrors} |`,
    );
  }
  lines.push('', '## Calls', '');
  lines.push('| Scenario | Run | Verdict | Detail |');
  lines.push('|---|---:|---|---|');
  for (const sc of report.scenarios) {
    for (const call of sc.calls) {
      lines.push(`| ${sc.name} | ${call.runIndex} | ${call.verdict} | ${callDetail(call)} |`);
    }
  }
  lines.push('');
  return lines.join('\n');
}

export function writeMarkdownReport(report: SuiteReport, path: string): void {
  writeFileSync(path, reportToMarkdown(report));
}

function callDetail(call: CallOutcome): string {
  if (!call.failure) return 'ok';
  const bits = [call.failure.kind, escapeCell(call.failure.message)];
  if (call.failure.dropAtMs !== undefined) bits.push(`drop at ${call.failure.dropAtMs}ms`);
  if (call.failure.transcriptLines?.length) {
    const quoted = call.failure.transcriptLines
      .map((l) => `${l.speaker}: ${escapeCell(l.text)}`)
      .join('; ');
    bits.push(quoted);
  }
  return bits.join(' — ');
}

function fmtRate(rate: number | null): string {
  if (rate === null) return 'n/a';
  return `${Math.round(rate * 1000) / 10}%`;
}

function escapeCell(text: string): string {
  return text.replaceAll('|', '\\|').replaceAll('\n', ' ');
}
