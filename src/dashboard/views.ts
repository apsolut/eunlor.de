import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { SuiteReport } from '../report/types.js';
import type { Baseline } from '../report/gate.js';
import type { CallOutcome } from '../run/outcome.js';
import type { ScenarioResult } from '../run/scenario-runner.js';
import type { CallView } from './data.js';
import { suiteLatency, topFailures } from './data.js';
import { esc, fmtMs, fmtRate, td } from './html.js';

export function statusBadge(r: { passRate: number | null; failed: number; status?: string }): string {
  if (r.status === 'judge_error') return `<span class="badge harness">judge error</span>`;
  if (r.failed > 0 || (r.passRate !== null && r.passRate < 1)) {
    return `<span class="badge fail">${r.failed ? `${r.failed} failed` : 'failed'}</span>`;
  }
  if (r.passRate === null) return `<span class="badge">no score</span>`;
  return `<span class="badge pass">clean</span>`;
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
  const sign = pp > 0.05 ? '+' : '';
  return { pp, label: `${sign}${pp.toFixed(1)} pp vs baseline` };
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
          <p class="hint">${report.summary.passed} passed · ${report.summary.failed} failed${report.summary.judgeErrors ? ` · ${report.summary.judgeErrors} judge error` : ''}</p>
        </article>
        <article class="kpi">
          <p class="label">Top failure</p>
          <p class="value">${esc(failures[0]?.name ?? '—')}</p>
          <p class="hint">${failures[0] ? `${failures[0].count} failed runs` : 'No scored failures'}</p>
        </article>
        <article class="kpi">
          <p class="label">p50 agent TTFW</p>
          <p class="value">${esc(fmtMs(ttfw.p50))}</p>
          <p class="hint">p95 ${esc(fmtMs(ttfw.p95))} · barge-in p50 ${esc(fmtMs(bargeIn.p50))}</p>
        </article>
        <article class="kpi">
          <p class="label">Cost / baseline Δ</p>
          <p class="value">${delta.pp === null ? '$0' : `${delta.pp >= 0 ? '+' : ''}${delta.pp.toFixed(1)} pp`}</p>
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
      <span class="kicker">${shown.length} of ${report.scenarios.length} scenarios</span>
    </div>`;

  return `
          <p class="kicker">Suite scorecard</p>
          <h1>${esc(id)}</h1>
          <p class="lede">Generated ${esc(report.summary.generatedAt)}. ${report.summary.calls} calls across ${report.summary.scenarios} scenarios.</p>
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
    ${td('Detail', esc(c.failure?.message ?? 'ok'))}
  </tr>`;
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
    `Duration ${esc(fmtMs(call.durationMs))}`,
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
              <ul class="transcript">${lines || '<li><span></span><span></span><span>No transcript lines.</span></li>'}</ul>
            </section>
          </div>`;
}

function judgeStatusKicker(call: CallView): string {
  if (call.judge?.status === 'judge_error') return '<span class="kicker">judge error</span>';
  if (call.judge?.pass === true) return '<span class="kicker">pass</span>';
  if (call.judge?.pass === false) return '<span class="kicker">fail</span>';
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

function renderJudge(call: CallView): string {
  const j = call.judge;
  if (j?.status === 'judge_error') {
    return `<div class="reason harness">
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
    return `<ol class="criteria">${dims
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
  }
  if (j?.reason) {
    return `<div class="reason ${j.pass === false ? 'bad' : ''}">
      <h3>${j.pass === undefined ? 'Judge' : j.pass ? 'Pass' : 'Fail'}</h3>
      <p>${esc(String(j.reason))}</p>
    </div>`;
  }
  return `<div class="reason">
    <h3>${call.failure ? esc(call.failure.kind ?? 'result') : 'No judge file'}</h3>
    <p>${esc(call.failure?.message ?? 'No behavioural failure recorded.')}</p>
  </div>`;
}
