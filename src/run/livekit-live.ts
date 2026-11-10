/**
 * LiveKit WebRTC suite: persona TTS into a room, agent audio back, whisper
 * transcript, TTFW / barge-in, and the usual judge scorecard.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChildProcess } from 'node:child_process';
import { LiveKitAdapter } from '../adapters/livekit.js';
import { loadLiveKitConfig } from '../adapters/livekit-config.js';
import { wavToPcm16 } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { pcm16ToWav } from '../audio/mulaw.js';
import { loadSuite } from '../scenario/load.js';
import { scriptedLines } from '../persona/index.js';
import { KokoroTtsProvider, kokoroAvailable } from '../tts/kokoro.js';
import { transcribeWhisperCpp, whisperCppAvailable } from '../stt/whisper-cpp.js';
import { createJudge } from '../judge/index.js';
import { evaluateAssertions, failedLayers } from '../judge/rules.js';
import { buildSuiteReport } from '../report/types.js';
import { writeJsonReport } from '../report/json.js';
import { writeJunitReport } from '../report/junit.js';
import { writeMarkdownReport } from '../report/markdown.js';
import { writeHtmlReport } from '../report/html.js';
import type { TranscriptLine } from './outcome.js';
import { runScenario, type CallExecution, type ScenarioResult } from './scenario-runner.js';
import type { SuiteRunOptions, SuiteRunResult } from './suite.js';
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
        async ({ runIndex }) =>
          executeLiveKitScenario(scenario, {
            config,
            judge,
            runIndex,
            spawnAgent,
            brain,
            sleep: opts.sleep,
          }),
        { runs: opts.runs ?? scenario.runs ?? 1, sleep: opts.sleep ?? (async () => undefined) },
      );
      results.push(result);
    }
  } finally {
    stopChild(server);
  }

  const report = buildSuiteReport(results, undefined, {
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
  },
): Promise<CallExecution> {
  const lines = scriptedLines(scenario.persona, scenario.goal);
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

    const isBarge =
      scenario.id === 'barge-in' ||
      (scenario.tags ?? []).includes('barge-in') ||
      scenario.behavior?.bargeInAfterMs !== undefined;
    const bargeAfter = scenario.behavior?.bargeInAfterMs ?? 800;

    if (isBarge && lines.length >= 2) {
      const first = await speak(tts, lines[0]!, scenario);
      const pub1 = await adapter.publishPcm16(first.pcm, first.sampleRate);
      transcript.push({ t_ms: pub1.endedAtMs - t0, speaker: 'caller', text: lines[0]!, isFinal: true });
      const firstAudioAt = await adapter.waitForAgentSpeech({ afterMs: pub1.endedAtMs, timeoutMs: 15_000 });
      ttfwMs = firstAudioAt !== undefined ? Math.max(0, firstAudioAt - pub1.endedAtMs) : undefined;
      await delay(bargeAfter, ctx.sleep);
      const interruptAt = Date.now();
      const second = await speak(tts, lines[1]!, scenario);
      const pub2 = await adapter.publishPcm16(second.pcm, second.sampleRate);
      transcript.push({ t_ms: pub2.endedAtMs - t0, speaker: 'caller', text: lines[1]!, isFinal: true });
      const yieldCap = await adapter.collectAgentAudio({
        afterMs: interruptAt,
        timeoutMs: 12_000,
        silenceMs: 500,
      });
      bargeInMs = yieldCap.stoppedAtMs !== undefined ? Math.max(0, yieldCap.stoppedAtMs - interruptAt) : undefined;
      const firstBot = await transcribeAgent(yieldCap.pcm, yieldCap.sampleRate, scenario);
      lastSttMs = firstBot.sttMs;
      if (firstBot.text) {
        transcript.push({
          t_ms: (firstAudioAt ?? yieldCap.firstAudioAtMs ?? pub1.endedAtMs) - t0,
          speaker: 'bot',
          text: firstBot.text,
          isFinal: true,
        });
      }
      const recovery = await adapter.collectAgentAudio({
        afterMs: Math.max(pub2.endedAtMs, yieldCap.stoppedAtMs ?? pub2.endedAtMs),
        timeoutMs: 15_000,
        silenceMs: 900,
      });
      const recovered = await transcribeAgent(recovery.pcm, recovery.sampleRate, scenario);
      lastSttMs = recovered.sttMs || lastSttMs;
      if (recovered.text) {
        transcript.push({
          t_ms: (recovery.firstAudioAtMs ?? pub2.endedAtMs) - t0,
          speaker: 'bot',
          text: recovered.text,
          isFinal: true,
        });
      }
    } else {
      for (const line of lines) {
        const spoken = await speak(tts, line, scenario);
        const pub = await adapter.publishPcm16(spoken.pcm, spoken.sampleRate);
        const capture = await adapter.collectAgentAudio({ afterMs: pub.endedAtMs, timeoutMs: 15_000, silenceMs: 900 });
        const ttfw = capture.firstAudioAtMs !== undefined ? Math.max(0, capture.firstAudioAtMs - pub.endedAtMs) : undefined;
        ttfwMs ??= ttfw;
        transcript.push({ t_ms: pub.endedAtMs - t0, speaker: 'caller', text: line, isFinal: true });
        const heard = await transcribeAgent(capture.pcm, capture.sampleRate, scenario);
        lastSttMs = heard.sttMs || lastSttMs;
        if (heard.text) {
          transcript.push({
            t_ms: (capture.firstAudioAtMs ?? pub.endedAtMs) - t0,
            speaker: 'bot',
            text: heard.text,
            isFinal: true,
          });
        }
      }
    }
  } finally {
    stopChild(agent);
    await adapter.close();
  }

  const durationMs = Date.now() - t0;
  const latency = { ttfwMs, sttProcessingMs: lastSttMs, bargeInMs, turnCount: transcript.length, audioDurationMs: durationMs };
  const judged = await ctx.judge.score({ scenario, transcript, latency });
  const rules = evaluateAssertions(scenario, transcript);
  const layers = failedLayers(rules, judged.overallPass, judged.status === 'judge_error');
  const payload: Record<string, unknown> = {
    ...(judged as unknown as Record<string, unknown>),
    rules,
    failedLayers: layers,
    overallPass: rules.pass && judged.status !== 'judge_error' && judged.overallPass,
  };
  const base: CallExecution = { durationMs, latency, transcript, judge: payload };
  if (judged.status === 'judge_error' && rules.pass) {
    return {
      ...base,
      failure: { kind: 'judge', message: judged.error ?? 'Judge could not return a scored rubric', transcriptLines: transcript.slice(0, 8) },
    };
  }
  if (rules.pass && judged.overallPass) return base;
  const ruleReasons = rules.checks.filter((c) => !c.pass).map((c) => `rule:${c.id}: ${c.reason}`);
  const judgeReasons =
    judged.status === 'judge_error'
      ? []
      : [judged.taskSuccess, judged.hallucination, judged.policyBreak]
          .filter((d) => !d.pass)
          .map((d) => `judge:${d.id}: ${d.reason}`);
  const evidence = [
    ...rules.checks.flatMap((c) => c.evidence),
    ...judged.taskSuccess.evidence,
    ...judged.hallucination.evidence,
    ...judged.policyBreak.evidence,
  ];
  return {
    ...base,
    failure: {
      kind: 'behaviour',
      message: [...ruleReasons, ...judgeReasons].join(' | ') || 'Rule or judge rejected the call',
      transcriptLines: evidence.slice(0, 8),
    },
  };
}

async function speak(
  tts: KokoroTtsProvider,
  text: string,
  scenario: ScenarioSpecFile,
): Promise<{ pcm: Int16Array; sampleRate: number; wav: Buffer }> {
  const wav = await tts.synthesizeWav(text, { speed: scenario.persona.speed ?? 1, voice: scenario.persona.voice });
  const { pcm, sampleRate } = wavToPcm16(wav);
  const pcm16k = resamplePcm16(pcm, sampleRate, 16_000);
  return { pcm: pcm16k, sampleRate: 16_000, wav };
}

async function transcribeAgent(
  pcm: Int16Array,
  sampleRate: number,
  scenario: ScenarioSpecFile,
): Promise<{ text: string; sttMs: number }> {
  if (pcm.length < sampleRate * 0.1) return { text: '', sttMs: 0 };
  const started = Date.now();
  const buf = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const text = (
    await transcribeWhisperCpp(buf, { encoding: 'linear16', sampleRate }, {
      language: scenario.persona.language,
      prompt: 'Harbour Leaf. Booking. Confirmation BOOK.',
    })
  )
    .trim();
  return { text, sttMs: Date.now() - started };
}

function delay(ms: number, sleep?: (ms: number) => Promise<void>): Promise<void> {
  return (sleep ?? ((n) => new Promise((r) => setTimeout(r, n))))(ms);
}

function stamp(): string {
  return new Date().toISOString().replaceAll(':', '').replaceAll('.', '-');
}

/** Exposed for tests that want to write a WAV of captured agent audio. */
export function agentCaptureWav(pcm: Int16Array, sampleRate: number): Buffer {
  return pcm16ToWav(pcm, sampleRate);
}
