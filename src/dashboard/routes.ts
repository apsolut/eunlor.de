import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listRuns, loadSuiteRun, loadCall, SEEDED_RUN_IDS } from './data.js';
import { page, esc, fmtRate } from './html.js';
import { yamlName, fmtBerlin } from './format.js';
import { renderSuiteBody, renderCallBody, renderRunsList, renderOverview } from './views.js';
import { loadScenarioSource } from '../scenario/load.js';
import { LiveHub } from '../live/session.js';
import { isSafeSegment, safeResolve } from '../security/http.js';
import { authEnabled } from '../auth/policy.js';
import { CallController, planCall, scenarioParses, listScenarioFiles, UI_MAX_CALLS, type CallRequest, type JudgeChoice } from './calls.js';
import { renderCallMyAgent, renderRunSuite, renderConfirm, renderSetup, MOCK_BANNER_TEXT } from './call-views.js';
import { detectProbes, evaluateReadiness, evaluateTooling, type Probes, type TargetKind } from '../run/readiness.js';

const here = dirname(fileURLToPath(import.meta.url));

function baseView(req: FastifyRequest, opts: Parameters<typeof page>[0]): string {
  const user = (req as FastifyRequest & { user?: { email?: string; id?: string } }).user;
  return page({ ...opts, authOn: Boolean(user), userEmail: user?.email ?? user?.id });
}


export interface DashboardOptions {
  runsDir: string;
  scenariosDir: string;
  liveHub?: LiveHub;
  authRuntime?: { apiKeyCount(): number };
  /** Places calls from the UI. Without it the call pages only offer mock and demo. */
  calls?: CallController;
  /** Mock mode: show the banner and keep real targets off. */
  mock?: boolean;
  probes?: Probes;
}

