import { esc } from './html.js';
import type { SetupRow, TargetReadiness } from '../run/readiness.js';
import type { CallPlan } from './calls.js';
import { UI_CALL_SECONDS, UI_MAX_CALLS, UI_MAX_RUNS_PER_SCENARIO } from './calls.js';

export interface TargetOption {
  value: string;
  label: string;
  disabled: boolean;
  reason?: string;
}

export const MOCK_BANNER_TEXT = 'Mock mode: start without --mock to call real agents';

/** Dropdown options for every target. In mock mode only mock and demo stay enabled. */
export function targetOptions(readiness: TargetReadiness[], mock: boolean): TargetOption[] {
  const out: TargetOption[] = [];
  for (const r of readiness) {
    const off = r.kind !== 'mock' && r.kind !== 'demo' && mock;
    const unready = !r.ready;
    const disabled = off || unready;
    const reason = off ? 'start without --mock' : unready ? 'not set up, see below' : undefined;
    if (r.kind === 'mock') {
      out.push({ value: 'mock', label: 'mock (honest Harbour Leaf)', disabled: false });
      out.push({ value: 'mock:buggy-refund', label: 'mock:buggy-refund (fails refund policy on purpose)', disabled: false });
      continue;
    }
    const shortLabel = r.kind === 'demo' ? 'demo WebSocket agent (local)' : r.label;
    out.push({ value: r.kind, label: shortLabel, disabled, reason });
  }
  return out;
}

function optionHtml(o: TargetOption, selected?: string): string {
  return `<option value="${esc(o.value)}"${o.disabled ? ' disabled' : ''}${selected === o.value ? ' selected' : ''}>${esc(o.label)}${o.reason ? ` — ${esc(o.reason)}` : ''}</option>`;
}

function keyCell(r: TargetReadiness): string {
  if (!r.keys.length) return '<span class="kicker">none needed</span>';
  return r.keys
    .map((k) => `<span class="badge ${k.set ? 'pass' : k.optional ? 'setup' : 'fail'}">${esc(k.name)} ${k.set ? 'set' : k.optional ? 'unset (optional)' : 'unset'}</span>`)
    .join(' ');
}

export function renderReadinessTable(readiness: TargetReadiness[], mock: boolean): string {
  const items = readiness
    .map((r) => {
      const real = r.kind !== 'mock' && r.kind !== 'demo';
      const status = mock && real
        ? '<span class="badge setup">off in mock mode</span>'
        : r.ready
          ? '<span class="badge pass">ready</span>'
          : '<span class="badge fail">needs setup</span>';
      const missing = r.ready || (mock && real) ? '' : `<ul class="cma-checks">${r.missing.map((m) => `<li>${esc(m)}</li>`).join('')}</ul>`;
      return `<li class="ready-item">
        <div class="ready-hd"><strong>${esc(r.label)}</strong>${status}</div>
        <p class="kicker">${esc(r.note)}</p>
        <div class="ready-keys">${keyCell(r)}</div>${missing}
      </li>`;
    })
    .join('');
  return `<ul class="ready-list">${items}</ul>`;
}

export interface TargetFormValues {
  target?: string;
  phone?: string;
  assistantId?: string;
  wsUrl?: string;
  judge?: string;
}

