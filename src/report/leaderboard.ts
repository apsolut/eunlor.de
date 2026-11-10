import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fmtBerlin } from '../dashboard/format.js';
import type { SuiteReport } from './types.js';

export interface LeaderboardRun {
  path: string;
  generatedAt: string;
  target: string;
  label?: string;
  passRate: number | null;
  scored: number;
  passed: number;
  failed: number;
  ttfwP50: number | null;
  ttfwP95: number | null;
  bargeInP50: number | null;
  costUsd: number | null;
}

export interface LeaderboardTarget {
  target: string;
  runs: LeaderboardRun[];
  latest: LeaderboardRun;
  /** Mock / in-process rows, excluded from "top pass rate" unless shown as reference. */
  reference?: boolean;
}

export interface Leaderboard {
  generatedAt: string;
  targets: LeaderboardTarget[];
}

export interface BuildLeaderboardOptions {
  includeReference?: boolean;
}

export function isReferenceTarget(name: string): boolean {
  return /^(mock)\b/i.test(name.trim());
}

function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx] ?? null;
}

function costOf(report: SuiteReport): number | null {
  const summary = report.summary as SuiteSummaryWithCost;
  if (typeof summary.costUsd === 'number') return summary.costUsd;
  const calls = report.scenarios.flatMap((s) => s.calls);
  const costs = calls
    .map((c) => (c as { costUsd?: number }).costUsd)
    .filter((n): n is number => typeof n === 'number');
  if (!costs.length) return 0;
  return costs.reduce((a, b) => a + b, 0);
}

interface SuiteSummaryWithCost {
  costUsd?: number;
}

export function metricsFromReport(report: SuiteReport, path: string): LeaderboardRun {
  const calls = report.scenarios.flatMap((s) => s.calls);
  const scored = calls.filter((c) => c.verdict === 'passed' || c.verdict === 'failed');
  const ttfw = scored.map((c) => c.latency?.ttfwMs).filter((n): n is number => typeof n === 'number');
  const barge = scored.map((c) => c.latency?.bargeInMs).filter((n): n is number => typeof n === 'number');
  return {
    path,
    generatedAt: report.summary.generatedAt,
    target: report.summary.target?.trim() || 'mock',
    label: report.summary.label,
    passRate: report.summary.passRate,
    scored: report.summary.scored,
    passed: report.summary.passed,
    failed: report.summary.failed,
    ttfwP50: percentile(ttfw, 50),
    ttfwP95: percentile(ttfw, 95),
    bargeInP50: percentile(barge, 50),
    costUsd: costOf(report),
  };
}

export function collectReports(roots: string[]): LeaderboardRun[] {
  const files: string[] = [];
  const walk = (dir: string): void => {
    let entries: string[] = [];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of entries) {
      if (name === 'node_modules' || name === '.git' || name === 'dist') continue;
      const full = join(dir, name);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (st.isDirectory()) walk(full);
      else if (name === 'report.json') files.push(full);
    }
  };
  for (const root of roots) walk(root);
  const runs: LeaderboardRun[] = [];
  for (const file of files) {
    try {
      const report = JSON.parse(readFileSync(file, 'utf8')) as SuiteReport;
      if (!report?.summary || !Array.isArray(report.scenarios)) continue;
      runs.push(metricsFromReport(report, file));
    } catch {
      /* skip unreadable reports */
    }
  }
  return runs.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
}

export function buildLeaderboard(
  runs: LeaderboardRun[],
  generatedAt = new Date().toISOString(),
  opts: BuildLeaderboardOptions = {},
): Leaderboard {
  const includeReference = opts.includeReference !== false;
  const byTarget = new Map<string, LeaderboardRun[]>();
  for (const run of runs) {
    const list = byTarget.get(run.target) ?? [];
    list.push(run);
    byTarget.set(run.target, list);
  }
  let targets: LeaderboardTarget[] = [...byTarget.entries()].map(([target, list]) => {
    const sorted = [...list].sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
    return { target, runs: sorted, latest: sorted[0]!, reference: isReferenceTarget(target) };
  });
  if (!includeReference) targets = targets.filter((t) => !t.reference);
  targets.sort((a, b) => {
    if (Boolean(a.reference) !== Boolean(b.reference)) return a.reference ? 1 : -1;
    const ar = a.latest.passRate ?? -1;
    const br = b.latest.passRate ?? -1;
    return br - ar || a.target.localeCompare(b.target);
  });
  return { generatedAt, targets };
}

