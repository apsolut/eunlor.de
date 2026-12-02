/**
 * Places calls from the dashboard. It plans the request (validation and cost
 * guards), then runs it through the same code the CLI uses: `runSuite` for
 * mock, demo, ws://, LiveKit and VAPI, and `runTwilioLiveCall` for phone
 * numbers. Progress is pushed into the LiveHub so /dashboard/live shows it.
 */
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { LiveHub } from '../live/session.js';
import type { LiveObserver } from '../run/live-observer.js';
import { isValidE164, type TargetKind, type TargetReadiness } from '../run/readiness.js';
import { loadScenarioFile } from '../scenario/load.js';
import { isSafeSegment } from '../security/http.js';
import type { EunlorServer } from '../server.js';

/** Hard ceiling for calls placed from the UI in one request, whatever the form says. */
export const UI_MAX_CALLS = 8;
/** Per-call cap in seconds for real targets placed from the UI. */
export const UI_CALL_SECONDS = 60;
export const UI_MAX_RUNS_PER_SCENARIO = 5;

export type JudgeChoice = 'mock' | 'auto' | 'ollama';

export interface CallRequest {
  kind: TargetKind;
  /** `mock` or `mock:buggy-refund` when kind is mock. */
  mockVariant?: string;
  mode: 'single' | 'suite';
  /** Scenario file names inside the scenarios directory. */
  scenarios: string[];
  judge: JudgeChoice;
  runs: number;
  maxCalls: number;
  phone?: string;
  assistantId?: string;
  wsUrl?: string;
  /** Echo of the call count the user confirmed. */
  confirmCalls?: number;
}

export interface CallPlan {
  /** Target string understood by `runSuite` (empty for phone). */
  target: string;
  label: string;
  totalCalls: number;
  scenarios: string[];
  runs: number;
  maxCalls: number;
  judge: JudgeChoice;
  /** Real calls that can bill a third-party account. */
  paid: boolean;
  /** True when this plan needs the user to type/confirm the call count. */
  needsConfirm: boolean;
  /** Upper bound on talk time, seconds. */
  maxSeconds: number;
  /** Mock and demo calls finish in seconds and are shown as a finished run. */
  instant: boolean;
  /** Destination for phone calls (never logged or put in state). */
  phone?: string;
}

export type PlanResult = { ok: true; plan: CallPlan } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function planCall(
  req: CallRequest,
  readiness: TargetReadiness[],
  env: NodeJS.ProcessEnv,
  availableScenarios: string[],
): PlanResult {
  const target = readiness.find((r) => r.kind === req.kind);
  if (!target) return { ok: false, error: `Unknown target "${req.kind}".` };
  if (!target.ready) {
    return { ok: false, error: `${target.label} is not ready: ${target.missing.join('; ')}` };
  }
  if (!req.scenarios.length) return { ok: false, error: 'Pick at least one scenario.' };
  for (const f of req.scenarios) {
    if (!isSafeSegment(f) || !availableScenarios.includes(f)) return { ok: false, error: `Unknown scenario file "${f}".` };
  }
  const single = req.mode === 'single';
  if (single && req.scenarios.length !== 1) return { ok: false, error: 'A single call needs exactly one scenario.' };
  const runs = single ? 1 : Math.max(1, Math.min(UI_MAX_RUNS_PER_SCENARIO, Math.floor(req.runs || 1)));
  const totalCalls = req.scenarios.length * runs;
  const realTarget = req.kind !== 'mock' && req.kind !== 'demo';
  const maxCalls = single ? 1 : Math.max(1, Math.min(UI_MAX_CALLS, Math.floor(req.maxCalls || UI_MAX_CALLS)));
  if (realTarget && totalCalls > UI_MAX_CALLS) {
    return { ok: false, error: `That is ${totalCalls} calls. The dashboard places at most ${UI_MAX_CALLS} real calls per request; pick fewer scenarios or runs.` };
  }
  if (realTarget && totalCalls > maxCalls) {
    return { ok: false, error: `That is ${totalCalls} calls but max calls is ${maxCalls}. Raise max calls or pick fewer scenarios.` };
  }

  let targetStr = '';
  let phone: string | undefined;
  let label = target.label;
  switch (req.kind) {
    case 'mock':
      targetStr = req.mockVariant === 'mock:buggy-refund' ? 'mock:buggy-refund' : 'mock';
      label = targetStr;
      break;
    case 'demo':
      targetStr = 'demo';
      break;
    case 'livekit':
      targetStr = 'livekit';
      break;
    case 'vapi': {
      const id = (req.assistantId?.trim() || env.VAPI_ASSISTANT_ID?.trim() || '').toLowerCase();
      if (!UUID.test(id)) return { ok: false, error: 'Enter the VAPI assistant id (a UUID), or set VAPI_ASSISTANT_ID in .env.' };
      targetStr = `vapi:${id}`;
      label = `VAPI ${id.slice(0, 8)}…`;
      break;
    }
    case 'ws': {
      const url = req.wsUrl?.trim() ?? '';
      if (!/^wss?:\/\/[^\s]+$/i.test(url)) return { ok: false, error: 'Enter a ws:// or wss:// URL.' };
      targetStr = url;
      label = url;
      break;
    }
    case 'phone': {
      const to = (req.phone ?? '').replace(/[\s()-]/g, '');
      if (!isValidE164(to)) return { ok: false, error: 'Enter the number in E.164 format, e.g. +4915112345678.' };
      if (to === (env.TWILIO_FROM_NUMBER ?? '').replace(/\s/g, '')) {
        return { ok: false, error: 'That is your own Twilio number. Self-test calls are CLI-only (eunlor call).' };
      }
      targetStr = '';
      label = `Phone ${maskPhone(to)}`;
      phone = to;
      break;
    }
  }
  return {
    ok: true,
    plan: {
      target: targetStr,
      label,
      totalCalls,
      scenarios: req.scenarios,
      runs,
      maxCalls,
      judge: req.judge,
      paid: target.paid,
      needsConfirm: !single && realTarget,
      maxSeconds: realTarget ? totalCalls * UI_CALL_SECONDS : 0,
      instant: !realTarget && single,
      phone,
    },
  };
}

