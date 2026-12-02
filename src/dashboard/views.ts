import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SuiteReport } from '../report/types.js';
import type { Baseline } from '../report/gate.js';
import type { CallOutcome } from '../run/outcome.js';
import type { ScenarioResult } from '../run/scenario-runner.js';
import type { CallView, RunListItem } from './data.js';
import { suiteLatency, topFailures, suiteTitle } from './data.js';
import { esc, fmtMs, fmtRate, td } from './html.js';
import { fmtBerlin, plural, sparkline, fmtPp } from './format.js';

export function statusBadge(r: { passRate: number | null; failed: number; status?: string }): string {
  if (r.status === 'judge_error') return `<span class="badge harness">judge error</span>`;
  if (r.failed > 0 || (r.passRate !== null && r.passRate < 1)) {
    return `<span class="badge fail">${r.failed ? `${r.failed} failed` : 'failed'}</span>`;
  }
  if (r.passRate === null) return `<span class="badge">no score</span>`;
  return `<span class="badge pass">clean</span>`;
}

export function originBadge(origin: 'demo' | 'mock' | 'demo-agent' | undefined): string {
  if (origin === 'demo') return ' <span class="badge setup" title="Sample data from eunlor seed-demo, not a real call">demo data</span>';
  if (origin === 'mock') return ' <span class="badge setup" title="Run against the in-process mock agent">mock</span>';
  if (origin === 'demo-agent') return ' <span class="badge setup" title="Run against the local Harbour Leaf demo agent">demo agent</span>';
  return '';
}

export function loadBaseline(cwd = process.cwd()): Baseline | undefined {
  const path = join(cwd, 'baselines', 'mock-suite.json');
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as Baseline;
  } catch {
    return undefined;
  }
}

export function baselineDelta(report: SuiteReport, baseline?: Baseline): { pp: number | null; label: string } {
  if (!baseline || report.summary.passRate === null) return { pp: null, label: 'no baseline file' };
  const rates = Object.values(baseline.scenarios).map((s) => s.passRate);
  const prev =
    rates.length === 0 ? null : rates.reduce((a, b) => a + b, 0) / rates.length;
  if (prev === null) return { pp: null, label: 'baseline has no rates' };
  const pp = (report.summary.passRate - prev) * 100;
  if (Math.abs(pp) < 0.05) return { pp: 0, label: 'on baseline' };
  const sign = pp > 0 ? '+' : '';
  return { pp, label: `${sign}${pp.toFixed(1)} pp vs baseline` };
}

function prettySuiteTitle(id: string, report: { summary: { label?: string; target?: string; scenarios: number; generatedAt?: string } }): string {
  return suiteTitle(id, report);
}

export function renderSuiteBody(id: string, report: SuiteReport, filter: 'all' | 'failed' | 'flaky'): string {
  const { ttfw, bargeIn } = suiteLatency(report);
  const failures = topFailures(report);
  const proof = (report.summary.passRate ?? 0) >= 0.8;
  const baseline = loadBaseline();
  const delta = baselineDelta(report, baseline);
  const kpis = `
      <div class="kpi-row">
        <article class="kpi${proof ? ' proof' : ''}">
          <p class="label">Pass rate</p>
          <p class="value">${esc(fmtRate(report.summary.passRate))}</p>
          <p class="hint">${report.summary.passed}/${report.summary.scored} scored · ${report.summary.failed} failed${report.summary.judgeErrors ? ` · ${plural(report.summary.judgeErrors, 'judge error')}` : ''}</p>
        </article>
        <article class="kpi">
          <p class="label">Top failure</p>
          <p class="value">${esc(failures[0]?.name ?? '—')}</p>
          <p class="hint">${failures[0] ? `${failures[0].count} failed runs` : 'No scored failures'}</p>
        </article>
        <article class="kpi">
          <p class="label">p50 agent TTFW</p>
          <p class="value">${esc(fmtMs(ttfw.p50))}</p>
          <p class="hint">p95 ${esc(fmtMs(ttfw.p95))}${bargeIn.p50 == null ? ' · no barge-ins recorded' : ` · barge-in p50 ${esc(fmtMs(bargeIn.p50))}`}</p>
        </article>
        <article class="kpi">
          <p class="label">Baseline Δ</p>
          <p class="value">${delta.pp === null ? '—' : esc(fmtPp(delta.pp))}</p>
          <p class="hint">$0 local · ${esc(delta.label)}</p>
        </article>
      </div>`;

  const shown = report.scenarios.filter((s) => {
    if (filter === 'failed') return s.failedRuns > 0 || s.judgeErrors > 0 || s.harnessErrors > 0;
    if (filter === 'flaky') return s.flaky;
    return true;
  });

  const groups = shown.map((s) => scenarioGroup(id, s)).join('');
  const filters = `
    <div class="filters">
      ${filterLink(id, 'all', filter)} ${filterLink(id, 'failed', filter)} ${filterLink(id, 'flaky', filter)}
      <span class="kicker">${shown.length} of ${plural(report.scenarios.length, 'scenario')}</span>
    </div>`;

  return `
          <p class="kicker">Suite scorecard</p>
          <h1>${esc(prettySuiteTitle(id, report))}</h1>
          <p class="lede">Generated ${esc(fmtBerlin(report.summary.generatedAt) || 'at an unknown time')}. ${plural(report.summary.calls, 'call')} across ${plural(report.summary.scenarios, 'scenario')}.</p>
          ${kpis}
          ${filters}
          <section class="stack">${groups || '<div class="empty">No scenarios match this filter.</div>'}</section>`;
}

