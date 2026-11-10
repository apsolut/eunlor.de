import { writeFileSync } from 'node:fs';
import type { CallOutcome } from '../run/outcome.js';
import type { SuiteReport } from './types.js';

export function reportToJunit(report: SuiteReport): string {
  const tests = report.summary.calls;
  const failures = report.summary.failed;
  const errors = report.summary.setupErrors + report.summary.harnessErrors + (report.summary.judgeErrors ?? 0);
  const suites = report.scenarios
    .map((s) => {
      const cases = s.calls.map((c) => testCaseXml(s.name, c)).join('\n');
      return `  <testsuite name="${esc(s.scenarioId)}" tests="${s.calls.length}" failures="${s.failedRuns}" errors="${s.setupErrors + s.harnessErrors + s.judgeErrors}" time="${totalSeconds(s.calls)}">\n${cases}\n  </testsuite>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuites name="eunlor" tests="${tests}" failures="${failures}" errors="${errors}">\n${suites}\n</testsuites>\n`;
}

export function writeJunitReport(report: SuiteReport, path: string): void {
  writeFileSync(path, reportToJunit(report));
}

function testCaseXml(scenarioName: string, call: CallOutcome): string {
  const name = `${scenarioName} run ${call.runIndex}`;
  const time = (call.durationMs / 1000).toFixed(3);
  const open = `    <testcase classname="${esc(call.scenarioId)}" name="${esc(name)}" time="${time}"`;
  if (call.verdict === 'passed' || !call.failure) {
    return `${open} />`;
  }
  const body =
    call.failure.kind === 'setup' || call.failure.kind === 'harness' || call.failure.kind === 'judge'
      ? `      <error type="${esc(call.failure.kind)}" message="${esc(call.failure.message)}">${esc(errorBody(call))}</error>`
      : `      <failure type="${esc(call.failure.kind)}" message="${esc(call.failure.message)}">${esc(errorBody(call))}</failure>`;
  return `${open}>\n${body}\n    </testcase>`;
}

function errorBody(call: CallOutcome): string {
  const f = call.failure;
  if (!f) return '';
  const lines = [`kind=${f.kind}`, f.message];
  if (f.dropAtMs !== undefined) lines.push(`dropAtMs=${f.dropAtMs}`);
  if (f.transcriptLines?.length) {
    lines.push('transcript:');
    for (const line of f.transcriptLines) {
      lines.push(`  [${line.t_ms}ms ${line.speaker}] ${line.text}`);
    }
  }
  return lines.join('\n');
}

function totalSeconds(calls: CallOutcome[]): string {
  return (calls.reduce((n, c) => n + c.durationMs, 0) / 1000).toFixed(3);
}

function esc(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}