export function maskPhone(n: string): string {
  return n.length <= 6 ? n : `${n.slice(0, 4)}…${n.slice(-2)}`;
}

export interface CallState {
  busy: boolean;
  label?: string;
  startedAt?: string;
  total?: number;
  done?: number;
  last?: { finishedAt: string; ok: boolean; error?: string; href?: string; label: string };
}

export interface CallControllerOptions {
  runsDir: string;
  scenariosDir: string;
  liveHub: LiveHub;
  getServer: () => EunlorServer | undefined;
  env?: NodeJS.ProcessEnv;
}

export class CallController {
  private state: CallState = { busy: false };
  private abort?: AbortController;

  constructor(private readonly opts: CallControllerOptions) {}

  snapshot(): CallState {
    return structuredClone(this.state);
  }

  get busy(): boolean {
    return this.state.busy;
  }

  cancel(): void {
    this.abort?.abort();
  }

  /** Start in the background. Returns once the call is registered; progress shows on /dashboard/live. */
  startBackground(plan: CallPlan): { ok: true } | { ok: false; error: string } {
    if (this.state.busy) return { ok: false, error: 'A call is already running. Wait for it to finish or stop it on the Live call page.' };
    this.begin(plan);
    this.opts.liveHub.notify({ kind: 'info', text: `Starting ${plan.label}… the transcript appears here when the call connects.` });
    void this.execute(plan).catch(() => undefined);
    return { ok: true };
  }

  /** Run to completion (mock/demo single calls); resolves to the suite id when there is one. */
  async runToEnd(plan: CallPlan): Promise<{ ok: true; href?: string } | { ok: false; error: string }> {
    if (this.state.busy) return { ok: false, error: 'A call is already running. Wait for it to finish or stop it on the Live call page.' };
    this.begin(plan);
    const href = await this.execute(plan);
    const last = this.state.last;
    if (last && !last.ok) return { ok: false, error: last.error ?? 'The call failed.' };
    return { ok: true, href };
  }

  private begin(plan: CallPlan): void {
    this.abort = new AbortController();
    this.state = { busy: true, label: plan.label, startedAt: new Date().toISOString(), total: plan.totalCalls, done: 0, last: this.state.last };
  }

  private finish(label: string, ok: boolean, error?: string, href?: string): void {
    this.state = {
      busy: false,
      last: { finishedAt: new Date().toISOString(), ok, error, href, label },
    };
    this.abort = undefined;
  }

  private async execute(plan: CallPlan): Promise<string | undefined> {
    const { liveHub } = this.opts;
    const env = this.opts.env ?? process.env;
    try {
      if (plan.target === '' ) return await this.executePhone(plan, env);
      return await this.executeSuite(plan);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      liveHub.notify({ kind: 'error', text: `${plan.label}: ${message}` });
      this.finish(plan.label, false, message);
      return undefined;
    }
  }

  private async executeSuite(plan: CallPlan): Promise<string | undefined> {
    const { runSuite } = await import('../run/suite.js');
    const { liveHub, scenariosDir, runsDir } = this.opts;
    let suitePath: string;
    let tmp: string | undefined;
    const all = readdirSync(scenariosDir).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml')).sort();
    if (plan.scenarios.length === 1) suitePath = join(scenariosDir, plan.scenarios[0]!);
    else if (plan.scenarios.length === all.length && plan.scenarios.every((f) => all.includes(f))) suitePath = scenariosDir;
    else {
      tmp = mkdtempSync(join(tmpdir(), 'eunlor-suite-'));
      for (const f of plan.scenarios) copyFileSync(join(scenariosDir, f), join(tmp, f));
      suitePath = tmp;
    }
    const observer = this.observer();
    try {
      const result = await runSuite({
        suitePath,
        target: plan.target,
        judge: plan.judge,
        runsDir,
        runs: plan.runs,
        exactRuns: true,
        maxCalls: plan.maxCalls,
        maxCallSeconds: UI_CALL_SECONDS,
        live: observer,
        signal: this.abort?.signal,
      });
      const suiteId = result.outDir.split(/[/\\]/).pop()!;
      const href = `/dashboard/runs/${encodeURIComponent(suiteId)}`;
      const s = result.report.summary;
      const lastGoalsOk = liveHub.state.status !== 'idle';
      if (lastGoalsOk) {
        liveHub.end({
          reportHref: href,
          judge: { status: 'scored', overallPass: s.failed === 0 && s.passed > 0, reason: `${s.passed} passed, ${s.failed} failed, ${s.setupErrors + s.harnessErrors + s.judgeErrors} errors across ${s.calls} call(s).` },
        });
      }
      const errors = result.report.scenarios.flatMap((sc) => sc.calls).filter((c) => c.verdict === 'setup_error' || c.verdict === 'harness_error');
      const firstError = errors[0]?.failure?.message;
      this.finish(plan.label, errors.length === 0, firstError, href);
      if (firstError && s.passed + s.failed === 0) liveHub.notify({ kind: 'error', text: `${plan.label}: ${firstError}` });
      return href;
    } finally {
      if (tmp) rmSync(tmp, { recursive: true, force: true });
    }
  }