function filterLink(id: string, key: 'all' | 'failed' | 'flaky', current: string): string {
  const href = `/dashboard/runs/${encodeURIComponent(id)}${key === 'all' ? '' : `?filter=${key}`}`;
  return `<a class="pill ${current === key ? '' : 'ghost'}" href="${href}">${key}</a>`;
}

function scenarioGroup(suiteId: string, s: ScenarioResult): string {
  const hasBarge = s.calls.some((c) => typeof c.latency?.bargeInMs === 'number');
  const open = s.failedRuns > 0 || s.flaky || s.judgeErrors > 0 || hasBarge ? ' open' : '';
  const flag = s.flaky
    ? '<span class="badge fail">flaky</span>'
    : s.failedRuns
      ? '<span class="badge fail">failed</span>'
      : s.judgeErrors
        ? '<span class="badge harness">judge error</span>'
        : '<span class="badge">stable</span>';
  const rows = s.calls.map((c) => callRow(suiteId, c)).join('');
  return `<details class="scenario-group"${open}>
    <summary>
      <span class="sg-name">${esc(s.name)}</span>
      <span class="sg-meta">${esc(fmtRate(s.passRate))}</span>
      ${flag}
      <span class="sg-meta">${s.passedRuns}/${s.scoredRuns}</span>
    </summary>
    <table class="grid compact"><thead><tr><th>Run</th><th>Verdict</th><th>Duration</th><th>Agent TTFW</th><th>Barge-in</th><th>Detail</th></tr></thead><tbody>${rows}</tbody></table>
  </details>`;
}

function callRow(suiteId: string, c: CallOutcome): string {
  return `<tr>
    ${td('Run', `<a href="/dashboard/calls/${encodeURIComponent(c.callId)}?suite=${encodeURIComponent(suiteId)}">run ${c.runIndex} · ${esc(c.callId)}</a>`)}
    ${td('Verdict', `<span class="badge ${esc(c.verdict)}">${esc(labelVerdict(c.verdict))}</span>`)}
    ${td('Duration', esc(fmtMs(c.durationMs)))}
    ${td('Agent TTFW', esc(fmtMs(c.latency?.ttfwMs)))}
    ${td('Barge-in', esc(fmtMs(c.latency?.bargeInMs)))}
    ${td('Detail', esc(callDetail(c)))}
  </tr>`;
}

function callDetail(c: CallOutcome): string {
  if (c.failure?.message) return c.failure.message;
  if (c.verdict === 'passed') return 'Passed';
  const j = c.judge as { reason?: string; error?: string; taskSuccess?: { reason?: string } } | undefined;
  if (j?.taskSuccess?.reason) return j.taskSuccess.reason;
  if (j?.reason) return String(j.reason);
  if (j?.error) return String(j.error);
  if (c.verdict === 'judge_error') return 'Judge did not return a usable rubric';
  return 'Failed';
}

export function labelVerdict(v: string): string {
  if (v === 'judge_error') return 'judge error';
  if (v === 'harness_error') return 'harness error';
  if (v === 'setup_error') return 'setup error';
  return v;
}

