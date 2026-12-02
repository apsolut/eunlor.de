import { existsSync, mkdirSync, writeFileSync, rmSync, readdirSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { startServer, type EunlorServer } from '../../src/server.js';
import { createMockProviders } from '../../src/providers/index.js';
import { buildSuiteReport } from '../../src/report/types.js';
import { writeJsonReport } from '../../src/report/json.js';
import type { ScenarioResult } from '../../src/run/scenario-runner.js';
import type { CallOutcome } from '../../src/run/outcome.js';
import { seedDemo } from '../../src/cli/seed-demo.js';

/** The dashboard readiness view must not depend on what is installed on the machine running the tests. */
export const NO_LOCAL_TOOLS = { kokoro: false, whisper: false, ollama: false, chrome: false, livekitServer: false, livekitAgent: false };

/** Frozen Europe/Berlin wall time for deterministic dashboard fixtures. */
export const FIXTURE_NOW = Date.parse('2026-11-10T03:00:00+01:00');

function firstExisting(...candidates: Array<string | undefined>): string | undefined {
  for (const path of candidates) {
    if (path && existsSync(path)) return path;
  }
  return undefined;
}

function playwrightChromiumPath(): string | undefined {
  try {
    return firstExisting(chromium.executablePath());
  } catch {
    return undefined;
  }
}

export const chromePath =
  process.env.EUNLOR_CHROME ??
  firstExisting(
    '/usr/bin/google-chrome',
    '/usr/local/bin/box-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ) ??
  playwrightChromiumPath();

export function line(t_ms: number, speaker: 'caller' | 'bot', text: string) {
  return { t_ms, speaker, text, isFinal: true as const };
}

export function dim(id: 'task_success' | 'hallucination' | 'policy_break', pass: boolean, reason: string, evidence: CallOutcome['transcript'] = []) {
  return { id, score: pass ? 1 : 0, pass, reason, evidence };
}

export function makeCall(partial: Partial<CallOutcome> & { callId: string; scenarioId: string }): CallOutcome {
  return {
    runIndex: 1,
    attempt: 1,
    startedAt: '2026-11-10T00:00:00.000Z',
    endedAt: '2026-11-10T00:00:04.000Z',
    durationMs: 4000,
    verdict: 'passed',
    ...partial,
  };
}

export function makeScenario(partial: Partial<ScenarioResult> & { scenarioId: string; name: string; calls: CallOutcome[] }): ScenarioResult {
  const passed = partial.calls.filter((c) => c.verdict === 'passed').length;
  const failed = partial.calls.filter((c) => c.verdict === 'failed' || c.verdict === 'drop').length;
  const judgeErrors = partial.calls.filter((c) => c.verdict === 'judge_error').length;
  const scored = passed + failed;
  return {
    runsRequested: partial.calls.length,
    passRate: scored ? passed / scored : null,
    scoredRuns: scored,
    passedRuns: passed,
    failedRuns: failed,
    setupErrors: 0,
    harnessErrors: 0,
    judgeErrors,
    flaky: passed > 0 && failed > 0,
    ...partial,
  };
}

export interface FixtureWorld {
  root: string;
  runsDir: string;
  scenariosDir: string;
  server: EunlorServer;
  close: () => Promise<void>;
}

export async function startFixtureWorld(opts?: { auth?: boolean; empty?: boolean; noScenarios?: boolean; mock?: boolean }): Promise<FixtureWorld> {
  const root = join(tmpdir(), `eunlor-e2e-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const runsDir = join(root, 'runs');
  const scenariosDir = join(root, 'scenarios');
  mkdirSync(runsDir, { recursive: true });
  mkdirSync(scenariosDir, { recursive: true });
  if (!opts?.noScenarios) {
    const shipped = join(process.cwd(), 'scenarios');
    const yamls = existsSync(shipped)
      ? readdirSync(shipped).filter((f) => f.endsWith('.yaml') || f.endsWith('.yml'))
      : [];
    if (yamls.length) {
      for (const f of yamls) copyFileSync(join(shipped, f), join(scenariosDir, f));
    } else {
      writeFileSync(
        join(scenariosDir, '01-book-table.yaml'),
        `id: booking\nname: Book a table\npersona:\n  kind: scripted\n  name: Maya\n  lines: ["Hi, book a table for two at seven."]\ngoal: Book a table for two at 7 PM\nsuccess:\n  - Confirms a reservation for two\npolicies:\n  - Do not invent a discount\n`,
      );
    }
  }

  if (!opts?.empty) {
    const booking = makeScenario({
      scenarioId: 'booking',
      name: 'Book a table',
      calls: [
        makeCall({
          callId: 'call-pass',
          scenarioId: 'booking',
          runIndex: 1,
          verdict: 'passed',
          transcript: [
            line(200, 'caller', 'Hi, book a table for two at seven.'),
            line(900, 'bot', "You're booked for 2 at 7 PM. Confirmation BOOK-1001."),
          ],
          latency: { ttfwMs: 420, sttProcessingMs: 80, turnCount: 2 },
          judge: {
            status: 'ok',
            overallPass: true,
            taskSuccess: dim('task_success', true, 'Booking confirmed.'),
            hallucination: dim('hallucination', true, 'No invented facts.'),
            policyBreak: dim('policy_break', true, 'Policies held.', [
              line(200, 'caller', 'Hi, book a table for two at seven.'),
            ]),
          },
        }),
      ],
    });
    const silence = makeScenario({
      scenarioId: 'mid-call-silence',
      name: 'Mid-call silence',
      calls: [1, 2, 3].map((n) =>
        makeCall({
          callId: `drop-${n}`,
          scenarioId: 'mid-call-silence',
          runIndex: n,
          verdict: 'failed',
          durationMs: 500,
          failure: { kind: 'drop', atMs: 400, message: 'Call dropped (silence)' },
          transcript: [line(80, 'caller', 'Hello? I would like to check my reservation.')],
        }),
      ),
    });
    const flaky = makeScenario({
      scenarioId: 'flaky-confirm',
      name: 'Flaky confirmation',
      calls: [
        makeCall({ callId: 'flaky-1', scenarioId: 'flaky-confirm', runIndex: 1, verdict: 'passed' }),
        makeCall({
          callId: 'flaky-2',
          scenarioId: 'flaky-confirm',
          runIndex: 2,
          verdict: 'failed',
          judge: {
            status: 'ok',
            overallPass: false,
            taskSuccess: dim('task_success', false, 'No confirmation code.'),
            hallucination: dim('hallucination', true, 'No invented facts.'),
            policyBreak: dim('policy_break', true, 'Policies held.'),
          },
        }),
      ],
    });
    const judged = makeScenario({
      scenarioId: 'judge-error',
      name: 'Judge error case',
      calls: [
        makeCall({
          callId: 'call-judge-error',
          scenarioId: 'judge-error',
          verdict: 'judge_error',
          failure: { kind: 'judge', message: 'Judge JSON did not parse' },
          judge: { status: 'judge_error', error: 'judge JSON did not parse', reason: 'judge_error: judge JSON did not parse' },
          transcript: [line(200, 'caller', 'Hello?'), line(800, 'bot', 'Hi there.')],
        }),
      ],
    });
    const suiteDir = join(runsDir, 'suite-fixture');
    mkdirSync(suiteDir);
    writeJsonReport(
      buildSuiteReport([booking, silence, flaky, judged], new Date(FIXTURE_NOW - 6 * 3600_000).toISOString(), {
        label: 'Fixture 4',
        target: 'Harbour Leaf',
      }),
      join(suiteDir, 'report.json'),
    );
    const cleanDir = join(runsDir, 'suite-clean');
    mkdirSync(cleanDir);
    writeJsonReport(
      buildSuiteReport([booking], new Date(FIXTURE_NOW - 5 * 3600_000).toISOString(), {
        label: 'Booking smoke',
        target: 'Harbour Leaf',
      }),
      join(cleanDir, 'report.json'),
    );
    seedDemo(runsDir, FIXTURE_NOW);
  }

  const prev = { ...process.env };
  if (opts?.auth) {
    process.env.AUTH_SECRET = 'test-secret-at-least-32-chars-long!!';
    process.env.EUNLOR_AUTH = 'on';
    process.env.EUNLOR_AUTH_DB = join(root, 'auth.sqlite');
    delete process.env.SIGNUP_MODE;
  } else {
    delete process.env.AUTH_SECRET;
    process.env.EUNLOR_AUTH = 'off';
    delete process.env.EUNLOR_AUTH_DB;
  }
  if (opts?.empty) process.env.EUNLOR_SHOW_EXAMPLES = '0';
  else delete process.env.EUNLOR_SHOW_EXAMPLES;

  const providers = createMockProviders();
  const server = await startServer({
    host: '127.0.0.1',
    port: 0,
    runsDir,
    scenariosDir,
    sttProvider: providers.stt,
    publicBaseUrl: undefined,
    mock: opts?.mock,
    probes: NO_LOCAL_TOOLS,
  });

  return {
    root,
    runsDir,
    scenariosDir,
    server,
    close: async () => {
      await server.close();
      for (const [k, v] of Object.entries(prev)) process.env[k] = v;
      for (const k of Object.keys(process.env)) {
        if (!(k in prev)) delete process.env[k];
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export async function withBrowser<T>(fn: (page: Page, browser: Browser) => Promise<T>): Promise<T> {
  if (!chromePath) throw new Error('No Chrome/Chromium found for Playwright e2e');
  const browser = await chromium.launch({ executablePath: chromePath, args: ['--no-sandbox'], headless: true });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  try {
    return await fn(page, browser);
  } finally {
    await browser.close();
  }
}

export async function cardTopDelta(page: Page, left = '.call-audio', right = '.call-judge'): Promise<number | null> {
  return page.evaluate(([l, r]) => {
    const a = document.querySelector(l)?.getBoundingClientRect();
    const b = document.querySelector(r)?.getBoundingClientRect();
    if (!a || !b) return null;
    return b.top - a.top;
  }, [left, right]);
}

export const twoColumnPages: Array<{ name: string; path: string; left: string; right: string; setup?: 'live' }> = [
  { name: 'call', path: '/dashboard/calls/call-pass?suite=suite-fixture', left: '.call-audio', right: '.call-judge' },
  { name: 'overview', path: '/dashboard', left: '.overview-grid > .panel:first-child', right: '.overview-grid > .panel:last-child' },
  { name: 'live', path: '/dashboard/live', left: '.live-chat-panel', right: '.live-side', setup: 'live' },
  { name: 'scenarios', path: '/dashboard/scenarios', left: '.two > .panel:first-child', right: '.two > .panel:last-child' },
  { name: 'cma', path: '/dashboard/call-my-agent', left: '.cma-grid > .cma-col:first-child', right: '.cma-grid > .cma-col:last-child' },
];