function fmtRate(n: number | null): string {
  if (n === null) return '—';
  return `${Math.round(n * 1000) / 10}%`;
}

function fmtMs(n: number | null): string {
  if (n === null) return '—';
  return `${Math.round(n)}\u00a0ms`;
}

function fmtCost(n: number | null): string {
  if (n === null) return '—';
  if (n === 0) return '$0';
  return `$${n.toFixed(2)}`;
}

function esc(s: string): string {
  return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function renderLeaderboardHtml(board: Leaderboard, opts: { cwd?: string; baseDir?: string } = {}): string {
  const cwd = opts.cwd ?? process.cwd();
  const baseDir = opts.baseDir ?? cwd;
  const rows = board.targets
    .map((t) => {
      const r = t.latest;
      const rel = relative(cwd, r.path);
      const href = relative(baseDir, r.path).split(String.fromCharCode(92)).join('/');
      const targetCell = `${esc(t.target)}${t.reference ? ' <span class="muted">reference</span>' : ''}`;
      const rateCell = `<span class="rate">${esc(fmtRate(r.passRate))}</span> <span class="muted">${r.passed}/${r.scored}</span>`;
      const bargeCell = r.bargeInP50 == null
        ? '<span title="no barge-ins recorded" aria-label="no barge-ins recorded">—</span>'
        : esc(fmtMs(r.bargeInP50));
      return `<tr class="${t.reference ? 'reference' : ''}">
        <td data-label="Target"><span class="cell">${targetCell}</span></td>
        <td data-label="Pack"><span class="cell">${esc(r.label ?? 'Suite')}</span></td>
        <td class="num" data-label="Pass rate"><span class="cell">${rateCell}</span></td>
        <td class="num" data-label="TTFW p50"><span class="cell">${esc(fmtMs(r.ttfwP50))}</span></td>
        <td class="num" data-label="TTFW p95"><span class="cell">${esc(fmtMs(r.ttfwP95))}</span></td>
        <td class="num" data-label="Barge-in p50"><span class="cell">${bargeCell}</span></td>
        <td class="num" data-label="Cost"><span class="cell">${esc(fmtCost(r.costUsd))}</span></td>
        <td class="num" data-label="When"><span class="cell">${esc(fmtBerlin(r.generatedAt) || r.generatedAt)}</span></td>
        <td data-label="Report"><span class="cell"><a class="report-link" href="${esc(href)}" title="${esc(rel)}">Report</a></span></td>
      </tr>`;
    })
    .join('\n');

  const historyTargets = board.targets.filter((t) => t.runs.length >= 2);
  const history = historyTargets
    .map((t) => {
      const items = t.runs
        .slice(0, 8)
        .map(
          (r) =>
            `<li><span class="mono">${esc(fmtBerlin(r.generatedAt) || r.generatedAt)}</span> · ${esc(fmtRate(r.passRate))} · TTFW ${esc(fmtMs(r.ttfwP50))}</li>`,
        )
        .join('');
      return `<article class="panel"><div class="panel-hd"><h2>${esc(t.target)}</h2><span class="kicker">${t.runs.length} run${t.runs.length === 1 ? '' : 's'}</span></div><ul class="history">${items}</ul></article>`;
    })
    .join('\n');

  const ranked = board.targets.filter((t) => !t.reference);
  const top = ranked[0]?.latest;
  const scoredCalls = ranked.reduce((n, t) => n + t.latest.scored, 0);
  const medianTtfw = (() => {
    const vals = ranked.map((t) => t.latest.ttfwP50).filter((n): n is number => n != null).sort((a, b) => a - b);
    if (!vals.length) return null;
    return vals[Math.floor((vals.length - 1) / 2)] ?? null;
  })();
  const empty = !board.targets.length
    ? '<p class="lede">No suite reports found. Run <code>eunlor run --suite scenarios/ --target mock</code> or <code>eunlor seed-demo</code>, then regenerate.</p>'
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width, initial-scale=1"/>
  <title>Eunlor leaderboard</title>
  <link rel="preconnect" href="https://fonts.googleapis.com"/>
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin/>
  <link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500&display=swap" rel="stylesheet"/>
  <style>
    :root {
      --color-canvas: #08090a;
      --color-heading: #f7f8f8;
      --color-body: #d0d6e0;
      --color-muted: #8a8f98;
      --color-panel-edge: #262727;
      --color-rule: #23252a;
      --color-panel: #0f1011;
      --color-soft-wash: #141516;
      --color-proof-lime: #e4f222;
      --color-fail: #da5c2b;
      --font: "Inter", "SF Pro Display", -apple-system, system-ui, sans-serif;
      --mono: "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, monospace;
    }
    * { box-sizing: border-box; }
    html, body { margin: 0; background: var(--color-canvas); color: var(--color-heading); font-family: var(--font); }
    body { min-height: 100vh; font-size: 15px; line-height: 1.6; letter-spacing: -0.011em; }
    .stage { padding: 48px 46px 80px; max-width: 1200px; margin: 0 auto; }
    .kicker { font-family: var(--mono); font-size: 12px; text-transform: uppercase; color: var(--color-muted); margin: 0 0 8px; letter-spacing: 0.08em; }
    h1 { font-size: 32px; line-height: 1.125; letter-spacing: -0.022em; font-weight: 510; margin: 0 0 8px; }
    h2 { font-size: 15px; font-weight: 510; margin: 0; }
    .lede { color: var(--color-muted); max-width: 42rem; margin: 0 0 32px; }
    .panel { background: var(--color-panel); border: 0.5px solid var(--color-panel-edge); border-radius: 12px; overflow: hidden; margin-top: 24px; }
    .panel-hd { display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; border-bottom: 0.5px solid var(--color-rule); }
    table { width: 100%; border-collapse: collapse; }
    th { text-align: left; font-family: var(--mono); font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--color-muted); font-weight: 400; padding: 8px 16px; border-bottom: 0.5px solid var(--color-rule); }
    td { padding: 14px 16px; border-bottom: 0.5px solid #1c1d1e; color: var(--color-body); font-size: 14px; }
    tr:last-child td { border-bottom: 0; }
    tr:hover td { background: var(--color-soft-wash); }
    .muted { color: var(--color-muted); font-size: 12px; }
    .mono { font-family: var(--mono); font-size: 12px; }
    .hero-kpis { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 0 0 24px; width: 100%; }
    .kpi { display: flex; flex-direction: column; gap: 6px; background: var(--color-panel); color: var(--color-heading); border: 0.5px solid var(--color-panel-edge); border-radius: 12px; padding: 16px 20px; min-width: 0; }
    th.num, td.num { font-variant-numeric: tabular-nums; white-space: nowrap; min-width: 7.5rem; }
    td.num { color: var(--color-heading); font-family: var(--mono); font-size: 13px; font-weight: 400; }
    td.num .rate { font-family: Inter, "IBM Plex Sans", ui-sans-serif, system-ui, sans-serif; font-weight: 600; font-variant-numeric: tabular-nums; font-size: 13.5px; letter-spacing: -0.01em; }
    td.num .muted { font-weight: 400; }
    a.report-link { color: var(--color-heading); text-decoration: underline; text-underline-offset: 3px; }
    a.report-link:hover { color: var(--color-proof-lime); }
    tr.reference td { color: var(--color-muted); }
    .kpi .label { font-family: var(--mono); font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--color-muted); }
    .kpi .value { font-size: 24px; font-weight: 510; letter-spacing: -0.022em; }
    .kpi .hint { font-size: 12.5px; color: var(--color-muted); }
    .kpi.proof { background: var(--color-proof-lime); color: #08090a; border-color: transparent; }
    .kpi.proof .label, .kpi.proof .hint { color: rgba(8,9,10,0.72); }
    .history { list-style: none; margin: 0; padding: 16px 24px 20px; display: flex; flex-direction: column; gap: 8px; color: var(--color-body); font-size: 13.5px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    code { font-family: var(--mono); font-size: 12px; background: var(--color-soft-wash); padding: 2px 6px; border-radius: 4px; }
    @media (max-width: 900px) {
      .stage { padding: 24px 16px 48px; }
      .hero-kpis { grid-template-columns: 1fr 1fr; }
      .grid { grid-template-columns: 1fr; }
      table thead { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
      table, tbody, tr { display: block; width: 100%; }
      tr { padding: 14px 16px; border-bottom: 0.5px solid #1c1d1e; }
      td {
        display: grid;
        grid-template-columns: auto minmax(0, 1fr);
        column-gap: 12px;
        align-items: start;
        width: 100%;
        padding: 4px 0;
        border: 0;
        min-width: 0;
        white-space: normal;
      }
      th.num, td.num { min-width: 0; white-space: normal; }
      td::before {
        content: attr(data-label);
        font-family: var(--mono);
        font-size: 11px;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: var(--color-muted);
        justify-self: start;
        text-align: left;
      }
      td > .cell {
        justify-self: end;
        text-align: right;
        min-width: 0;
        overflow-wrap: break-word;
      }
      td.num > .cell { white-space: nowrap; }
    }
  </style>
</head>
<body>
  <main class="stage">
    <p class="kicker">Eunlor · static scorecard</p>
    <h1>Leaderboard</h1>
    <p class="lede">Latest scored suite for each target, built ${esc(fmtBerlin(board.generatedAt) || 'just now')} Europe/Berlin. Time-to-first-word and barge-in are percentiles across scored calls. Local and mock runs cost $0.</p>
    <div class="hero-kpis">
      ${top ? `<div class="kpi proof"><span class="label">Top pass rate</span><span class="value">${esc(fmtRate(top.passRate))}</span><span class="hint">${esc(top.target)}</span></div>` : '<div class="kpi proof"><span class="label">Top pass rate</span><span class="value">—</span></div>'}
      <div class="kpi"><span class="label">Targets</span><span class="value">${ranked.length}</span></div>
      <div class="kpi"><span class="label">Calls scored</span><span class="value">${scoredCalls}</span></div>
      <div class="kpi"><span class="label">Median TTFW</span><span class="value">${esc(fmtMs(medianTtfw))}</span></div>
    </div>
    ${empty}
    ${board.targets.length ? `<section class="panel"><div class="panel-hd"><h2>Latest by target</h2><span class="kicker">GitHub Pages ready</span></div>
    <table><thead><tr><th>Target</th><th>Pack</th><th class="num">Pass rate</th><th class="num">TTFW p50</th><th class="num">TTFW p95</th><th class="num">Barge-in p50</th><th class="num">Cost</th><th class="num">When</th><th>Report</th></tr></thead><tbody>
    ${rows}
    </tbody></table></section>
    ${historyTargets.length ? `<h2 style="margin:32px 0 0">Recent runs</h2><div class="grid">${history}</div>` : ''}` : ''}
  </main>
</body>
</html>
`;
}

export function writeLeaderboard(opts: { roots: string[]; outFile: string; cwd?: string; includeReference?: boolean }): Leaderboard {
  const board = buildLeaderboard(collectReports(opts.roots), new Date().toISOString(), {
    includeReference: opts.includeReference,
  });
  mkdirSync(dirname(opts.outFile), { recursive: true });
  writeFileSync(opts.outFile, renderLeaderboardHtml(board, { cwd: opts.cwd, baseDir: dirname(opts.outFile) }));
  return board;
}