export function renderCallBody(id: string, call: CallView): string {
  const dur = Math.max(call.durationMs ?? 0, call.timeline.at(-1)?.endMs ?? 0, 1000);
  const segs = call.timeline
    .map((s) => {
      const left = (s.startMs / dur) * 100;
      const width = Math.max(0.4, ((s.endMs - s.startMs) / dur) * 100);
      const who = s.kind === 'speech' && s.speaker ? ` ${s.speaker}` : '';
      return `<span class="tl-seg ${s.kind}${who}" style="left:${left}%;width:${width}%"></span>`;
    })
    .join('');
  const lines = call.transcript
    .map((l, i) => {
      const hit =
        call.failure?.transcriptLines?.some((e) => e.text === l.text) ||
        criterionHits(call.judge).includes(i);
      const who = l.speaker === 'caller' ? 'caller' : l.speaker === 'bot' ? 'bot' : l.speaker;
      return `<li class="${hit ? 'hit' : ''}"><span class="t">${esc(fmtMs(l.t_ms))}</span><span class="who ${esc(who)}">${esc(who)}</span><span>${esc(l.text)}</span></li>`;
    })
    .join('');
  const latencyBits = [
    `Duration ${esc(fmtMs(call.audioDurationMs ?? call.durationMs))}`,
    `Agent TTFW ${esc(fmtMs(call.ttfwMs))}`,
    `STT processing ${esc(fmtMs(call.sttProcessingMs))}`,
  ];
  if (call.bargeInMs !== undefined) latencyBits.push(`Barge-in ${esc(fmtMs(call.bargeInMs))}`);
  const verdict = call.verdict
    ? `<span class="badge ${esc(call.verdict)}">${esc(labelVerdict(call.verdict))}</span>`
    : call.judge?.status === 'judge_error'
      ? `<span class="badge harness">judge error</span>`
      : call.judge?.pass === false
        ? `<span class="badge fail">fail</span>`
        : call.judge?.pass
          ? `<span class="badge pass">pass</span>`
          : '';

  return `
          <p class="kicker">Call inspection</p>
          <h1>${esc(call.scenario ?? id)}</h1>
          <p class="lede">${verdict} ${latencyBits.join(' · ')}</p>
          <div class="call-grid">
            <section class="panel call-audio">
              <div class="panel-hd"><h2>Audio</h2><span class="kicker">inbound</span></div>
              <div class="panel-bd">
                ${call.wavHref ? `<audio controls src="${esc(call.wavHref)}" aria-label="Inbound call recording"></audio>` : `<p class="lede">No WAV captured for this row (text suite). Timings below are simulated.</p>`}
                <div class="timeline" aria-hidden="true">${segs}</div>
                <div class="tl-legend">
                  <span><i class="caller"></i>Caller</span>
                  <span><i class="bot"></i>Bot</span>
                  <span><i class="silence"></i>Silence</span>
                  <span><i class="drop"></i>Drop</span>
                </div>
              </div>
            </section>
            <section class="panel call-judge">
              <div class="panel-hd"><h2>Judge</h2>${judgeStatusKicker(call)}</div>
              <div class="panel-bd judge-body">
                ${renderJudge(call)}
              </div>
            </section>
            <section class="panel call-transcript">
              <div class="panel-hd"><h2>Transcript</h2><span class="kicker">caller and bot</span></div>
              <div class="panel-bd transcript-body">
                <ul class="transcript">${lines || '<li><span></span><span></span><span>No transcript lines.</span></li>'}</ul>
              </div>
            </section>
          </div>`;
}

function judgeStatusKicker(call: CallView): string {
  const j = call.judge ?? {};
  const layers = Array.isArray(j.failedLayers) ? (j.failedLayers as string[]) : [];
  if (j.status === 'judge_error' && !layers.includes('rule')) return '<span class="kicker">judge error</span>';
  if (layers.length) return `<span class="kicker">${esc(layers.join(' + '))} fail</span>`;
  if (j.overallPass === true || j.pass === true) return '<span class="kicker">pass</span>';
  if (j.overallPass === false || j.pass === false) return '<span class="kicker">fail</span>';
  return '';
}

function criterionHits(judge: CallView['judge']): number[] {
  if (!judge) return [];
  const dims = [judge.taskSuccess, judge.hallucination, judge.policyBreak];
  const out: number[] = [];
  for (const d of dims) {
    if (d && typeof d === 'object' && Array.isArray((d as { evidence?: { text?: string }[] }).evidence)) {
      void d;
    }
  }
  return out;
}

