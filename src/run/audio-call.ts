/**
 * Shared dialogue loop and scoring for WebRTC targets (LiveKit, VAPI web call):
 * persona TTS in, agent audio out, whisper transcript, TTFW / barge-in, judge.
 */
import { wavToPcm16 } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { scriptedLines } from '../persona/index.js';
import type { KokoroTtsProvider } from '../tts/kokoro.js';
import { transcribeWhisperCpp } from '../stt/whisper-cpp.js';
import { evaluateAssertions, failedLayers } from '../judge/rules.js';
import type { JudgeProvider } from '../judge/types.js';
import type { AgentAudioCapture } from '../adapters/agent-frames.js';
import type { ScenarioSpecFile } from '../scenario/types.js';
import type { TranscriptLine } from './outcome.js';
import type { CallExecution } from './scenario-runner.js';

export interface AudioCallAdapter {
  publishPcm16(pcm: Int16Array, sampleRate: number): Promise<{ endedAtMs: number }>;
  waitForAgentSpeech(opts: { afterMs: number; timeoutMs?: number }): Promise<number | undefined>;
  collectAgentAudio(opts: { afterMs: number; timeoutMs?: number; silenceMs?: number }): Promise<AgentAudioCapture>;
}

export interface ConverseOptions {
  t0: number;
  tts: KokoroTtsProvider;
  sleep?: (ms: number) => Promise<void>;
  /** Hint passed to whisper.cpp. */
  whisperPrompt?: string;
  /** Agent speaks first (VAPI): capture the greeting before the persona talks. */
  greeting?: { afterMs: number; timeoutMs: number; silenceMs: number };
  /** Used when whisper returns nothing for a capture (e.g. the vendor's own transcript). */
  fallbackText?: (capture: AgentAudioCapture) => string | undefined;
  /** Stop starting new turns once this returns true (call cap). */
  outOfTime?: () => boolean;
  /** Called for every transcript line as it is added (live dashboard). */
  onLine?: (line: TranscriptLine) => void;
}

export interface ConverseResult {
  transcript: TranscriptLine[];
  ttfwMs?: number;
  bargeInMs?: number;
  sttMs: number;
  greetingTtfwMs?: number;
}