/** Inputs shared by the single-call and suite forms. */
export function targetFields(opts: {
  readiness: TargetReadiness[];
  mock: boolean;
  env: NodeJS.ProcessEnv;
  values: TargetFormValues;
}): string {
  const { readiness, mock, env, values } = opts;
  const options = targetOptions(readiness, mock).map((o) => optionHtml(o, values.target)).join('');
  const envAssistant = Boolean(env.VAPI_ASSISTANT_ID?.trim());
  const judgeDefault = values.judge ?? (mock ? 'mock' : 'auto');
  return `
    <label>Target
      <select name="target" id="cma-target">${options}</select>
    </label>
    <label data-for="phone">Phone number to call (E.164)
      <input type="tel" name="to" inputmode="tel" autocomplete="off" placeholder="+4915112345678" value="${esc(values.phone ?? '')}" />
    </label>
    <label data-for="vapi">VAPI assistant id
      <input type="text" name="assistant_id" autocomplete="off" spellcheck="false" placeholder="${envAssistant ? 'using VAPI_ASSISTANT_ID from .env (or paste another)' : 'e1d3c96e-00c8-4763-88b0-bc2f9f277df5'}" value="${esc(values.assistantId ?? '')}" />
    </label>
    <label data-for="ws">Agent WebSocket URL
      <input type="text" name="ws_url" autocomplete="off" spellcheck="false" placeholder="ws://127.0.0.1:8765" value="${esc(values.wsUrl ?? '')}" />
    </label>
    <label>Judge
      <select name="judge">
        <option value="auto"${judgeDefault === 'auto' ? ' selected' : ''}>auto (Ollama if present, else mock judge)</option>
        <option value="mock"${judgeDefault === 'mock' ? ' selected' : ''}>mock (rule-based, no model)</option>
        <option value="ollama"${judgeDefault === 'ollama' ? ' selected' : ''}>ollama (fails if Ollama is not running)</option>
      </select>
    </label>`;
}

/** Shows only the inputs the chosen target needs. Without JS everything stays visible. */
export const TARGET_TOGGLE_SCRIPT = `<script>
(function () {
  var sel = document.getElementById('cma-target');
  if (!sel) return;
  var kind = function () { return String(sel.value || '').split(':')[0]; };
  var update = function () {
    document.querySelectorAll('[data-for]').forEach(function (el) { el.hidden = el.getAttribute('data-for') !== kind(); });
    var paid = { phone: 'Places one real call on your Twilio account.', vapi: 'Places one real call and uses VAPI credits.', ws: 'Calls that WebSocket agent once.' }[kind()];
    var note = document.getElementById('cma-cost-note');
    if (note) { note.textContent = paid ? paid + ' Capped at ${UI_CALL_SECONDS} s.' : ''; note.hidden = !paid; }
  };
  sel.addEventListener('change', update); update();
})();
</script>`;

export function renderCallMyAgent(opts: {
  scenarioOptions: string;
  readiness: TargetReadiness[];
  mock: boolean;
  env: NodeJS.ProcessEnv;
  recentRows: string;
  previews: string;
  values?: TargetFormValues;
  busy?: boolean;
  previewScript: string;
}): string {
  const { mock, readiness } = opts;
  const lede = mock
    ? 'Mock mode: calls run against the mock or the local demo agent. Restart without <code>--mock</code> to call a real agent.'
    : 'Place one call against a real agent (phone number, VAPI, LiveKit, WebSocket) or the mock, and watch it live. One call per click.';
  return `
          <p class="kicker">Outbound lab</p>
          <h1>Call my agent</h1>
          <p class="lede">${lede}</p>
          ${opts.busy ? '<p class="lede" role="status">A call is running now.</p><p><a class="pill" href="/dashboard/live">Watch it live</a></p>' : ''}
          <div class="two align-start cma-grid">
            <div class="cma-col">
              <section class="panel">
                <div class="panel-hd"><h2>New call</h2></div>
                <form class="stack-form" method="post" action="/dashboard/call-my-agent">
                  <label>Scenario <select name="scenario" id="cma-scenario">${opts.scenarioOptions}</select></label>
                  ${targetFields({ readiness, mock, env: opts.env, values: opts.values ?? {} })}
                  <p class="kicker" id="cma-cost-note" hidden></p>
                  <button class="pill primary cma-submit" type="submit">Call my agent</button>
                  <a class="pill ghost" href="/dashboard/run-suite">Several scenarios at once: Run suite</a>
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
                <div class="panel-hd"><h2>What is ready</h2><a class="kicker" href="/dashboard/setup">Setup</a></div>
                ${renderReadinessTable(readiness, mock)}
              </section>
              <section class="panel">
                <div class="panel-hd"><h2>How this works</h2></div>
                <div class="panel-bd cma-help">
                  <p>The lab dials the target, transcribes both sides, and scores the call against the scenario’s success and policy checks. The call streams to the Live call page and is saved under <code>runs/</code>.</p>
                  <ul>
                    <li><strong>Cost guards:</strong> one call per click, ${UI_CALL_SECONDS} s cap per real call, no repeat runs from this form.</li>
                    <li><strong>mock</strong> is the honest Harbour Leaf fixture, no keys, $0.</li>
                    <li>Key values are never shown, only whether each one is set.</li>
                  </ul>
                </div>
              </section>
              ${opts.recentRows ? `<section class="panel">
                <div class="panel-hd"><h2>Recent runs</h2><a class="kicker" href="/dashboard/runs">View all</a></div>
                <table class="grid compact"><thead><tr><th>Run</th><th>Pass rate</th><th>When</th></tr></thead><tbody>${opts.recentRows}</tbody></table>
              </section>` : ''}
            </div>
          </div>
          <script type="application/json" id="cma-previews">${opts.previews}</script>
          ${opts.previewScript}
          ${TARGET_TOGGLE_SCRIPT}`;
}