function renderRuleChecks(j: NonNullable<CallView['judge']>): string {
  const rules = j.rules as { pass?: boolean; checks?: Array<{ id?: string; pass?: boolean; reason?: string; evidence?: Array<{ t_ms?: number; speaker?: string; text?: string }> }> } | undefined;
  if (!rules?.checks?.length) return '';
  const items = rules.checks.map((c) => {
    const evidence = c.pass ? [] : (c.evidence ?? []).filter((e) => (e.text ?? '').trim());
    const evidenceHtml = c.pass
      ? ''
      : evidence.length
        ? `<ul class="evidence">${evidence
            .map(
              (e) =>
                `<li><span class="chip">${esc(e.speaker ?? 'line')} · ${esc(fmtMs(e.t_ms))}</span><q>${esc(e.text ?? '')}</q></li>`,
            )
            .join('')}</ul>`
        : '';
    return `<li class="crit">
          <div class="crit-hd"><span class="badge ${c.pass ? 'pass' : 'fail'}">${c.pass ? 'pass' : 'fail'}</span>
            <span class="crit-name">${esc((c.id ?? 'rule').replaceAll('_', ' ').replaceAll('.', ' '))}</span>
            <span class="crit-score layer-tag">rule</span>
          </div>
          <p class="crit-reason">${esc(c.reason ?? '')}</p>
          ${evidenceHtml}
        </li>`;
  }).join('');
  return `<h3 class="layer-hd">Rules</h3><ol class="criteria">${items}</ol>`;
}

function renderJudge(call: CallView): string {
  const j = call.judge;
  const ruleHtml = j ? renderRuleChecks(j) : '';
  if (j?.status === 'judge_error') {
    return `${ruleHtml}<div class="reason harness">
      <h3>judge_error</h3>
      <p>${esc(String(j.error ?? j.reason ?? 'The judge did not return a usable rubric. This is not scored as an agent failure.'))}</p>
    </div>`;
  }
  const dims = [
    ['task_success', j?.taskSuccess],
    ['hallucination', j?.hallucination],
    ['policy_break', j?.policyBreak],
  ] as const;
  const hasDims = dims.some(([, d]) => d && typeof d === 'object' && 'reason' in (d as object));
  if (hasDims) {
    const llm = `<h3 class="layer-hd">LLM judge</h3><ol class="criteria">${dims
      .map(([id, raw]) => {
        const d = raw as { pass?: boolean; score?: number; reason?: string; evidence?: Array<{ t_ms?: number; speaker?: string; text?: string }> } | undefined;
        if (!d) return `<li class="crit"><div class="crit-hd"><span class="badge">n/a</span> ${esc(id)}</div></li>`;
        const evidence = d.pass ? [] : (d.evidence ?? []).filter((e) => (e.text ?? '').trim());
        const evidenceHtml = d.pass
          ? ''
          : evidence.length
            ? `<ul class="evidence">${evidence
                .map(
                  (e) =>
                    `<li><span class="chip">${esc(e.speaker ?? 'line')} · ${esc(fmtMs(e.t_ms))}</span><q>${esc(e.text ?? '')}</q></li>`,
                )
                .join('')}</ul>`
            : '<p class="evidence-empty">No transcript line refs.</p>';
        return `<li class="crit">
          <div class="crit-hd"><span class="badge ${d.pass ? 'pass' : 'fail'}">${d.pass ? 'pass' : 'fail'}</span>
            <span class="crit-name">${esc(id.replaceAll('_', ' '))}</span>
            <span class="crit-score">${d.score === undefined ? '' : Number(d.score).toFixed(2)}</span>
          </div>
          <p class="crit-reason">${esc(d.reason ?? '')}</p>
          ${evidenceHtml}
        </li>`;
      })
      .join('')}</ol>`;
    return `${ruleHtml}${llm}`;
  }
  if (j?.reason) {
    return `${ruleHtml}<div class="reason ${j.pass === false ? 'bad' : ''}">
      <h3>${j.pass === undefined ? 'Judge' : j.pass ? 'Pass' : 'Fail'}</h3>
      <p>${esc(String(j.reason))}</p>
    </div>`;
  }
  return `${ruleHtml}<div class="reason">
    <h3>${call.failure ? esc(call.failure.kind ?? 'result') : 'No judge file'}</h3>
    <p>${esc(call.failure?.message ?? 'No behavioural failure recorded.')}</p>
  </div>`;
}


