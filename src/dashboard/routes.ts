import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createReadStream, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listRuns, loadSuiteRun, loadCall } from './data.js';
import { page, esc, fmtRate } from './html.js';
import { yamlName, fmtBerlin } from './format.js';
import { renderSuiteBody, renderCallBody, renderRunsList, renderOverview } from './views.js';
import { loadScenarioSource } from '../scenario/load.js';
import { LiveHub } from '../live/session.js';
import { isSafeSegment, safeResolve } from '../security/http.js';

const here = dirname(fileURLToPath(import.meta.url));

function view(req: FastifyRequest, opts: Parameters<typeof page>[0]): string {
  const user = (req as FastifyRequest & { user?: { email?: string; id?: string } }).user;
  return page({ ...opts, authOn: Boolean(user), userEmail: user?.email ?? user?.id });
}


export interface DashboardOptions {
  runsDir: string;
  scenariosDir: string;
  liveHub?: LiveHub;
  authRuntime?: { apiKeyCount(): number };
}

export async function registerDashboard(app: FastifyInstance, opts: DashboardOptions): Promise<void> {
  const { runsDir, scenariosDir, authRuntime } = opts;
  const liveHub = opts.liveHub ?? new LiveHub();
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

  app.get('/dashboard/leaderboard', async (_req, reply) => {
    const { collectReports, buildLeaderboard, renderLeaderboardHtml } = await import('../report/leaderboard.js');
    const board = buildLeaderboard(collectReports([runsDir]));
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

  app.get('/dashboard/call-my-agent', async (req, reply) => {
    const files = existsSync(scenariosDir)
      ? readdirSync(scenariosDir).filter((f) => f.endsWith('.yaml')).sort()
      : [];
    const options = files.map((f) => {
      const name = existsSync(join(scenariosDir, f)) ? yamlName(readFileSync(join(scenariosDir, f), 'utf8')) : undefined;
      return `<option value="${esc(f)}">${esc(name ? `${name} · ${f}` : f)}</option>`;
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
        body: `
          <p class="kicker">Outbound lab</p>
          <h1>Call my agent</h1>
          <p class="lede">Place a single scenario against the mock or a demo target. Hosted telephony still needs a funded Twilio account on this instance.</p>
          <div class="two align-start cma-grid">
            <div class="cma-col">
              <section class="panel">
                <div class="panel-hd"><h2>New call</h2></div>
                <form class="stack-form" method="post" action="/dashboard/call-my-agent">
                  <label>Scenario <select name="scenario" id="cma-scenario">${options}</select></label>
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
                  <button class="pill primary cma-submit" type="submit">Call my agent</button>
                </form>
              </section>
              <section class="panel" id="cma-preview">
                <div class="panel-hd"><h2>Scenario preview</h2><span class="kicker" id="cma-preview-kicker"></span></div>
                <div class="panel-bd cma-preview" id="cma-preview-body">
                  <p class="lede">Pick a scenario to see the persona and success checks.</p>
                </div>
              </section>
            </div>
            <div class="cma-col">
              <section class="panel">
                <div class="panel-hd"><h2>How this works</h2></div>
                <div class="panel-bd cma-help">
                  <p>The lab dials the target, transcribes both sides, and scores the call against the scenario’s success and policy checks.</p>
                  <ul>
                    <li><strong>mock</strong> is the honest Harbour Leaf fixture — no API keys, $0.</li>
                    <li><strong>mock:buggy-refund</strong> fails refund policy on purpose, for a known-red report.</li>
                    <li><strong>demo</strong> talks to a local WebSocket agent if one is running.</li>
                  </ul>
                  <p>Each call is written under <code>runs/</code> and appears in History.</p>
                </div>
              </section>
              ${recent ? `<section class="panel">
                <div class="panel-hd"><h2>Recent runs</h2><a class="kicker" href="/dashboard/runs">View all</a></div>
                <table class="grid compact"><thead><tr><th>Run</th><th>Pass rate</th><th>When</th></tr></thead><tbody>${recent}</tbody></table>
              </section>` : ''}
            </div>
          </div>
          <script type="application/json" id="cma-previews">${JSON.stringify(previews).replace(/</g, '\\u003c')}</script>
          <script>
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
          </script>`,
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
      reply.code(400).type('text/html').send(view(req, {
        title: 'Call failed',
        nav: 'call',
        body: `<p class="kicker">Outbound lab</p>
          <h1>Call failed</h1>
          <p class="lede">Nothing was placed because this instance has no scenario files.</p>
          <p class="auth-error" role="alert">No scenario to run.</p>
          <p class="auth-foot"><a href="/dashboard/call-my-agent">Back to Call my agent</a></p>`,
      }));
      return;
    }
    const file = join(scenariosDir, chosen);
    try {
    const result = await runSuite({
      suitePath: file,
      target: body.target ?? 'mock',
      judge: (body.judge as 'mock' | 'auto') ?? 'mock',
      runsDir,
    });
    const suiteId = result.outDir.split(/[/\\]/).pop()!;
    reply.redirect(`/dashboard/runs/${encodeURIComponent(suiteId)}`);
    } catch (err) {
      reply.code(400).type('text/html').send(view(req, {
        title: 'Call failed',
        nav: 'call',
        body: `<p class="kicker">Outbound lab</p>
          <h1>Call failed</h1>
          <p class="lede">The call did not start. Fix the scenario or target and try again.</p>
          <p class="auth-error" role="alert">${esc(err)}</p>
          <p class="auth-foot"><a href="/dashboard/call-my-agent">Back to Call my agent</a></p>`,
      }));
    }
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


