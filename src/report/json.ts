import { writeFileSync } from 'node:fs';
import type { SuiteReport } from './types.js';

export function reportToJson(report: SuiteReport): string {
  return `${JSON.stringify(report, null, 2)}\n`;
}

export function writeJsonReport(report: SuiteReport, path: string): void {
  writeFileSync(path, reportToJson(report));
}
