import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TranscriptLine } from './outcome.js';
import { runScenario, type CallExecution, type ScenarioResult } from './scenario-runner.js';
import { simulateTimings } from './timing.js';
import { buildSuiteReport, type SuiteReport } from '../report/types.js';
import { writeJsonReport } from '../report/json.js';
import { writeJunitReport } from '../report/junit.js';
import { writeMarkdownReport } from '../report/markdown.js';
import { writeHtmlReport } from '../report/html.js';
import { loadSuite } from '../scenario/load.js';
import type { ScenarioSpecFile } from '../scenario/types.js';
import type { JudgeProvider } from '../judge/types.js';
import { createJudge } from '../judge/index.js';
import { evaluateAssertions, failedLayers } from '../judge/rules.js';
import { parseTarget, startDemoAgent, talkToDemoAgent, demoReply, resetDemoState, type DemoAgentServer } from '../agent/demo/index.js';
import { scriptedLines, nextLlmPersonaLine } from '../persona/index.js';
import { observeCall, type LiveObserver } from './live-observer.js';

export interface SuiteRunOptions {
  suitePath: string;
  target?: string;
  judge?: 'mock' | 'ollama' | 'auto';
  judgeModel?: string;
  fast?: boolean;
  label?: string;
  targetName?: string;
  runsDir?: string;
  runs?: number;
  /** Use `runs` exactly (min 1) instead of clamping to 3-5. VAPI always does. */
  exactRuns?: boolean;
  /** VAPI only: hard cap on real calls (default 8). */
  maxCalls?: number;
  /** VAPI only: per-call cap in seconds (max 60). */
  maxCallSeconds?: number;
  sleep?: (ms: number) => Promise<void>;
  /** Watch each call as it runs (dashboard live view). */
  live?: LiveObserver;
  /** Stop starting new turns and calls once aborted. */
  signal?: AbortSignal;
}

export interface SuiteRunResult {
  report: SuiteReport;
  outDir: string;
}

export async function runSuite(opts: SuiteRunOptions): Promise<SuiteRunResult> {
  const target = parseTarget(opts.target ?? 'mock');
  if (target.kind === 'livekit') {
    const { runLiveKitSuite } = await import('./livekit-live.js');
    return runLiveKitSuite({ ...opts, url: target.url, room: target.room });
  }
  if (target.kind === 'vapi') {
    const { runVapiSuite } = await import('./vapi-live.js');
    return runVapiSuite({ ...opts, assistantId: target.assistantId });
  }
  const scenarios = loadSuite(opts.suitePath);
  const judge = await createJudge(opts.judge ?? 'mock', { model: opts.judgeModel, fast: opts.fast });
  let demo: DemoAgentServer | undefined;
  if (target.kind === 'demo' && !target.url) {
    demo = await startDemoAgent({ variant: target.variant });
  }
  const demoUrl = target.url ?? demo?.url;
  resetDemoState();

  const results: ScenarioResult[] = [];
  try {
    for (const scenario of scenarios) {
      const result = await runScenario(
        { id: scenario.id, name: scenario.name, runs: scenario.runs },
        async ({ runIndex, callId }) =>
          observeCall(
            opts.live,
            { callId, scenario: scenario.name, persona: scenario.persona.name, target: opts.targetName ?? opts.target ?? 'mock', success: scenario.success },
            (onLine) =>
              executeScenario(scenario, { targetKind: target.kind, variant: target.variant, demoUrl, judge, runIndex, onLine }),
          ),
        { runs: opts.runs ?? scenario.runs ?? 3, exactRuns: opts.exactRuns, sleep: opts.sleep ?? (async () => undefined) },
      );
      results.push(result);
    }
  } finally {
    await demo?.close();
  }

  const report = buildSuiteReport(results, undefined, {
    origin: target.kind === 'mock' ? 'mock' : target.kind === 'demo' ? 'demo-agent' : 'live',
    label: opts.label ?? (target.kind === 'pipecat' ? 'Pipecat WebSocket' : target.kind === 'demo' ? 'Demo agent' : 'Mock suite'),
    target: opts.targetName ?? (target.kind === 'pipecat' ? 'Pipecat Harbour Leaf' : target.kind === 'demo' ? 'Harbour Leaf' : 'mock'),
  });
  const outDir = join(opts.runsDir ?? join(process.cwd(), 'runs'), `suite-${stamp()}`);
  mkdirSync(outDir, { recursive: true });
  writeJsonReport(report, join(outDir, 'report.json'));
  writeJunitReport(report, join(outDir, 'junit.xml'));
  writeMarkdownReport(report, join(outDir, 'comment.md'));
  writeHtmlReport(report, join(outDir, 'report.html'));
  writeFileSync(join(outDir, 'summary.txt'), `passRate=${report.summary.passRate}\ncalls=${report.summary.calls}\n`);
  return { report, outDir };
}