export function renderRunSuite(opts: {
  files: Array<{ file: string; name?: string }>;
  readiness: TargetReadiness[];
  mock: boolean;
  env: NodeJS.ProcessEnv;
  values?: TargetFormValues;
  selected?: string[];
  runs?: number;
  maxCalls?: number;
  error?: string;
  busy?: boolean;
}): string {
  const boxes = opts.files
    .map((f) => `<label class="check"><input type="checkbox" name="scenarios" value="${esc(f.file)}"${opts.selected?.includes(f.file) ? ' checked' : ''} /> ${esc(f.name ? `${f.name} · ${f.file}` : f.file)}</label>`)
    .join('');
  return `
          <p class="kicker">Outbound lab</p>
          <h1>Run suite</h1>
          <p class="lede">Run several scenarios against one target, with a hard cap on the number of calls. ${opts.mock ? 'Mock mode: only the mock and demo targets are available.' : 'Real targets ask you to confirm the call count first.'}</p>
          ${opts.busy ? '<p class="lede" role="status">A call is running now.</p><p><a class="pill" href="/dashboard/live">Watch it live</a></p>' : ''}
          ${opts.error ? `<p class="auth-error" role="alert">${esc(opts.error)}</p>` : ''}
          <section class="panel">
            <div class="panel-hd"><h2>Suite</h2><span class="kicker">max ${UI_MAX_CALLS} real calls per request</span></div>
            <form class="stack-form" method="post" action="/dashboard/run-suite">
              <fieldset class="suite-pick"><legend>Scenarios</legend>
                ${boxes || '<p class="lede">No scenario files.</p>'}
                <p class="kicker"><button class="pill ghost" type="button" id="suite-all">Select all</button> <button class="pill ghost" type="button" id="suite-none">Clear</button></p>
              </fieldset>
              ${targetFields({ readiness: opts.readiness, mock: opts.mock, env: opts.env, values: opts.values ?? {} })}
              <label>Runs per scenario
                <input type="number" name="runs" min="1" max="${UI_MAX_RUNS_PER_SCENARIO}" value="${opts.runs ?? 1}" />
              </label>
              <label>Max calls (hard cap, up to ${UI_MAX_CALLS})
                <input type="number" name="max_calls" min="1" max="${UI_MAX_CALLS}" value="${opts.maxCalls ?? 3}" />
              </label>
              <p class="kicker" id="cma-cost-note" hidden></p>
              <button class="pill primary cma-submit" type="submit">Review and run</button>
            </form>
          </section>
          <script>
            (function () {
              var boxes = function () { return document.querySelectorAll('input[name=scenarios]'); };
              var all = document.getElementById('suite-all'); var none = document.getElementById('suite-none');
              if (all) all.addEventListener('click', function () { boxes().forEach(function (b) { b.checked = true; }); });
              if (none) none.addEventListener('click', function () { boxes().forEach(function (b) { b.checked = false; }); });
            })();
          </script>
          ${TARGET_TOGGLE_SCRIPT}`;
}