export function renderRunsList(runs: RunListItem[]): string {
  const suites = [...runs].filter((r) => r.kind === 'suite').sort((a, b) => a.generatedAt.localeCompare(b.generatedAt));
  const spark = suites.length ? `<div class="trend desktop-only"><span class="kicker">Pass rate</span>${sparkline(suites.map((s) => s.passRate ?? 0))}<span class="spark-latest">${esc(fmtRate(suites.at(-1)?.passRate ?? null))}</span></div>` : '';
  const rows = runs
    .map(
      (r) => `<tr>
          ${td('Run', `<a href="${esc(r.href)}">${esc(r.title)}</a>`)}
          ${td('Kind', `${esc(r.kind)}${originBadge(r.origin)}`)}
          ${td('Pass rate', esc(fmtRate(r.passRate)))}
          ${td('Calls', String(r.calls))}
          ${td('Status', statusBadge(r))}
          ${td('Generated', esc(fmtBerlin(r.generatedAt) || 'Unknown date'))}
        </tr>`,
    )
    .join('');
  return `
          <p class="kicker">Instrument panel</p>
          <h1>Runs</h1>
          <p class="lede">Every suite and standalone call stored under this machine’s runs directory. Open a row to inspect pass rate, failures, and audio.</p>
          <section class="panel">
            <div class="panel-hd"><div class="panel-hd-lead"><h2>History</h2><span class="kicker">${plural(runs.length, 'run')}</span></div>${spark}</div>
            ${
              runs.length
                ? `<table class="grid"><thead><tr><th>Run</th><th>Kind</th><th>Pass rate</th><th>Calls</th><th>Status</th><th>Generated</th></tr></thead><tbody>${rows}</tbody></table>`
                : `<div class="empty"><p>No runs yet.</p><p><a href="/dashboard/call-my-agent">Call my agent</a> or <a href="/dashboard/run-suite">run a suite</a> to create one. Sample data is optional: <code>eunlor seed-demo</code>.</p></div>`
            }
          </section>`;
}


export function overviewPassRate(
  suites: { passRate: number | null; calls: number; generatedAt?: string; title?: string }[],
): { rate: number | null; hint: string; previousDeltaPp: number | null; lastRate: number | null; lastTitle?: string; prevTitle?: string } {
  const scored = suites.filter((s): s is typeof s & { passRate: number } => s.passRate != null);
  if (!scored.length) return { rate: null, hint: 'No suite yet', previousDeltaPp: null, lastRate: null };
  const weight = scored.reduce((n, s) => n + Math.max(s.calls, 1), 0);
  const rate = scored.reduce((n, s) => n + s.passRate * Math.max(s.calls, 1), 0) / weight;
  const chrono = [...scored].sort((a, b) => (a.generatedAt ?? '').localeCompare(b.generatedAt ?? ''));
  const last = chrono.at(-1);
  const prev = chrono.at(-2);
  const previousDeltaPp =
    last && prev ? Math.round((last.passRate - prev.passRate) * 1000) / 10 : null;
  const lastRate = last ? Math.round(last.passRate * 1000) / 10 : null;
  const deltaHint =
    previousDeltaPp === null
      ? ''
      : `. Latest suite ${lastRate}%, ${fmtPp(previousDeltaPp)} vs previous run`;
  return {
    rate,
    hint: `Weighted across ${plural(scored.length, 'suite')}${deltaHint}`,
    previousDeltaPp,
    lastRate,
    lastTitle: last?.title,
    prevTitle: prev?.title,
  };
}