async function executeScenario(
  scenario: ScenarioSpecFile,
  ctx: {
    targetKind: ReturnType<typeof parseTarget>['kind'];
    variant: ReturnType<typeof parseTarget>['variant'];
    demoUrl?: string;
    judge: JudgeProvider;
    runIndex: number;
    onLine?: (line: TranscriptLine) => void;
  },
): Promise<CallExecution> {
  const timings = simulateTimings(scenario, ctx.runIndex);
  if (scenario.expect?.drop && ctx.targetKind === 'mock') {
    const dropAtMs = scenario.behavior?.silenceAfterMs ?? 8000;
    return {
      failure: {
        kind: 'drop',
        message: `Call dropped (${scenario.expect.drop})`,
        dropAtMs,
      },
      durationMs: timings.durationMs,
      latency: timings.latency,
      transcript: [],
    };
  }

  const transcript: TranscriptLine[] = [];
  let t = timings.latency.ttfwMs ?? 400;
  const lines = await personaLines(scenario);
  const pipecat = ctx.targetKind === 'pipecat' && ctx.demoUrl
    ? await (await import('./pipecat-target.js')).openPipecatSession(ctx.demoUrl)
    : undefined;

  try {
    for (const line of lines) {
      const callerLine: TranscriptLine = { t_ms: t, speaker: 'caller', text: line, isFinal: true };
      transcript.push(callerLine);
      ctx.onLine?.(callerLine);
      let botText: string;
      if (pipecat) {
        botText = await pipecat.ask(line);
      } else if (ctx.targetKind === 'demo' && ctx.demoUrl) {
        botText = await talkToDemoAgent(ctx.demoUrl, line);
      } else {
        botText = demoReply(line, ctx.variant).text;
      }
      t += 600;
      const botLine: TranscriptLine = { t_ms: t, speaker: 'bot', text: botText, isFinal: true };
      transcript.push(botLine);
      ctx.onLine?.(botLine);
      t += 800;
    }
  } finally {
    await pipecat?.close();
  }

  const judged = await ctx.judge.score({
    scenario,
    transcript,
    latency: { ...timings.latency, durationMs: timings.durationMs },
  });
  const rules = evaluateAssertions(scenario, transcript);
  const layers = failedLayers(rules, judged.overallPass, judged.status === 'judge_error');
  const payload: Record<string, unknown> = {
    ...(judged as unknown as Record<string, unknown>),
    rules,
    failedLayers: layers,
    overallPass: rules.pass && judged.status !== 'judge_error' && judged.overallPass,
  };
  const base: CallExecution = {
    durationMs: timings.durationMs,
    latency: timings.latency,
    transcript,
    judge: payload,
  };
  if (judged.status === 'judge_error' && rules.pass) {
    return {
      ...base,
      failure: {
        kind: 'judge',
        message: judged.error ?? 'Judge could not return a scored rubric',
        transcriptLines: transcript.slice(0, 8),
      },
    };
  }
  if (rules.pass && judged.overallPass) return base;
  const ruleReasons = rules.checks.filter((c) => !c.pass).map((c) => `rule:${c.id}: ${c.reason}`);
  const judgeReasons = judged.status === 'judge_error'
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

async function personaLines(scenario: ScenarioSpecFile): Promise<string[]> {
  const scripted = scriptedLines(scenario.persona, scenario.goal);
  if (scenario.persona.kind !== 'llm') return scripted;
  const first = await nextLlmPersonaLine({ persona: scenario.persona, goal: scenario.goal, prior: [] });
  const extra = (scenario.persona.lines ?? []).filter((l) => l !== first);
  return [first, ...extra];
}

function stamp(): string {
  return new Date().toISOString().replaceAll(':', '').replaceAll('.', '-');
}