  private async executePhone(plan: CallPlan, env: NodeJS.ProcessEnv): Promise<string | undefined> {
    const { liveHub, scenariosDir, runsDir } = this.opts;
    const server = this.opts.getServer();
    if (!server) throw new Error('The dashboard server is not ready yet.');
    const { runTwilioLiveCall } = await import('../run/twilio-live.js');
    const to = plan.phone ?? '';
    if (!to) throw new Error('No phone number supplied.');
    let lastHref: string | undefined;
    let firstError: string | undefined;
    for (const file of plan.scenarios) {
      for (let run = 0; run < plan.runs; run++) {
        if (this.abort?.signal.aborted) break;
        const scenarioPath = join(scenariosDir, file);
        liveHub.notify({ kind: 'info', text: `Dialling ${plan.label}… the transcript appears here when the call connects.` });
        try {
          const result = await runTwilioLiveCall({
            to,
            publicBaseUrl: (env.PUBLIC_BASE_URL ?? '').trim(),
            scenarioPath,
            timeoutMs: UI_CALL_SECONDS * 1000,
            timeLimitSec: UI_CALL_SECONDS,
            judge: plan.judge,
            runsDir,
            server,
            host: server.host === '0.0.0.0' ? '127.0.0.1' : server.host,
            port: server.port,
          });
          lastHref = `/dashboard/calls/${encodeURIComponent(result.callId)}`;
          if (!result.connected) {
            firstError ??= result.refusalMessage ?? `The call did not connect (status ${result.status}).`;
            liveHub.notify({ kind: 'error', text: firstError });
          } else {
            const j = result.judge as { taskSuccess?: { reason?: string }; hallucination?: { reason?: string }; policyBreak?: { reason?: string }; reason?: string; status?: string } | undefined;
            server.endLive({
              reportHref: lastHref,
              judge: {
                status: j?.status ?? 'scored',
                overallPass: result.overallPass,
                taskSuccess: j?.taskSuccess?.reason,
                hallucination: j?.hallucination?.reason,
                policyBreak: j?.policyBreak?.reason,
                reason: j?.reason,
              },
            });
          }
        } catch (err) {
          firstError ??= err instanceof Error ? err.message : String(err);
          liveHub.notify({ kind: 'error', text: `${plan.label}: ${firstError}` });
          break;
        }
        this.state.done = (this.state.done ?? 0) + 1;
      }
    }
    this.finish(plan.label, !firstError, firstError, lastHref);
    return lastHref;
  }

  private observer(): LiveObserver {
    const { liveHub } = this.opts;
    let startedAt = 0;
    const callIdRef: { id: string } = { id: '' };
    return {
      callStart: (m) => {
        startedAt = Date.now();
        callIdRef.id = m.callId;
        liveHub.start({
          callId: m.callId,
          scenario: m.scenario,
          persona: m.persona,
          target: m.target,
          goals: (m.success ?? []).map((text, i) => ({ id: `g${i}`, text, status: 'pending' as const })),
        });
      },
      line: (l) => {
        liveHub.ingestTranscript({
          callId: callIdRef.id,
          speaker: l.speaker,
          text: l.text,
          isFinal: l.isFinal !== false,
          t_ms: l.t_ms,
          ts: new Date(startedAt + Math.max(0, l.t_ms)).toISOString(),
        });
      },
      callEnd: (e) => {
        for (const g of liveHub.state.goals) if (g.status === 'pending') g.status = e.pass ? 'done' : g.status;
        liveHub.end({ judge: { status: e.pass ? 'scored' : 'failed', overallPass: e.pass, reason: e.reason } });
        this.state.done = (this.state.done ?? 0) + 1;
      },
    };
  }
}

export function listScenarioFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml')).sort();
}

/** Validate a scenario file parses; used to keep broken YAML out of a paid run. */
export function scenarioParses(dir: string, file: string): string | undefined {
  try {
    loadScenarioFile(join(dir, file));
    return undefined;
  } catch (err) {
    return `${file}: ${err instanceof Error ? err.message : String(err)}`;
  }
}
