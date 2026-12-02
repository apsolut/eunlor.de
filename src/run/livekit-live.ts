/**
 * LiveKit WebRTC suite: persona TTS into a room, agent audio back, whisper
 * transcript, TTFW / barge-in, and the usual judge scorecard.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { LiveKitAdapter } from '../adapters/livekit.js';
import { loadLiveKitConfig } from '../adapters/livekit-config.js';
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
import type { TranscriptLine } from './outcome.js';
import { runScenario, type CallExecution, type ScenarioResult } from './scenario-runner.js';
import { converse, scoreCall } from './audio-call.js';
import type { SuiteRunOptions, SuiteRunResult } from './suite.js';
import { observeCall } from './live-observer.js';
import { spawnLiveKitAgent, spawnLiveKitServer, stopChild } from './livekit-target.js';
import type { ScenarioSpecFile } from '../scenario/types.js';
import type { JudgeProvider } from '../judge/types.js';

export interface LiveKitSuiteOptions extends SuiteRunOptions {
  url?: string;
  room?: string;
  spawnServer?: boolean;
  spawnAgent?: boolean;
  brain?: 'rule' | 'ollama';
}

export async function runLiveKitSuite(opts: LiveKitSuiteOptions): Promise<SuiteRunResult> {
  if (!(await kokoroAvailable())) {
    throw new Error('Kokoro TTS is required for a LiveKit run. Run scripts/setup-local.sh.');
  }
  if (!whisperCppAvailable()) {
    throw new Error('whisper.cpp is required for a LiveKit run. Run scripts/setup-local.sh.');
  }

  const config = loadLiveKitConfig(process.env, { url: opts.url, room: opts.room });
  const scenarios = loadSuite(opts.suitePath);
  const judge = await createJudge(opts.judge ?? 'mock', { model: opts.judgeModel, fast: opts.fast });
  const spawnServer = opts.spawnServer ?? true;
  const spawnAgent = opts.spawnAgent ?? true;
  const brain = opts.brain ?? 'rule';

  let server: ChildProcess | undefined;
  if (spawnServer) {
    server = await spawnLiveKitServer(config.url);
  }

  const results: ScenarioResult[] = [];
  try {
    for (const scenario of scenarios) {
      const result = await runScenario(
        { id: scenario.id, name: scenario.name, runs: scenario.runs },
        async ({ runIndex, callId }) =>
          observeCall(
            opts.live,
            { callId, scenario: scenario.name, persona: scenario.persona.name, target: 'LiveKit (local dev server)', success: scenario.success },
            (onLine) =>
              executeLiveKitScenario(scenario, {
                config,
                judge,
                runIndex,
                spawnAgent,
                brain,
                sleep: opts.sleep,
                onLine,
                signal: opts.signal,
              }),
          ),
        { runs: opts.runs ?? scenario.runs ?? 1, exactRuns: opts.exactRuns, sleep: opts.sleep ?? (async () => undefined) },
      );
      results.push(result);
    }
  } finally {
    stopChild(server);
  }

  const report = buildSuiteReport(results, undefined, {
    origin: 'live',
    label: opts.label ?? 'LiveKit WebRTC',
    target: opts.targetName ?? 'Harbour Leaf (LiveKit)',
  });
  const outDir = join(opts.runsDir ?? join(process.cwd(), 'runs'), `suite-${stamp()}`);
  mkdirSync(outDir, { recursive: true });
  writeJsonReport(report, join(outDir, 'report.json'));
  writeJunitReport(report, join(outDir, 'junit.xml'));
  writeMarkdownReport(report, join(outDir, 'comment.md'));
  writeHtmlReport(report, join(outDir, 'report.html'));
  writeFileSync(
    join(outDir, 'summary.txt'),
    `passRate=${report.summary.passRate}\ncalls=${report.summary.calls}\ntarget=livekit\n`,
  );
  return { report, outDir };
}

async function executeLiveKitScenario(
  scenario: ScenarioSpecFile,
  ctx: {
    config: ReturnType<typeof loadLiveKitConfig>;
    judge: JudgeProvider;
    runIndex: number;
    spawnAgent: boolean;
    brain: 'rule' | 'ollama';
    sleep?: (ms: number) => Promise<void>;
    onLine?: (line: TranscriptLine) => void;
    signal?: AbortSignal;
  },
): Promise<CallExecution> {
  if (ctx.signal?.aborted) throw new Error('Stopped from the dashboard before the call started.');
  const room = ctx.config.room?.trim() || `eunlor-${scenario.id}-${ctx.runIndex}-${Date.now().toString(36)}`;
  const tts = new KokoroTtsProvider({ voice: scenario.persona.voice ?? 'af_heart' });
  const adapter = new LiveKitAdapter({
    url: ctx.config.url,
    apiKey: ctx.config.apiKey,
    apiSecret: ctx.config.apiSecret,
    room,
  });
  let agent: ChildProcess | undefined;
  const transcript: TranscriptLine[] = [];
  const t0 = Date.now();
  let ttfwMs: number | undefined;
  let bargeInMs: number | undefined;
  let lastSttMs = 0;

  try {
    await adapter.connect();
    if (ctx.spawnAgent) {
      agent = await spawnLiveKitAgent({
        config: { ...ctx.config, room },
        room,
        brain: ctx.brain,
      });
    }
    await adapter.waitForAgent(25_000);

    const result = await converse(adapter, scenario, {
      t0,
      tts,
      sleep: ctx.sleep,
      whisperPrompt: 'Harbour Leaf. Booking. Confirmation BOOK.',
      outOfTime: () => Boolean(ctx.signal?.aborted),
      onLine: ctx.onLine,
    });
    transcript.push(...result.transcript);
    ttfwMs = result.ttfwMs;
    bargeInMs = result.bargeInMs;
    lastSttMs = result.sttMs;
  } finally {
    stopChild(agent);
    await adapter.close();
  }

  const durationMs = Date.now() - t0;
  const latency = { ttfwMs, sttProcessingMs: lastSttMs, bargeInMs, turnCount: transcript.length, audioDurationMs: durationMs };
  return scoreCall(ctx.judge, scenario, transcript, latency, durationMs);
}

function stamp(): string {
  return new Date().toISOString().replaceAll(':', '').replaceAll('.', '-');
}

/** Exposed for tests that want to write a WAV of captured agent audio. */
export function agentCaptureWav(pcm: Int16Array, sampleRate: number): Buffer {
  return pcm16ToWav(pcm, sampleRate);
}
