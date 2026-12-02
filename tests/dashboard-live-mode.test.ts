import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer, type EunlorServer } from '../src/server.js';
import { createMockProviders } from '../src/providers/index.js';

let server: EunlorServer;
let root: string;

async function boot(mock?: boolean): Promise<void> {
  root = mkdtempSync(join(tmpdir(), 'eunlor-live-mode-'));
  mkdirSync(join(root, 'runs'));
  mkdirSync(join(root, 'scenarios'));
  for (const f of ['01-book-table.yaml', '03-refund-request.yaml']) {
    copyFileSync(join(process.cwd(), 'scenarios', f), join(root, 'scenarios', f));
  }
  server = await startServer({
    host: '127.0.0.1',
    port: 0,
    runsDir: join(root, 'runs'),
    scenariosDir: join(root, 'scenarios'),
    sttProvider: createMockProviders().stt,
    localSeedDir: false,
    mock,
    probes: { kokoro: false, whisper: false, ollama: false, chrome: false, livekitServer: false, livekitAgent: false },
  });
}

const form = (o: Record<string, string | string[]>): URLSearchParams => {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) p.append(k, x);
  return p;
};
const post = (path: string, body: URLSearchParams) =>
  fetch(`${server.url}${path}`, { method: 'POST', body, redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' } });

afterEach(async () => {
  await server?.close();
});

describe('dashboard in live mode (serve without --mock)', () => {
  beforeEach(() => boot(false));

  it('offers real targets, greys out the ones that are not set up, and never prints key values', async () => {
    process.env.VAPI_PUBLIC_KEY = 'pk-very-secret-value';
    const html = await (await fetch(`${server.url}/dashboard/call-my-agent`)).text();
    expect(html).not.toContain('Mock mode:');
    for (const label of ['Phone number (Twilio)', 'VAPI assistant', 'LiveKit', 'WebSocket agent']) expect(html).toContain(label);
    expect(html).toMatch(/<option value="phone" disabled/);
    expect(html).toContain('TWILIO_ACCOUNT_SID');
    expect(html).toContain('Local · live mode');
    expect(html).not.toContain('pk-very-secret-value');
    const setup = await (await fetch(`${server.url}/dashboard/setup`)).text();
    expect(setup).toContain('VAPI_PUBLIC_KEY');
    expect(setup).not.toContain('pk-very-secret-value');
    delete process.env.VAPI_PUBLIC_KEY;
  });

  it('refuses a real target that is not set up, without placing anything', async () => {
    const res = await post('/dashboard/call-my-agent', form({ scenario: '01-book-table.yaml', target: 'phone', to: '+4915112345678', judge: 'mock' }));
    expect(res.status).toBe(400);
    expect(await res.text()).toMatch(/not ready/);
    expect(readdirSync(join(root, 'runs'))).toHaveLength(0);
  });

  it('a mock call lands in Runs with a report', async () => {
    const res = await post('/dashboard/call-my-agent', form({ scenario: '01-book-table.yaml', target: 'mock', judge: 'mock' }));
    expect(res.status).toBe(302);
    const loc = res.headers.get('location')!;
    expect(loc).toMatch(/^\/dashboard\/runs\/suite-/);
    const run = loc.split('/').pop()!;
    expect(existsSync(join(root, 'runs', run, 'report.json'))).toBe(true);
    const runs = await (await fetch(`${server.url}/dashboard/runs`)).text();
    expect(runs).toContain('mock');
  });

  it('a suite streams to /api/live/state and runs scenarios x runs calls', async () => {
    const res = await post('/dashboard/run-suite', form({
      scenarios: ['01-book-table.yaml', '03-refund-request.yaml'], target: 'mock', judge: 'mock', runs: '2', max_calls: '4',
    }));
    expect(res.headers.get('location')).toBe('/dashboard/live');
    let state: { busy: boolean; last?: { ok: boolean; href?: string } } = { busy: true };
    for (let i = 0; i < 100 && state.busy; i++) {
      await new Promise((r) => setTimeout(r, 50));
      state = await (await fetch(`${server.url}/api/calls/state`)).json();
    }
    expect(state.last?.ok).toBe(true);
    const live = await (await fetch(`${server.url}/api/live/state`)).json() as { status: string; lines: unknown[]; reportHref?: string; judge?: { reason?: string } };
    expect(live.status).toBe('ended');
    expect(live.lines.length).toBeGreaterThan(0);
    expect(live.reportHref).toBe(state.last?.href);
    expect(live.judge?.reason).toMatch(/4 call/);
    const report = JSON.parse(await import('node:fs').then((fs) => fs.readFileSync(join(root, 'runs', state.last!.href!.split('/').pop()!, 'report.json'), 'utf8')));
    expect(report.summary.calls).toBe(4);
    expect(report.summary.origin).toBe('mock');
  });

  it('asks to confirm the call count for a real-target suite and enforces the max-calls cap', async () => {
    const base = { scenarios: ['01-book-table.yaml', '03-refund-request.yaml'], target: 'ws', ws_url: 'ws://127.0.0.1:1', judge: 'mock', runs: '2' };
    const over = await post('/dashboard/run-suite', form({ ...base, max_calls: '3' }));
    expect(over.status).toBe(400);
    expect(await over.text()).toMatch(/max calls is 3/);
    const ask = await post('/dashboard/run-suite', form({ ...base, max_calls: '4' }));
    expect(ask.status).toBe(200);
    const html = await ask.text();
    expect(html).toContain('Confirm 4 calls');
    expect(html).toContain('name="confirm_calls" value="4"');
    const wrong = await post('/dashboard/run-suite', form({ ...base, max_calls: '4', confirm_calls: '2' }));
    expect(wrong.status).toBe(200);
    expect(await wrong.text()).toContain('Confirm 4 calls');
  });

  it('creates a scenario from a template, and local upload works with sign-in off', async () => {
    const created = await post('/dashboard/scenarios/new', form({ name: 'Cancel a booking' }));
    expect(created.status).toBe(302);
    expect(existsSync(join(root, 'scenarios', 'cancel-a-booking.yaml'))).toBe(true);
    const page = await (await fetch(`${server.url}/dashboard/call-my-agent`)).text();
    expect(page).toContain('Cancel a booking');
    const up = await fetch(`${server.url}/api/runs`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'uploaded-1', summary: { generatedAt: new Date().toISOString(), scenarios: 0, calls: 0, passed: 0, failed: 0, passRate: null }, scenarios: [] }),
    });
    expect(up.status).toBe(200);
    expect(existsSync(join(root, 'runs', 'uploaded-1', 'report.json'))).toBe(true);
    const settings = await fetch(`${server.url}/dashboard/settings`, { redirect: 'manual' });
    expect(settings.headers.get('location')).toBe('/dashboard/setup');
  });
});

describe('dashboard in mock mode (serve --mock)', () => {
  beforeEach(() => boot(true));

  it('shows the banner on every page and keeps real targets off', async () => {
    for (const path of ['/dashboard', '/dashboard/runs', '/dashboard/call-my-agent', '/dashboard/run-suite', '/dashboard/live']) {
      const html = await (await fetch(`${server.url}${path}`)).text();
      expect(html, path).toContain('Mock mode: start without --mock to call real agents');
    }
    const html = await (await fetch(`${server.url}/dashboard/call-my-agent`)).text();
    expect(html).toMatch(/<option value="vapi" disabled/);
    const res = await post('/dashboard/call-my-agent', form({ scenario: '01-book-table.yaml', target: 'vapi', judge: 'mock' }));
    expect(res.status).toBe(400);
    expect(await res.text()).toContain('start without --mock');
  });
});
