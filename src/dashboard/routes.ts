import type { FastifyInstance } from 'fastify';
import { createReadStream, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listRuns, loadSuiteRun, loadCall, p50p95, topFailures } from './data.js';
import { page, esc, fmtRate, fmtMs } from './html.js';
import { loadSuite } from '../scenario/load.js';

const here = dirname(fileURLToPath(import.meta.url));

export interface DashboardOptions {
  runsDir: string;
  scenariosDir: string;
}

export async function registerDashboard(app: FastifyInstance, opts: DashboardOptions): Promise<void> {
  const { runsDir, scenariosDir } = opts;
  if (!app.hasContentTypeParser('application/x-www-form-urlencoded')) {
    app.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_req, body, done) => {
        done(null, Object.fromEntries(new URLSearchParams(String(body))));
      },
    );
  }


  app.get('/dashboard/assets/styles.css', async (_req, reply) => {
    reply.type('text/css').send(readStyles());
  });

  app.get('/dashboard', async (_req, reply) => {
    const runs = listRuns(runsDir);
    const rows = runs
      .map(
        (r) => `<tr>
          <td><a href="${esc(r.href)}">${esc(r.title)}</a></td>
          <td>${esc(r.kind)}</td>
          <td>${esc(fmtRate(r.passRate))}</td>
          <td>${r.calls}</td>
          <td>${statusBadge(r)}</td>
          <td>${esc(r.generatedAt || '—')}</td>
        </tr>`,
      )
      .join('');
    reply.type('text/html').send(
      page({
        title: 'Runs',
        nav: 'runs',
        body: `
          <p class="kicker">Instrument panel</p>
          <h1>Runs</h1>
          <p class="lede">Every suite and standalone call stored under this machine’s runs directory. Open a row to inspect pass rate, failures, and audio.</p>
          <section class="panel">
            <div class="panel-hd"><h2>History</h2><span class="kicker">${runs.length} recorded</span></div>
            ${
              runs.length
                ? `<table class="grid"><thead><tr><th>Run</th><th>Kind</th><th>Pass rate</th><th>Calls</th><th>Status</th><th>Generated</th></tr></thead><tbody>${rows}</tbody></table>`
                : `<div class="empty">No runs yet. Execute <code>eunlor run --suite scenarios/ --target mock</code> or <code>eunlor call --local</code>.</div>`
            }
          </section>`,
      }),
    );
  });

  app.get('/dashboard/runs/:id', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const report = loadSuiteRun(runsDir, id);
    if (!report) {
      reply.redirect(`/dashboard/calls/${encodeURIComponent(id)}`);
      return;
    }
    const ttfw = p50p95(
      report.scenarios.flatMap((s) => s.calls.map((c) => c.durationMs).filter((n) => n >= 50)),
    );
    const failures = topFailures(report);
    const proof = (report.summary.passRate ?? 0) >= 0.8;
    const kpis = `
      <div class="kpi-row">
        <article class="kpi${proof ? ' proof' : ''}">
          <p class="label">Pass rate</p>
          <p class="value">${esc(fmtRate(report.summary.passRate))}</p>
          <p class="hint">${report.summary.passed} passed · ${report.summary.failed} failed</p>
        </article>
        <article class="kpi">
          <p class="label">Top failure</p>
          <p class="value">${esc(failures[0]?.name ?? '—')}</p>
          <p class="hint">${failures[0] ? `${failures[0].count} failed runs` : 'No scored failures'}</p>
        </article>
        <article class="kpi">
          <p class="label">p50 / p95 duration</p>
          <p class="value">${esc(fmtMs(ttfw.p50))}</p>
          <p class="hint">${ttfw.p50 === undefined ? 'text-only mock timings omitted' : `p95 ${esc(fmtMs(ttfw.p95))} · barge-in n/a`}</p>
        </article>
        <article class="kpi">
          <p class="label">Cost / baseline Δ</p>
          <p class="value">$0</p>
          <p class="hint">Local mode · no baseline file loaded</p>
        </article>
      </div>`;
    const sceneRows = report.scenarios
      .map(
        (s) => `<tr>
          <td>${esc(s.name)}</td>
          <td>${esc(fmtRate(s.passRate))}</td>
          <td>${s.flaky ? '<span class="badge fail">flaky</span>' : '<span class="badge">stable</span>'}</td>
          <td>${s.passedRuns}/${s.scoredRuns}</td>
          <td>${s.failedRuns}</td>
        </tr>`,
      )
      .join('');
    const callRows = report.scenarios
      .flatMap((s) =>
        s.calls.map(
          (c) => `<tr>
            <td><a href="/dashboard/calls/${encodeURIComponent(c.callId)}?suite=${encodeURIComponent(id)}">${esc(c.callId.slice(0, 8))}</a></td>
            <td>${esc(s.name)}</td>
            <td><span class="badge ${esc(c.verdict)}">${esc(c.verdict)}</span></td>
            <td>${esc(fmtMs(c.durationMs))}</td>
            <td>${esc(c.failure?.message ?? 'ok')}</td>
          </tr>`,
        ),
      )
      .join('');
    reply.type('text/html').send(
      page({
        title: id,
        nav: 'runs',
        body: `
          <p class="kicker">Suite scorecard</p>
          <h1>${esc(id)}</h1>
          <p class="lede">Generated ${esc(report.summary.generatedAt)}. ${report.summary.calls} calls across ${report.summary.scenarios} scenarios.</p>
          ${kpis}
          <section class="panel">
            <div class="panel-hd"><h2>Scenarios</h2></div>
            <table class="grid"><thead><tr><th>Scenario</th><th>Pass rate</th><th>Flaky</th><th>Passed</th><th>Failed</th></tr></thead><tbody>${sceneRows}</tbody></table>
          </section>
          <section class="panel stack">
            <div class="panel-hd"><h2>Per-call rows</h2></div>
            <table class="grid"><thead><tr><th>Call</th><th>Scenario</th><th>Verdict</th><th>Duration</th><th>Detail</th></tr></thead><tbody>${callRows}</tbody></table>
          </section>`,
      }),
    );
  });

  app.get('/dashboard/calls/:id', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const suite = (req.query as { suite?: string }).suite;
    const call = loadCall(runsDir, id, suite);
    if (!call) {
      reply.code(404).type('text/html').send(page({ title: 'Missing call', nav: 'runs', body: `<h1>Call not found</h1>` }));
      return;
    }
    const dur = call.durationMs ?? Math.max(1000, call.timeline.at(-1)?.endMs ?? 4000);
    const segs = call.timeline
      .map((s) => {
        const left = (s.startMs / dur) * 100;
        const width = Math.max(1, ((s.endMs - s.startMs) / dur) * 100);
        return `<span class="tl-seg ${s.kind}" style="left:${left}%;width:${width}%"></span>`;
      })
      .join('');
    const lines = call.transcript
      .map((l) => {
        const hit = call.failure?.transcriptLines?.some((e) => e.text === l.text);
        return `<li class="${hit ? 'hit' : ''}"><span class="t">${esc(fmtMs(l.t_ms))}</span><span class="who ${esc(l.speaker)}">${esc(l.speaker)}</span><span>${esc(l.text)}</span></li>`;
      })
      .join('');
    const judgePass = call.judge?.pass;
    reply.type('text/html').send(
      page({
        title: `Call ${id}`,
        nav: 'runs',
        body: `
          <p class="kicker">Call inspection</p>
          <h1>${esc(call.scenario ?? id)}</h1>
          <p class="lede">${call.verdict ? `<span class="badge ${esc(call.verdict)}">${esc(call.verdict)}</span>` : ''}
            Duration ${esc(fmtMs(call.durationMs))} · TTFW ${esc(fmtMs(call.ttfwMs))}</p>
          <div class="two">
            <section class="panel">
              <div class="panel-hd"><h2>Audio</h2><span class="kicker">inbound</span></div>
              <div class="panel-bd" style="padding:16px 24px 24px">
                ${call.wavHref ? `<audio controls src="${esc(call.wavHref)}"></audio>` : `<p class="lede">No WAV captured for this row (text-only suite run).</p>`}
                <div class="timeline" aria-hidden="true">${segs}</div>
                <div class="tl-legend"><span><i class="s"></i>Speech</span><span><i class="q"></i>Silence / drop</span></div>
              </div>
            </section>
            <section class="panel">
              <div class="panel-hd"><h2>Judge</h2></div>
              <div class="reason ${judgePass === false ? 'bad' : ''}">
                <h3>${judgePass === undefined ? 'No judge file' : judgePass ? 'Pass' : 'Fail'}</h3>
                <p>${esc(call.judge?.reason ?? call.failure?.message ?? 'No behavioural failure recorded.')}</p>
              </div>
            </section>
          </div>
          <section class="panel stack">
            <div class="panel-hd"><h2>Transcript</h2><span class="kicker">highlighted evidence in lime wash</span></div>
            <ul class="transcript">${lines || '<li><span></span><span></span><span>No transcript lines.</span></li>'}</ul>
          </section>`,
      }),
    );
  });

  app.get('/dashboard/media/:callId/:file', async (req, reply) => {
    const { callId, file } = req.params as { callId: string; file: string };
    if (file.includes('..') || file.includes('/')) {
      reply.code(400).send('bad path');
      return;
    }
    const path = resolveMedia(runsDir, callId, file);
    if (!path) {
      reply.code(404).send('missing');
      return;
    }
    reply.type(file.endsWith('.wav') ? 'audio/wav' : 'application/octet-stream');
    return reply.send(createReadStream(path));
  });

  app.get('/dashboard/live', async (_req, reply) => {
    reply.type('text/html').send(
      page({
        title: 'Live call',
        nav: 'live',
        body: `
          <p class="kicker"><span class="pulse"></span>SSE /transcripts</p>
          <h1>Live call</h1>
          <p class="lede">Transcript events stream here while a call is in progress on this server.</p>
          <section class="panel"><pre class="live-log" id="log">waiting for events…</pre></section>
          <script>
            const log = document.getElementById('log');
            const src = new EventSource('/transcripts');
            src.addEventListener('transcript', (ev) => {
              const row = JSON.parse(ev.data);
              log.textContent = (log.textContent === 'waiting for events…' ? '' : log.textContent + '\\n')
                + row.t_ms + 'ms  ' + row.speaker + '  ' + row.text;
              log.scrollTop = log.scrollHeight;
            });
            src.onerror = () => { /* keep retrying */ };
          </script>`,
      }),
    );
  });

  app.get('/dashboard/scenarios', async (req, reply) => {
    const q = (req.query as { id?: string }).id;
    const files = existsSync(scenariosDir)
      ? readdirSync(scenariosDir).filter((f) => f.endsWith('.yaml')).sort()
      : [];
    const current = q && files.includes(q) ? q : files[0];
    const text = current ? readFileSync(join(scenariosDir, current), 'utf8') : '';
    const links = files
      .map((f) => `<a class="${f === current ? 'is-active' : ''}" href="/dashboard/scenarios?id=${encodeURIComponent(f)}">${esc(f)}</a>`)
      .join('');
    reply.type('text/html').send(
      page({
        title: 'Scenarios',
        nav: 'scenarios',
        body: `
          <p class="kicker">YAML library</p>
          <h1>Scenario editor</h1>
          <p class="lede">Edit a scenario on disk. Saves write through to <code>scenarios/</code> on this machine.</p>
          <div class="two">
            <section class="panel"><div class="scenario-list">${links || '<div class="empty">No YAML files.</div>'}</div></section>
            <section class="panel">
              <form class="stack-form" method="post" action="/dashboard/scenarios">
                <input type="hidden" name="id" value="${esc(current ?? '')}" />
                <label>Source<textarea name="source">${esc(text)}</textarea></label>
                <button class="pill" type="submit">Save scenario</button>
              </form>
            </section>
          </div>`,
      }),
    );
  });

  app.post('/dashboard/scenarios', async (req, reply) => {
    const body = req.body as { id?: string; source?: string };
    const id = body.id ?? '';
    if (!id || id.includes('..') || id.includes('/')) {
      reply.code(400).send('bad id');
      return;
    }
    writeFileSync(join(scenariosDir, id), body.source ?? '');
    // validate
    try {
      loadSuite(join(scenariosDir, id));
    } catch (err) {
      reply.code(400).type('text/html').send(page({ title: 'Invalid YAML', nav: 'scenarios', body: `<h1>Invalid YAML</h1><p>${esc(err)}</p>` }));
      return;
    }
    reply.redirect(`/dashboard/scenarios?id=${encodeURIComponent(id)}`);
  });

  app.get('/dashboard/call-my-agent', async (_req, reply) => {
    const files = existsSync(scenariosDir)
      ? readdirSync(scenariosDir).filter((f) => f.endsWith('.yaml')).sort()
      : [];
    const options = files.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('');
    reply.type('text/html').send(
      page({
        title: 'Call my agent',
        nav: 'call',
        body: `
          <p class="kicker">Outbound lab</p>
          <h1>Call my agent</h1>
          <p class="lede">Runs a local suite row against the mock or demo target. Hosted telephony still needs a Twilio card from Alek.</p>
          <section class="panel">
            <form class="stack-form" method="post" action="/dashboard/call-my-agent">
              <label>Scenario <select name="scenario">${options}</select></label>
              <label>Target
                <select name="target">
                  <option value="mock">mock (honest Harbour Leaf)</option>
                  <option value="mock:buggy-refund">mock:buggy-refund</option>
                  <option value="demo">demo WebSocket agent</option>
                </select>
              </label>
              <label>Judge
                <select name="judge">
                  <option value="mock">mock</option>
                  <option value="auto">auto (Ollama if present)</option>
                </select>
              </label>
              <button class="pill" type="submit">Call my agent</button>
            </form>
          </section>`,
      }),
    );
  });

  app.post('/dashboard/call-my-agent', async (req, reply) => {
    const body = req.body as { scenario?: string; target?: string; judge?: string };
    const { runSuite } = await import('../run/suite.js');
    const files = existsSync(scenariosDir)
      ? readdirSync(scenariosDir).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml')).sort()
      : [];
    const chosen = body.scenario && !body.scenario.includes('..') && !body.scenario.includes('/')
      ? body.scenario
      : files[0];
    if (!chosen) {
      reply.code(400).send('no scenario');
      return;
    }
    const file = join(scenariosDir, chosen);
    const result = await runSuite({
      suitePath: file,
      target: body.target ?? 'mock',
      judge: (body.judge as 'mock' | 'auto') ?? 'mock',
      runsDir,
    });
    const suiteId = result.outDir.split(/[/\\]/).pop()!;
    reply.redirect(`/dashboard/runs/${encodeURIComponent(suiteId)}`);
  });
}


function readStyles(): string {
  const candidates = [
    join(here, 'styles.css'),
    join(here, '../../src/dashboard/styles.css'),
  ];
  for (const p of candidates) {
    if (existsSync(p)) return readFileSync(p, 'utf8');
  }
  throw new Error('dashboard styles.css missing');
}

function resolveMedia(runsDir: string, callId: string, file: string): string | undefined {
  const candidates = [
    join(runsDir, callId, file),
    join(process.cwd(), 'docs', 'examples', callId, file),
  ];
  for (const p of candidates) {
    const resolved = resolve(p);
    if (existsSync(resolved) && (resolved.startsWith(resolve(runsDir)) || resolved.includes(`${resolve(process.cwd())}/docs/examples/`))) {
      return resolved;
    }
  }
  return undefined;
}


function statusBadge(r: { passRate: number | null; failed: number }): string {
  if (r.failed > 0 || (r.passRate !== null && r.passRate < 1)) {
    return `<span class="badge fail">${r.failed ? `${r.failed} failed` : 'failed'}</span>`;
  }
  if (r.passRate === null) return `<span class="badge">no score</span>`;
  return `<span class="badge pass">clean</span>`;
}