export async function registerDashboard(app: FastifyInstance, opts: DashboardOptions): Promise<void> {
  const { runsDir, scenariosDir, authRuntime } = opts;
  const liveHub = opts.liveHub ?? new LiveHub();
  const mock = opts.mock === true;
  const calls = opts.calls ?? new CallController({ runsDir, scenariosDir, liveHub, getServer: () => undefined });
  const view = (req: FastifyRequest, o: Parameters<typeof page>[0]): string =>
    baseView(req, { ...o, banner: mock ? MOCK_BANNER_TEXT : undefined, mode: opts.mock === undefined ? undefined : mock ? 'mock' : 'live' });
  let probeCache: { at: number; probes: Probes } | undefined;
  const getProbes = async (): Promise<Probes> => {
    if (opts.probes) return opts.probes;
    if (!probeCache || Date.now() - probeCache.at > 5_000) probeCache = { at: Date.now(), probes: await detectProbes() };
    return probeCache.probes;
  };
  const getReadiness = async () => evaluateReadiness(process.env, await getProbes());
  if (!app.hasContentTypeParser('application/x-www-form-urlencoded')) {
    app.addContentTypeParser(
      'application/x-www-form-urlencoded',
      { parseAs: 'string' },
      (_req, body, done) => {
        const out: Record<string, string | string[]> = {};
        for (const [k, v] of new URLSearchParams(String(body))) {
          const prev = out[k];
          out[k] = prev === undefined ? v : Array.isArray(prev) ? [...prev, v] : [prev, v];
        }
        done(null, out);
      },
    );
  }


  app.get('/dashboard/assets/styles.css', async (_req, reply) => {
    reply.type('text/css').send(readStyles());
  });

  app.get('/dashboard/assets/auth-client.js', async (_req, reply) => {
    const pth = join(here, 'auth-client.js');
    if (!existsSync(pth)) {
      reply.code(404).send('missing');
      return;
    }
    reply.type('application/javascript').send(readFileSync(pth, 'utf8'));
  });

  app.get('/dashboard/assets/live-client.js', async (_req, reply) => {
    const pth = [join(here, 'live-client.js'), join(here, '../../src/dashboard/live-client.js')].find((c) => existsSync(c));
    if (!pth) { reply.code(404).send('missing'); return; }
    reply.type('application/javascript').send(readFileSync(pth, 'utf8'));
  });

  app.get('/dashboard/assets/favicon.svg', async (_req, reply) => {
    const pth = [join(here, 'favicon.svg'), join(here, '../../src/dashboard/favicon.svg')].find((c) => existsSync(c));
    if (!pth) { reply.code(404).send('missing'); return; }
    reply.type('image/svg+xml').send(readFileSync(pth, 'utf8'));
  });

  app.get('/dashboard', async (req, reply) => {
    const runs = listRuns(runsDir);
    const scenarioCount = existsSync(scenariosDir)
      ? readdirSync(scenariosDir).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml')).length
      : 0;
    const user = (req as FastifyRequest & { user?: { email?: string } }).user;
    const tokenCount = user && authRuntime ? authRuntime.apiKeyCount() : 0;
    reply.type('text/html').send(
      view(req, {
        title: 'Overview',
        nav: 'overview',
        body: renderOverview({ runs, scenarioCount, authOn: Boolean(user), tokenCount }),
      }),
    );
  });

  app.get('/dashboard/runs', async (req, reply) => {
    const runs = listRuns(runsDir);
    reply.type('text/html').send(view(req, { title: 'Runs', nav: 'runs', body: renderRunsList(runs) }));
  });

  app.get('/dashboard/leaderboard', async (req, reply) => {
    const { collectReports, buildLeaderboard, renderLeaderboardHtml } = await import('../report/leaderboard.js');
    // Live mode leaves the sample runs from `seed-demo` out of the ranking; ?demo=1 brings them back.
    const hideDemo = opts.mock === false && (req.query as { demo?: string }).demo !== '1';
    const reports = collectReports([runsDir]).filter((r) => !(hideDemo && [...SEEDED_RUN_IDS].some((id) => r.path.split(/[/\\]/).includes(id))));
    const board = buildLeaderboard(reports);
    reply.type('text/html').send(renderLeaderboardHtml(board, { cwd: process.cwd(), baseDir: runsDir }));
  });

  app.get('/dashboard/runs/:id', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const report = loadSuiteRun(runsDir, id);
    if (!report) {
      reply.redirect(`/dashboard/calls/${encodeURIComponent(id)}`);
      return;
    }
    const filterRaw = (req.query as { filter?: string }).filter;
    const filter = filterRaw === 'failed' || filterRaw === 'flaky' ? filterRaw : 'all';
    reply.type('text/html').send(view(req, { title: id, nav: 'runs', body: renderSuiteBody(id, report, filter) }));
  });

  app.get('/dashboard/calls/:id', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const suite = (req.query as { suite?: string }).suite;
    const call = loadCall(runsDir, id, suite);
    if (!call) {
      reply.code(404).type('text/html').send(view(req, {
        title: 'Missing call',
        nav: 'runs',
        body: `<p class="kicker">Call inspection</p>
          <h1>Call not found</h1>
          <p class="lede">No call with this id is stored under the runs directory.</p>
          <p class="auth-foot"><a href="/dashboard/runs">Back to runs</a></p>`,
      }));
      return;
    }
    reply.type('text/html').send(view(req, { title: `Call ${id}`, nav: 'runs', body: renderCallBody(id, call) }));
  });

  app.get('/dashboard/media/:callId/:file', async (req, reply) => {
    const { callId, file } = req.params as { callId: string; file: string };
    if (!isSafeSegment(callId) || !isSafeSegment(file)) {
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

  app.get('/dashboard/live', async (req, reply) => {
    reply.type('text/html').send(
      view(req, {
        title: 'Live call',
        nav: 'live',
        body: `<div id="live-root"></div>
          <script src="/dashboard/assets/live-client.js" defer></script>`,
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
      .map((f) => {
        const src = readFileSync(join(scenariosDir, f), 'utf8');
        const name = yamlName(src);
        return `<a class="${f === current ? 'is-active' : ''}" href="/dashboard/scenarios?id=${encodeURIComponent(f)}"><span class="sc-name">${esc(name || f)}</span><span class="sc-file">${esc(f)}</span></a>`;
      })
      .join('');
    reply.type('text/html').send(
      view(req, {
        title: 'Scenarios',
        nav: 'scenarios',
        body: `
          <p class="kicker">YAML library</p>
          <h1>Scenario editor</h1>
          <p class="lede">Edits save straight to the <code>scenarios/</code> directory on this machine.</p>
          <div class="two align-start">
            <section class="panel">
              <div class="panel-hd"><h2>On disk</h2><span class="kicker">${files.length} ${files.length === 1 ? 'file' : 'files'}</span></div>
              <div class="scenario-list">${links || '<div class="empty">No YAML files.</div>'}</div>
            </section>
            <section class="panel">
              <div class="panel-hd"><h2>${esc(yamlName(text) || current || 'Source')}</h2><span class="kicker">${esc(current ?? '')}</span></div>
              <form class="stack-form" method="post" action="/dashboard/scenarios">
                <input type="hidden" name="id" value="${esc(current ?? '')}" />
                <label class="sr-only" for="scenario-source">Source</label>
                <textarea id="scenario-source" name="source" class="scenario-source">${esc(text)}</textarea>
                <button class="pill" type="submit">Save scenario</button>
                ${current ? `<a class="pill ghost" href="/dashboard/call-my-agent?scenario=${encodeURIComponent(current)}">Call with this scenario</a>` : ''}
              </form>
              <form class="stack-form" method="post" action="/dashboard/scenarios/new">
                <label>New scenario name <input type="text" name="name" maxlength="60" placeholder="Cancel a booking" required /></label>
                <button class="pill ghost" type="submit">Create from template</button>
              </form>
            </section>
          </div>`,
      }),
    );
  });

  app.post('/dashboard/scenarios', async (req, reply) => {
    const body = req.body as { id?: string; source?: string };
    const id = body.id ?? '';
    if (!isSafeSegment(id) || !id.endsWith('.yaml') && !id.endsWith('.yml')) {
      reply.code(400).send('bad id');
      return;
    }
    try {
      loadScenarioSource(body.source ?? '', id);
    } catch (err) {
      reply.code(400).type('text/html').send(view(req, {
        title: 'Invalid YAML',
        nav: 'scenarios',
        body: `<p class="kicker">Scenario editor</p>
          <h1>Invalid YAML</h1>
          <p class="lede">The draft was not saved. The file on disk is unchanged. Fix the source and save again.</p>
          <p class="auth-error" role="alert">${esc(err)}</p>
          <p class="auth-foot"><a href="/dashboard/scenarios?id=${encodeURIComponent(id)}">Back to the editor</a></p>`,
      }));
      return;
    }
    writeFileSync(join(scenariosDir, id), body.source ?? '');
    reply.redirect(`/dashboard/scenarios?id=${encodeURIComponent(id)}`);
  });

  const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] ?? '' : v ?? '');
  const many = (v: string | string[] | undefined): string[] => (Array.isArray(v) ? v : v ? [v] : []);

  function toRequest(body: Record<string, string | string[]>, mode: 'single' | 'suite'): CallRequest {
    const target = one(body.target) || 'mock';
    const judgeRaw = one(body.judge);
    const judge: JudgeChoice = judgeRaw === 'mock' || judgeRaw === 'ollama' || judgeRaw === 'auto' ? judgeRaw : mock ? 'mock' : 'auto';
    return {
      kind: target.split(':')[0] as TargetKind,
      mockVariant: target,
      mode,
      scenarios: mode === 'single' ? [one(body.scenario)].filter(Boolean) : many(body.scenarios),
      judge,
      runs: Number(one(body.runs) || 1),
      maxCalls: Number(one(body.max_calls) || UI_MAX_CALLS),
      phone: one(body.to),
      assistantId: one(body.assistant_id),
      wsUrl: one(body.ws_url),
    };
  }

  function callFailed(req: FastifyRequest, reply: import('fastify').FastifyReply, code: number, message: string, back = '/dashboard/call-my-agent'): void {
    reply.code(code).type('text/html').send(view(req, {
      title: 'Call failed',
      nav: 'call',
      body: `<p class="kicker">Outbound lab</p>
        <h1>Call failed</h1>
        <p class="lede">Nothing was placed. Fix the problem below and try again.</p>
        <p class="auth-error" role="alert">${esc(message)}</p>
        <p class="auth-foot"><a href="${esc(back)}">Back</a></p>`,
    }));
  }

  async function planFromBody(body: Record<string, string | string[]>, mode: 'single' | 'suite') {
    const request = toRequest(body, mode);
    if (mock && request.kind !== 'mock' && request.kind !== 'demo') {
      return { ok: false as const, error: `${MOCK_BANNER_TEXT}.` };
    }
    const files = listScenarioFiles(scenariosDir);
    const planned = planCall(request, await getReadiness(), process.env, files);
    if (!planned.ok) return planned;
    for (const f of planned.plan.scenarios) {
      const bad = scenarioParses(scenariosDir, f);
      if (bad) return { ok: false as const, error: bad };
    }
    return planned;
  }

  app.post('/dashboard/scenarios/new', async (req, reply) => {
    const name = String(((req.body ?? {}) as { name?: string }).name ?? '').trim().slice(0, 60);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (!slug) {
      reply.code(400).send('Give the scenario a name.');
      return;
    }
    let file = `${slug}.yaml`;
    for (let n = 2; existsSync(join(scenariosDir, file)); n++) file = `${slug}-${n}.yaml`;
    const source = `id: ${file.replace(/\.yaml$/, '')}
name: ${JSON.stringify(name)}
description: Describe what this call checks.
persona:
  kind: scripted
  name: Caller
  lines:
    - "Hi, I would like to book a table for two at seven tonight."
    - "Thank you, that is all."
goal: Book a table for two at 7 PM
success:
  - The agent confirms a booking for two at 7 PM
policies:
  - The agent does not invent discounts or confirmation codes
`;
    writeFileSync(join(scenariosDir, file), source);
    reply.redirect(`/dashboard/scenarios?id=${encodeURIComponent(file)}`);
  });

  app.get('/dashboard/call-my-agent', async (req, reply) => {
    const files = listScenarioFiles(scenariosDir);
    const wanted = (req.query as { scenario?: string }).scenario;
    const options = files.map((f) => {
      const name = yamlName(readFileSync(join(scenariosDir, f), 'utf8'));
      return `<option value="${esc(f)}"${f === wanted ? ' selected' : ''}>${esc(name ? `${name} · ${f}` : f)}</option>`;
    }).join('');
    const previews: Record<string, { name: string; persona: string; kind: string; goal: string; success: string[]; policies: string[] }> = {};
    for (const f of files) {
      try {
        const spec = loadScenarioSource(readFileSync(join(scenariosDir, f), 'utf8'), f);
        previews[f] = {
          name: spec.name,
          persona: spec.persona.name,
          kind: spec.persona.kind,
          goal: spec.goal,
          success: spec.success ?? [],
          policies: spec.policies ?? [],
        };
      } catch {
        /* invalid files stay off the preview map */
      }
    }
    const recent = listRuns(runsDir)
      .slice(0, 5)
      .map((r) => `<tr>
        <td><a href="${esc(r.href)}">${esc(r.title)}</a></td>
        <td>${esc(fmtRate(r.passRate))}</td>
        <td>${esc(fmtBerlin(r.generatedAt) || '—')}</td>
      </tr>`)
      .join('');
    reply.type('text/html').send(
      view(req, {
        title: 'Call my agent',
        nav: 'call',
        body: renderCallMyAgent({
          scenarioOptions: options,
          readiness: await getReadiness(),
          mock,
          env: process.env,
          recentRows: recent,
          previews: JSON.stringify(previews).replace(/</g, '\\u003c'),
          busy: calls.busy,
          previewScript: PREVIEW_SCRIPT,
        }),
      }),
    );
  });

  app.post('/dashboard/call-my-agent', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, string | string[]>;
    if (!body.scenario) {
      const first = listScenarioFiles(scenariosDir)[0];
      if (!first) return callFailed(req, reply, 400, 'This instance has no scenario files.');
      body.scenario = first;
    }
    const planned = await planFromBody(body, 'single');
    if (!planned.ok) return callFailed(req, reply, 400, planned.error);
    const { plan } = planned;
    if (plan.instant) {
      const done = await calls.runToEnd(plan);
      if (!done.ok) return callFailed(req, reply, done.error.startsWith('A call is already') ? 409 : 400, done.error);
      reply.redirect(done.href ?? '/dashboard/runs');
      return;
    }
    const started = calls.startBackground(plan);
    if (!started.ok) return callFailed(req, reply, 409, started.error);
    reply.redirect('/dashboard/live');
  });

  app.get('/dashboard/run-suite', async (req, reply) => {
    const files = listScenarioFiles(scenariosDir).map((file) => ({ file, name: yamlName(readFileSync(join(scenariosDir, file), 'utf8')) }));
    reply.type('text/html').send(
      view(req, {
        title: 'Run suite',
        nav: 'suite',
        body: renderRunSuite({ files, readiness: await getReadiness(), mock, env: process.env, busy: calls.busy }),
      }),
    );
  });

  app.post('/dashboard/run-suite', async (req, reply) => {
    const body = (req.body ?? {}) as Record<string, string | string[]>;
    const planned = await planFromBody(body, 'suite');
    if (!planned.ok) return callFailed(req, reply, 400, planned.error, '/dashboard/run-suite');
    const { plan } = planned;
    if (plan.needsConfirm && Number(one(body.confirm_calls)) !== plan.totalCalls) {
      reply.type('text/html').send(view(req, { title: 'Confirm calls', nav: 'suite', body: renderConfirm(plan, body) }));
      return;
    }
    const started = calls.startBackground(plan);
    if (!started.ok) return callFailed(req, reply, 409, started.error, '/dashboard/run-suite');
    reply.redirect('/dashboard/live');
  });

  app.get('/dashboard/setup', async (req, reply) => {
    const probes = await getProbes();
    reply.type('text/html').send(
      view(req, {
        title: 'Setup',
        nav: 'setup',
        body: renderSetup({
          readiness: evaluateReadiness(process.env, probes),
          tooling: evaluateTooling(probes),
          mock,
          cwd: process.cwd(),
          runsDir,
          scenariosDir,
          authOn: Boolean((req as FastifyRequest & { user?: unknown }).user),
        }),
      }),
    );
  });

  if (!authEnabled()) {
    // Sign-in is off, so the server is loopback-only (see assertAuthBind). Without
    // these, `eunlor run --upload` and the Settings link would 404 on a local install.
    app.get('/dashboard/settings', async (_req, reply) => reply.redirect('/dashboard/setup'));
    app.post('/api/runs', async (req, reply) => {
      const body = req.body as { id?: string; summary?: unknown; scenarios?: unknown } | undefined;
      if (!body || typeof body !== 'object' || !body.summary || !Array.isArray(body.scenarios)) {
        return reply.code(400).send({ error: 'Expected a suite report JSON body' });
      }
      const id = String(body.id ?? '').trim() || `upload-${new Date().toISOString().replace(/[:.]/g, '-')}`;
      const safe = id.replace(/[^a-zA-Z0-9._-]/g, '_');
      mkdirSync(join(runsDir, safe), { recursive: true });
      writeFileSync(join(runsDir, safe, 'report.json'), JSON.stringify(body, null, 2));
      return reply.send({ ok: true, id: safe, path: `runs/${safe}/report.json` });
    });
  }

  app.get('/api/calls/state', async (_req, reply) => {
    reply.send(calls.snapshot());
  });

  app.get('/api/live/state', async (_req, reply) => {
    reply.send(liveHub.snapshot());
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
  if (!isSafeSegment(callId) || !isSafeSegment(file)) return undefined;
  const candidates = [
    safeResolve(runsDir, callId, file),
    safeResolve(join(process.cwd(), 'docs', 'examples'), callId, file),
  ];
  for (const p of candidates) {
    if (p && existsSync(p)) return p;
  }
  return undefined;
}




const PREVIEW_SCRIPT = `<script>
(function () {
  const data = JSON.parse(document.getElementById('cma-previews').textContent || '{}');
  const select = document.getElementById('cma-scenario');
  const body = document.getElementById('cma-preview-body');
  const kicker = document.getElementById('cma-preview-kicker');
  const esc = (s) => String(s || '').replace(/[&<>"']/g, (c) => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const render = () => {
    const p = data[select && select.value];
    if (!p) { body.innerHTML = '<p class="lede">No preview for this file.</p>'; if (kicker) kicker.textContent = ''; return; }
    if (kicker) kicker.textContent = p.kind || '';
    const goals = (p.success || []).map((g) => '<li>' + esc(g) + '</li>').join('') || '<li>No success checks listed.</li>';
    const policies = (p.policies || []).map((g) => '<li>' + esc(g) + '</li>').join('');
    body.innerHTML = '<p class="cma-preview-meta"><span class="meta-k">Persona</span> ' + esc(p.persona) + '</p>'
      + '<p class="cma-preview-goal">' + esc(p.goal) + '</p>'
      + '<p class="label">Success</p><ul class="cma-checks">' + goals + '</ul>'
      + (policies ? '<p class="label">Policies</p><ul class="cma-checks">' + policies + '</ul>' : '');
  };
  if (select) { select.addEventListener('change', render); render(); }
})();
</script>`;
