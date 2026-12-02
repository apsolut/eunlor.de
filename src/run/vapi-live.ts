/**
 * VAPI web-call suite: real calls against a VAPI assistant over WebRTC (billed
 * against the account's credits). Persona TTS in, agent audio out, whisper
 * transcript, TTFW / barge-in, and the usual judge scorecard.
 *
 * Cost guards: one run per scenario unless asked, no setup retries, a hard
 * per-call time cap, and a per-suite call cap.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VapiWebAdapter } from '../adapters/vapi-web.js';
import { loadVapiWebConfig, VAPI_DEFAULT_MAX_CALLS, type VendorTranscriptLine } from '../adapters/vapi-web-config.js';
import type { AgentAudioCapture } from '../adapters/agent-frames.js';
import { pcm16ToWav } from '../audio/mulaw.js';
import { loadSuite } from '../scenario/load.js';
import { KokoroTtsProvider, kokoroAvailable } from '../tts/kokoro.js';
import { whisperCppAvailable } from '../stt/whisper-cpp.js';
import { createJudge } from '../judge/index.js';
import { buildSuiteReport } from '../report/types.js';
import { writeJsonReport } from '../report/json.js';
import { writeJunitReport } from '../report/junit.js';
import { writeMarkdownReport } from '../report/markdown.js';
import { writeHtmlReport } from '../report/html.js';
import type { ScenarioSpecFile } from '../scenario/types.js';
import type { JudgeProvider } from '../judge/types.js';
import { runScenario, type CallExecution, type ScenarioResult } from './scenario-runner.js';
import { converse, scoreCall } from './audio-call.js';
import type { SuiteRunOptions, SuiteRunResult } from './suite.js';
import { observeCall } from './live-observer.js';
import type { TranscriptLine } from './outcome.js';

export interface VapiSuiteOptions extends SuiteRunOptions {
  assistantId?: string;
}

export class VapiCallBudgetError extends Error {
  constructor(max: number) {
    super(`VAPI call budget of ${max} calls reached; refusing to start another real call.`);
  }
}

export async function runVapiSuite(opts: VapiSuiteOptions): Promise<SuiteRunResult> {
  if (!(await kokoroAvailable())) throw new Error('Kokoro TTS is required for a VAPI run. Run scripts/setup-local.sh.');
  if (!whisperCppAvailable()) throw new Error('whisper.cpp is required for a VAPI run. Run scripts/setup-local.sh.');

  const config = loadVapiWebConfig(process.env, { assistantId: opts.assistantId, maxCallSeconds: opts.maxCallSeconds });
  const scenarios = loadSuite(opts.suitePath);
  const judge = await createJudge(opts.judge ?? 'mock', { model: opts.judgeModel, fast: opts.fast });
  const maxCalls = opts.maxCalls ?? VAPI_DEFAULT_MAX_CALLS;
  const outDir = join(opts.runsDir ?? join(process.cwd(), 'runs'), `suite-${stamp()}`);
  mkdirSync(join(outDir, 'calls'), { recursive: true });

  const budget = { used: 0, max: maxCalls };
  const results: ScenarioResult[] = [];
  for (const scenario of scenarios) {
    results.push(
      await runScenario(
        { id: scenario.id, name: scenario.name, runs: scenario.runs },
        async ({ runIndex, callId }) =>
          observeCall(
            opts.live,
            { callId, scenario: scenario.name, persona: scenario.persona.name, target: `VAPI ${config.assistantId.slice(0, 8)}…`, success: scenario.success },
            (onLine) => executeVapiScenario(scenario, { config, judge, runIndex, budget, outDir, sleep: opts.sleep, onLine, signal: opts.signal }),
          ),
        {
          runs: opts.runs ?? scenario.runs ?? 1,
          exactRuns: true,
          retries: 0,
          sleep: opts.sleep ?? (async () => undefined),
        },
      ),
    );
  }

  const report = buildSuiteReport(results, undefined, {
    origin: 'live',
    label: opts.label ?? 'VAPI web call',
    target: opts.targetName ?? 'VAPI assistant',
  });
  writeJsonReport(report, join(outDir, 'report.json'));
  writeJunitReport(report, join(outDir, 'junit.xml'));
  writeMarkdownReport(report, join(outDir, 'comment.md'));
  writeHtmlReport(report, join(outDir, 'report.html'));
  writeFileSync(
    join(outDir, 'summary.txt'),
    `passRate=${report.summary.passRate}\ncalls=${report.summary.calls}\nvapiCallsStarted=${budget.used}\ntarget=vapi\n`,
  );
  return { report, outDir };
}

async function executeVapiScenario(
  scenario: ScenarioSpecFile,
  ctx: {
    config: ReturnType<typeof loadVapiWebConfig>;
    judge: JudgeProvider;
    runIndex: number;
    budget: { used: number; max: number };
    outDir: string;
    sleep?: (ms: number) => Promise<void>;
    onLine?: (line: TranscriptLine) => void;
    signal?: AbortSignal;
  },
): Promise<CallExecution> {
  if (ctx.signal?.aborted) throw new Error('Stopped from the dashboard before the call started.');
  if (ctx.budget.used >= ctx.budget.max) throw new VapiCallBudgetError(ctx.budget.max);
  ctx.budget.used += 1;

  const tts = new KokoroTtsProvider({ voice: scenario.persona.voice ?? 'af_heart' });
  const adapter = new VapiWebAdapter({ config: ctx.config });
  const t0 = Date.now();
  const capCutoffMs = Math.max(5_000, ctx.config.maxCallSeconds * 1000 - 8_000);
  let result: Awaited<ReturnType<typeof converse>> | undefined;
  let vendor: VendorTranscriptLine[] = [];
  let recording: AgentAudioCapture | undefined;

  try {
    await adapter.connect();
    const callStart = adapter.connectedAtMs ?? Date.now();
    result = await converse(adapter, scenario, {
      t0,
      tts,
      sleep: ctx.sleep,
      greeting: { afterMs: callStart, timeoutMs: 12_000, silenceMs: 1_200 },
      outOfTime: () => adapter.elapsedMs() >= capCutoffMs || Boolean(ctx.signal?.aborted),
      onLine: ctx.onLine,
      fallbackText: (capture) => {
        const from = (capture.firstAudioAtMs ?? 0) - 500;
        const to = (capture.lastAudioAtMs ?? Date.now()) + 3_000;
        const text = adapter
          .vendorTranscript()
          .filter((l) => l.role === 'assistant' && l.atMs >= from && l.atMs <= to)
          .map((l) => l.text)
          .join(' ');
        return text || undefined;
      },
    });
  } finally {
    vendor = adapter.vendorTranscript();
    recording = adapter.allAgentFrames();
    await adapter.close();
    saveArtifacts(ctx.outDir, scenario.id, ctx.runIndex, adapter.callId, recording, vendor);
  }

  const durationMs = Date.now() - t0;
  const transcript = result.transcript;
  const latency = {
    ttfwMs: result.ttfwMs,
    sttProcessingMs: result.sttMs,
    bargeInMs: result.bargeInMs,
    turnCount: transcript.length,
    audioDurationMs: durationMs,
  };
  return scoreCall(ctx.judge, scenario, transcript, latency, durationMs);
}

function saveArtifacts(
  outDir: string,
  scenarioId: string,
  runIndex: number,
  callId: string | undefined,
  recording: AgentAudioCapture | undefined,
  vendor: VendorTranscriptLine[],
): void {
  const dir = join(outDir, 'calls', `${scenarioId}-run${runIndex}`);
  mkdirSync(dir, { recursive: true });
  if (recording && recording.pcm.length > 0) {
    writeFileSync(join(dir, 'agent.wav'), pcm16ToWav(recording.pcm, recording.sampleRate));
  }
  writeFileSync(join(dir, 'vendor-transcript.json'), JSON.stringify({ vapiCallId: callId, lines: vendor }, null, 2));
}

function stamp(): string {
  return new Date().toISOString().replaceAll(':', '').replaceAll('.', '-');
}
