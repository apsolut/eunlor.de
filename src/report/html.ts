import { writeFileSync } from 'node:fs';
import { reportToMarkdown } from './markdown.js';
import type { SuiteReport } from './types.js';

/** Minimal static HTML scorecard, for later dashboard polish. */
export function reportToHtml(report: SuiteReport): string {
  const body = escapeHtml(reportToMarkdown(report));
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <title>Eunlor scorecard</title>
  <style>
    body { font-family: ui-sans-serif, system-ui, sans-serif; max-width: 880px; margin: 2rem auto; padding: 0 1rem; }
    pre { white-space: pre-wrap; }
  </style>
</head>
<body>
  <pre>${body}</pre>
</body>
</html>
`;
}

export function writeHtmlReport(report: SuiteReport, path: string): void {
  writeFileSync(path, reportToHtml(report));
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}
