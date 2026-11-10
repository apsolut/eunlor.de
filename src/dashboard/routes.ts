import type { FastifyInstance, FastifyRequest } from 'fastify';
import { createReadStream, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listRuns, loadSuiteRun, loadCall } from './data.js';
import { page, esc, fmtRate } from './html.js';
import { renderSuiteBody, renderCallBody, statusBadge } from './views.js';
import { loadSuite } from '../scenario/load.js';

const here = dirname(fileURLToPath(import.meta.url));

function view(req: FastifyRequest, opts: Parameters<typeof page>[0]): string {
  const user = (req as FastifyRequest & { user?: { email?: string; id?: string } }).user;
  return page({ ...opts, authOn: Boolean(user), userEmail: user?.email ?? user?.id });
}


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

  app.get('/dashboard/assets/auth-client.js', async (_req, reply) => {
    const pth = join(here, 'auth-client.js');
    if (!existsSync(pth)) {
      reply.code(404).send('missing');
      return;
    }
    reply.type('application/javascript').send(readFileSync(pth, 'utf8'));
  });

  app.get('/dashboard', async (req, reply) => {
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
      view(req, {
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
                : `<div class="empty"><p>No runs yet.</p><p>Execute <code>eunlor run --suite scenarios/ --target mock</code> or <code>eunlor call --local</code>.</p></div>`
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
    const filterRaw = (req.query as { filter?: string }).filter;
    const filter = filterRaw === 'failed' || filterRaw === 'flaky' ? filterRaw : 'all';
    reply.type('text/html').send(view(req, { title: id, nav: 'runs', body: renderSuiteBody(id, report, filter) }));
  });

  app.get('/dashboard/calls/:id', async (req, reply) => {
    const id = (req.params as { id: string }).id;
    const suite = (req.query as { suite?: string }).suite;
    const call = loadCall(runsDir, id, suite);
    if (!call) {
      reply.code(404).type('text/html').send(view(req, { title: 'Missing call', nav: 'runs', body: `<h1>Call not found</h1>` }));
      return;
    }
    reply.type('text/html').send(view(req, { title: `Call ${id}`, nav: 'runs', body: renderCallBody(id, call) }));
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

  app.get('/dashboard/live', async (req, reply) => {
    reply.type('text/html').send(
      view(req, {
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
      view(req, {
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
      reply.code(400).type('text/html').send(view(req, {
        title: 'Invalid YAML',
        nav: 'scenarios',
        body: `<p class="kicker">Scenario editor</p>
          <h1>Invalid YAML</h1>
          <p class="lede">The file was written, but it is not a valid scenario. Fix the source and save again.</p>
          <p class="auth-error" role="alert">${esc(err)}</p>
          <p class="auth-foot"><a href="/dashboard/scenarios?id=${encodeURIComponent(id)}">Back to the editor</a></p>`,
      }));
      return;
    }
    reply.redirect(`/dashboard/scenarios?id=${encodeURIComponent(id)}`);
  });

  app.get('/dashboard/call-my-agent', async (req, reply) => {
    const files = existsSync(scenariosDir)
      ? readdirSync(scenariosDir).filter((f) => f.endsWith('.yaml')).sort()
      : [];
    const options = files.map((f) => `<option value="${esc(f)}">${esc(f)}</option>`).join('');
    reply.type('text/html').send(
      view(req, {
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