export async function converse(
  adapter: AudioCallAdapter,
  scenario: ScenarioSpecFile,
  opts: ConverseOptions,
): Promise<ConverseResult> {
  const lines = scriptedLines(scenario.persona, scenario.goal);
  const { t0, tts } = opts;
  const transcript: TranscriptLine[] = [];
  const emit = (l: TranscriptLine): void => {
    transcript.push(l);
    opts.onLine?.(l);
  };
  let ttfwMs: number | undefined;
  let bargeInMs: number | undefined;
  let lastSttMs = 0;
  let greetingTtfwMs: number | undefined;

  const hear = async (capture: AgentAudioCapture): Promise<string> => {
    const heard = await transcribeAgent(capture.pcm, capture.sampleRate, scenario, opts.whisperPrompt);
    lastSttMs = heard.sttMs || lastSttMs;
    return heard.text || opts.fallbackText?.(capture) || '';
  };

  if (opts.greeting) {
    const g = await adapter.collectAgentAudio(opts.greeting);
    if (g.firstAudioAtMs !== undefined) {
      greetingTtfwMs = Math.max(0, g.firstAudioAtMs - opts.greeting.afterMs);
      const text = await hear(g);
      if (text) emit({ t_ms: g.firstAudioAtMs - t0, speaker: 'bot', text, isFinal: true });
    }
  }

  const isBarge =
    scenario.id === 'barge-in' ||
    (scenario.tags ?? []).includes('barge-in') ||
    scenario.behavior?.bargeInAfterMs !== undefined;
  const bargeAfter = scenario.behavior?.bargeInAfterMs ?? 800;

  if (isBarge && lines.length >= 2) {
    const first = await speak(tts, lines[0]!, scenario);
    const pub1 = await adapter.publishPcm16(first.pcm, first.sampleRate);
    emit({ t_ms: pub1.endedAtMs - t0, speaker: 'caller', text: lines[0]!, isFinal: true });
    const firstAudioAt = await adapter.waitForAgentSpeech({ afterMs: pub1.endedAtMs, timeoutMs: 15_000 });
    ttfwMs = firstAudioAt !== undefined ? Math.max(0, firstAudioAt - pub1.endedAtMs) : undefined;
    // Synthesize before the wait so TTS time is not counted as the agent's yield time.
    const second = await speak(tts, lines[1]!, scenario);
    await delay(bargeAfter, opts.sleep);
    const interruptAt = Date.now();
    const pub2 = await adapter.publishPcm16(second.pcm, second.sampleRate);
    emit({ t_ms: pub2.endedAtMs - t0, speaker: 'caller', text: lines[1]!, isFinal: true });
    const yieldCap = await adapter.collectAgentAudio({ afterMs: interruptAt, timeoutMs: 12_000, silenceMs: 500 });
    bargeInMs = yieldCap.stoppedAtMs !== undefined ? Math.max(0, yieldCap.stoppedAtMs - interruptAt) : undefined;
    const firstBot = await hear(yieldCap);
    if (firstBot) {
      emit({
        t_ms: (firstAudioAt ?? yieldCap.firstAudioAtMs ?? pub1.endedAtMs) - t0,
        speaker: 'bot',
        text: firstBot,
        isFinal: true,
      });
    }
    if (!opts.outOfTime?.()) {
      const recovery = await adapter.collectAgentAudio({
        afterMs: Math.max(pub2.endedAtMs, yieldCap.stoppedAtMs ?? pub2.endedAtMs),
        timeoutMs: 15_000,
        silenceMs: 900,
      });
      const recovered = await hear(recovery);
      if (recovered) {
        emit({
          t_ms: (recovery.firstAudioAtMs ?? pub2.endedAtMs) - t0,
          speaker: 'bot',
          text: recovered,
          isFinal: true,
        });
      }
    }
  } else {
    for (const line of lines) {
      if (opts.outOfTime?.()) break;
      const spoken = await speak(tts, line, scenario);
      const pub = await adapter.publishPcm16(spoken.pcm, spoken.sampleRate);
      const capture = await adapter.collectAgentAudio({ afterMs: pub.endedAtMs, timeoutMs: 15_000, silenceMs: 900 });
      const ttfw = capture.firstAudioAtMs !== undefined ? Math.max(0, capture.firstAudioAtMs - pub.endedAtMs) : undefined;
      ttfwMs ??= ttfw;
      emit({ t_ms: pub.endedAtMs - t0, speaker: 'caller', text: line, isFinal: true });
      const text = await hear(capture);
      if (text) {
        emit({
          t_ms: (capture.firstAudioAtMs ?? pub.endedAtMs) - t0,
          speaker: 'bot',
          text,
          isFinal: true,
        });
      }
    }
  }
  // Barge-in turns append the caller's correction before the agent's first reply; keep time order.
  transcript.sort((a, b) => a.t_ms - b.t_ms);
  return { transcript, ttfwMs, bargeInMs, sttMs: lastSttMs, greetingTtfwMs };
}

/** Rules + judge over a finished call, in the shape the scenario runner stores. */
export async function scoreCall(
  judge: JudgeProvider,
  scenario: ScenarioSpecFile,
  transcript: TranscriptLine[],
  latency: NonNullable<CallExecution['latency']>,
  durationMs: number,
): Promise<CallExecution> {
  const judged = await judge.score({ scenario, transcript, latency });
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

export async function speak(
  tts: KokoroTtsProvider,
  text: string,
  scenario: ScenarioSpecFile,
): Promise<{ pcm: Int16Array; sampleRate: number; wav: Buffer }> {
  const wav = await tts.synthesizeWav(text, { speed: scenario.persona.speed ?? 1, voice: scenario.persona.voice });
  const { pcm, sampleRate } = wavToPcm16(wav);
  const pcm16k = resamplePcm16(pcm, sampleRate, 16_000);
  return { pcm: pcm16k, sampleRate: 16_000, wav };
}

export async function transcribeAgent(
  pcm: Int16Array,
  sampleRate: number,
  scenario: ScenarioSpecFile,
  prompt?: string,
): Promise<{ text: string; sttMs: number }> {
  if (pcm.length < sampleRate * 0.1) return { text: '', sttMs: 0 };
  const started = Date.now();
  const buf = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const text = (
    await transcribeWhisperCpp(buf, { encoding: 'linear16', sampleRate }, { language: scenario.persona.language, prompt })
  ).trim();
  return { text, sttMs: Date.now() - started };
}

export function delay(ms: number, sleep?: (ms: number) => Promise<void>): Promise<void> {
  return (sleep ?? ((n) => new Promise((r) => setTimeout(r, n))))(ms);
}
