import { describe, expect, it } from 'vitest';
import { evaluateReadiness, isValidE164, type Probes } from '../src/run/readiness.js';
import { planCall, UI_CALL_SECONDS, UI_MAX_CALLS, type CallRequest } from '../src/dashboard/calls.js';

const allProbes: Probes = { kokoro: true, whisper: true, ollama: true, chrome: true, livekitServer: true, livekitAgent: true };
const files = ['01-book-table.yaml', '02-cancel.yaml', '03-refund.yaml'];
const UUID = 'e1d3c96e-00c8-4763-88b0-bc2f9f277df5';

const readyEnv = {
  TWILIO_ACCOUNT_SID: 'ACsecretsid',
  TWILIO_AUTH_TOKEN: 'secret-token-value',
  TWILIO_FROM_NUMBER: '+4930111111',
  PUBLIC_BASE_URL: 'https://abc.ngrok.app',
  VAPI_PUBLIC_KEY: 'pk-secret-value',
} as NodeJS.ProcessEnv;

function req(partial: Partial<CallRequest>): CallRequest {
  return { kind: 'mock', mode: 'single', scenarios: [files[0]!], judge: 'mock', runs: 1, maxCalls: 1, ...partial };
}

describe('target readiness', () => {
  it('reports which keys are set without ever returning their values', () => {
    const rows = evaluateReadiness(readyEnv, allProbes);
    const json = JSON.stringify(rows);
    for (const secret of ['ACsecretsid', 'secret-token-value', 'pk-secret-value', 'abc.ngrok.app']) {
      expect(json).not.toContain(secret);
    }
    const phone = rows.find((r) => r.kind === 'phone')!;
    expect(phone.ready).toBe(true);
    expect(phone.keys.map((k) => `${k.name}:${k.set}`)).toContain('TWILIO_AUTH_TOKEN:true');
  });

  it('greys out targets with missing keys or tools and says why', () => {
    const rows = evaluateReadiness({} as NodeJS.ProcessEnv, { ...allProbes, kokoro: false, chrome: false, livekitServer: false });
    const by = Object.fromEntries(rows.map((r) => [r.kind, r]));
    expect(by.mock!.ready).toBe(true);
    expect(by.demo!.ready).toBe(true);
    expect(by.phone!.ready).toBe(false);
    expect(by.phone!.missing.join(' ')).toMatch(/TWILIO_ACCOUNT_SID/);
    expect(by.phone!.missing.join(' ')).toMatch(/PUBLIC_BASE_URL/);
    expect(by.phone!.missing.join(' ')).toMatch(/Kokoro/);
    expect(by.vapi!.missing.join(' ')).toMatch(/VAPI_PUBLIC_KEY/);
    expect(by.vapi!.missing.join(' ')).toMatch(/Chrome/);
    expect(by.livekit!.missing.join(' ')).toMatch(/livekit-server/);
  });

  it('validates E.164', () => {
    expect(isValidE164('+4915112345678')).toBe(true);
    expect(isValidE164('015112345678')).toBe(false);
    expect(isValidE164('+0123456')).toBe(false);
  });
});

describe('planCall cost guards', () => {
  const readiness = evaluateReadiness(readyEnv, allProbes);

  it('refuses a target that is not ready', () => {
    const r = planCall(req({ kind: 'phone', phone: '+4915112345678' }), evaluateReadiness({} as NodeJS.ProcessEnv, allProbes), {}, files);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/not ready/);
  });

  it('wires a phone call: one call, E.164 only, never the own number', () => {
    const ok = planCall(req({ kind: 'phone', phone: '+49 1511 2345678' }), readiness, readyEnv, files);
    expect(ok.ok && ok.plan.totalCalls).toBe(1);
    expect(ok.ok && ok.plan.paid).toBe(true);
    expect(ok.ok && ok.plan.phone).toBe('+4915112345678');
    expect(ok.ok && ok.plan.label).not.toContain('4915112345678');
    expect(planCall(req({ kind: 'phone', phone: '0151' }), readiness, readyEnv, files).ok).toBe(false);
    expect(planCall(req({ kind: 'phone', phone: '+4930111111' }), readiness, readyEnv, files).ok).toBe(false);
  });

  it('wires VAPI from the form id or VAPI_ASSISTANT_ID, UUID only', () => {
    const a = planCall(req({ kind: 'vapi', assistantId: UUID.toUpperCase() }), readiness, readyEnv, files);
    expect(a.ok && a.plan.target).toBe(`vapi:${UUID}`);
    const b = planCall(req({ kind: 'vapi' }), readiness, { ...readyEnv, VAPI_ASSISTANT_ID: UUID }, files);
    expect(b.ok && b.plan.target).toBe(`vapi:${UUID}`);
    expect(planCall(req({ kind: 'vapi' }), readiness, readyEnv, files).ok).toBe(false);
    expect(planCall(req({ kind: 'vapi', assistantId: 'not-a-uuid' }), readiness, readyEnv, files).ok).toBe(false);
  });

  it('wires LiveKit and ws://, and rejects other URL schemes', () => {
    const lk = planCall(req({ kind: 'livekit' }), readiness, readyEnv, files);
    expect(lk.ok && lk.plan.target).toBe('livekit');
    const ws = planCall(req({ kind: 'ws', wsUrl: 'ws://127.0.0.1:8765' }), readiness, readyEnv, files);
    expect(ws.ok && ws.plan.target).toBe('ws://127.0.0.1:8765');
    expect(planCall(req({ kind: 'ws', wsUrl: 'http://example.com' }), readiness, readyEnv, files).ok).toBe(false);
  });

  it('a single call is always exactly one call, whatever runs says', () => {
    const r = planCall(req({ kind: 'vapi', assistantId: UUID, runs: 5, maxCalls: 8 }), readiness, readyEnv, files);
    expect(r.ok && r.plan.totalCalls).toBe(1);
    expect(r.ok && r.plan.maxCalls).toBe(1);
    expect(planCall(req({ kind: 'vapi', assistantId: UUID, scenarios: files }), readiness, readyEnv, files).ok).toBe(false);
  });

  it('suite: calls = scenarios x runs, capped by max calls and the UI ceiling, and needs confirmation', () => {
    const suite = (p: Partial<CallRequest>) =>
      planCall(req({ kind: 'vapi', assistantId: UUID, mode: 'suite', scenarios: files, runs: 2, maxCalls: 6, ...p }), readiness, readyEnv, files);
    const ok = suite({});
    expect(ok.ok && ok.plan.totalCalls).toBe(6);
    expect(ok.ok && ok.plan.needsConfirm).toBe(true);
    expect(ok.ok && ok.plan.maxSeconds).toBe(6 * UI_CALL_SECONDS);
    const over = suite({ maxCalls: 5 });
    expect(over.ok).toBe(false);
    if (!over.ok) expect(over.error).toMatch(/max calls is 5/);
    const tooMany = suite({ runs: 5, maxCalls: 99 });
    expect(tooMany.ok).toBe(false);
    if (!tooMany.ok) expect(tooMany.error).toContain(String(UI_MAX_CALLS));
  });

  it('mock suites need no confirmation and unknown scenario files are rejected', () => {
    const m = planCall(req({ kind: 'mock', mode: 'suite', scenarios: files, runs: 2 }), readiness, readyEnv, files);
    expect(m.ok && m.plan.needsConfirm).toBe(false);
    expect(planCall(req({ scenarios: ['../etc/passwd'] }), readiness, readyEnv, files).ok).toBe(false);
    expect(planCall(req({ scenarios: [] }), readiness, readyEnv, files).ok).toBe(false);
  });
});