export function renderOverview(opts: { runs: RunListItem[]; scenarioCount: number; authOn: boolean; tokenCount?: number }): string {
  const { runs, scenarioCount, authOn } = opts;
  const suites = runs.filter((r) => r.kind === 'suite');
  const overviewRate = overviewPassRate(suites);
  const calls = runs.reduce((n, r) => n + r.calls, 0);
  const failed = runs.reduce((n, r) => n + r.failed, 0);
  const chrono = [...suites].sort((a, b) => a.generatedAt.localeCompare(b.generatedAt));
  const spark = chrono.length ? sparkline(chrono.map((s) => s.passRate ?? 0), 160, 36) : '';
  const sparkLast = chrono.at(-1)?.passRate;
  const recent = runs
    .slice(0, 8)
    .map(
      (r) => `<tr>
        ${td('Run', `<a href="${esc(r.href)}">${esc(r.title)}</a>${originBadge(r.origin)}`)}
        ${td('Pass rate', esc(fmtRate(r.passRate)))}
        ${td('Status', statusBadge(r))}
        ${td('When', esc(fmtBerlin(r.generatedAt) || 'Unknown date'))}
      </tr>`,
    )
    .join('');
  const hasRuns = runs.some((r) => r.origin !== 'demo');
  const hasRealRuns = runs.some((r) => !r.origin);
  const checks = [
    { done: scenarioCount > 0, text: 'Add or edit a scenario', href: '/dashboard/scenarios', hint: scenarioCount ? plural(scenarioCount, 'scenario') + ' on disk' : 'Open the editor' },
    { done: hasRuns, text: 'Run the first suite', href: '/dashboard/run-suite', hint: hasRuns ? 'Recent runs are below' : 'Pick scenarios and a target' },
    { done: hasRealRuns, text: 'Connect a target and place a call', href: '/dashboard/call-my-agent', hint: 'Phone, VAPI, LiveKit or WebSocket; mock needs no keys' },
    { done: authOn && (opts.tokenCount ?? 0) > 0, text: 'Add API tokens for CI', href: '/dashboard/settings', hint: authOn ? ((opts.tokenCount ?? 0) > 0 ? `${opts.tokenCount} token${opts.tokenCount === 1 ? '' : 's'} in Settings` : 'Create a token in Settings for CI uploads') : 'Optional on loopback; required when you bind a public address' },
  ];
  const items = checks
    .map((c) => `<li class="${c.done ? 'is-done' : ''}"><a href="${c.href}"><span class="box" aria-hidden="true"></span><span><strong>${esc(c.text)}</strong><span class="hint">${esc(c.hint)}</span></span></a></li>`)
    .join('');
  return `
          <p class="kicker">Home</p>
          <h1>Overview</h1>
          <p class="lede">A snapshot of this Eunlor instance: latest pass rate, recent work, and the first steps on a new install.</p>
          <div class="kpi-row">
            <article class="kpi${(overviewRate.rate ?? 0) >= 0.8 ? ' proof' : ''}">
              <p class="label">Recent pass rate</p>
              <p class="value">${esc(fmtRate(overviewRate.rate))}</p>
              ${
                overviewRate.previousDeltaPp === null
                  ? `<p class="hint">${esc(overviewRate.hint)}</p>`
                  : `<p class="kpi-delta ${overviewRate.previousDeltaPp < 0 ? 'is-down' : overviewRate.previousDeltaPp > 0 ? 'is-up' : ''}">Latest ${esc(fmtRate((overviewRate.lastRate ?? 0) / 100))} <strong>${esc(fmtPp(overviewRate.previousDeltaPp))}</strong></p>
              <p class="hint">Weighted across ${esc(plural(suites.filter((s) => s.passRate != null).length, 'suite'))} vs previous run</p>`
              }
            </article>
            <article class="kpi">
              <p class="label">Recorded calls</p>
              <p class="value">${calls}</p>
              <p class="hint">${runs.length ? `${plural(failed, 'failure')} across ${plural(runs.length, 'run')}` : 'No calls recorded'}</p>
            </article>
            <article class="kpi">
              <p class="label">Trend</p>
              <div class="value spark-wrap spark-frame">${spark || '—'}
                ${spark ? `<span class="spark-latest">${esc(fmtRate(sparkLast ?? null))}</span>` : ''}
              </div>
              <p class="hint">${chrono.length ? `Older → latest · ${plural(chrono.length, 'suite')}` : 'No suites yet'}</p>
            </article>
            <article class="kpi">
              <p class="label">Library</p>
              <p class="value">${scenarioCount}</p>
              <p class="hint">${plural(scenarioCount, 'scenario')} on disk</p>
            </article>
          </div>
          <div class="two overview-grid">
            <section class="panel">
              <div class="panel-hd"><h2>Recent runs</h2><a class="kicker" href="/dashboard/runs">View all</a></div>
              ${
                recent
                  ? `<table class="grid compact"><thead><tr><th>Run</th><th>Pass rate</th><th>Status</th><th>When</th></tr></thead><tbody>${recent}</tbody></table>`
                  : `<div class="empty"><p>No runs yet.</p><p>Start with <a href="/dashboard/call-my-agent">Call my agent</a>. Sample data is optional: <code>eunlor seed-demo</code>.</p></div>`
              }
            </section>
            <section class="panel">
              <div class="panel-hd"><h2>Getting started</h2><span class="kicker">${checks.filter((c) => c.done).length}/${checks.length}</span></div>
              <ol class="getting-started">${items}</ol>
            </section>
          </div>`;
}