export function renderConfirm(plan: CallPlan, form: Record<string, string | string[]>): string {
  const hidden = Object.entries(form)
    .filter(([k]) => k !== 'confirm_calls')
    .flatMap(([k, v]) => (Array.isArray(v) ? v : [v]).map((x) => `<input type="hidden" name="${esc(k)}" value="${esc(x)}" />`))
    .join('');
  const minutes = Math.ceil(plan.maxSeconds / 60);
  return `
          <p class="kicker">Outbound lab</p>
          <h1>Confirm ${plan.totalCalls} ${plan.totalCalls === 1 ? 'call' : 'calls'}</h1>
          <p class="lede">${plan.paid ? 'This places real calls that can bill your account.' : 'This runs real calls against the target.'} Nothing starts until you confirm.</p>
          <section class="panel">
            <div class="panel-hd"><h2>${esc(plan.label)}</h2><span class="kicker">${esc(plan.judge)} judge</span></div>
            <div class="panel-bd cma-help">
              <ul>
                <li><strong>${plan.scenarios.length}</strong> scenario${plan.scenarios.length === 1 ? '' : 's'} × <strong>${plan.runs}</strong> run${plan.runs === 1 ? '' : 's'} = <strong>${plan.totalCalls}</strong> call${plan.totalCalls === 1 ? '' : 's'}</li>
                <li>Hard cap: <strong>${plan.maxCalls}</strong> calls, ${UI_CALL_SECONDS} s each, up to about ${minutes} min in total</li>
                <li>Scenarios: ${plan.scenarios.map((s) => `<code>${esc(s)}</code>`).join(' ')}</li>
              </ul>
            </div>
            <form class="stack-form" method="post" action="/dashboard/run-suite">
              ${hidden}
              <input type="hidden" name="confirm_calls" value="${plan.totalCalls}" />
              <button class="pill primary cma-submit" type="submit">Place ${plan.totalCalls} ${plan.totalCalls === 1 ? 'call' : 'calls'}</button>
              <p class="auth-foot"><a href="/dashboard/run-suite">Cancel</a></p>
            </form>
          </section>`;
}

export function renderSetup(opts: {
  readiness: TargetReadiness[];
  tooling: SetupRow[];
  mock: boolean;
  cwd: string;
  runsDir: string;
  scenariosDir: string;
  authOn: boolean;
}): string {
  const tools = opts.tooling
    .map((t) => `<tr><td data-label="Tool">${esc(t.name)}</td><td data-label="Status"><span class="badge ${t.ok ? 'pass' : 'setup'}">${t.ok ? 'ok' : 'missing'}</span></td><td data-label="Detail">${esc(t.detail)}</td></tr>`)
    .join('');
  return `
          <p class="kicker">This instance</p>
          <h1>Setup</h1>
          <p class="lede">What this machine can call right now. Keys are read from the environment and <code>.env</code> in <code>${esc(opts.cwd)}</code>; only whether each is set is shown, never the value.</p>
          <section class="panel">
            <div class="panel-hd"><h2>Mode</h2><span class="badge ${opts.mock ? 'setup' : 'pass'}">${opts.mock ? 'mock' : 'live'}</span></div>
            <div class="panel-bd cma-help"><p>${opts.mock ? `${esc(MOCK_BANNER_TEXT)}.` : 'Live mode: real targets can be called from Call my agent and Run suite.'}</p>
            <ul><li>Runs: <code>${esc(opts.runsDir)}</code></li><li>Scenarios: <code>${esc(opts.scenariosDir)}</code></li><li>Sign-in: ${opts.authOn ? 'on (see <a href="/dashboard/settings">Settings</a> for tokens)' : 'off (loopback only)'}</li></ul></div>
          </section>
          <section class="panel">
            <div class="panel-hd"><h2>Targets</h2></div>
            ${renderReadinessTable(opts.readiness, opts.mock)}
          </section>
          <section class="panel">
            <div class="panel-hd"><h2>Local tools</h2></div>
            <table class="grid compact"><thead><tr><th>Tool</th><th>Status</th><th>Detail</th></tr></thead><tbody>${tools}</tbody></table>
          </section>`;
}
