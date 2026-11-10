import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CallFailure, TranscriptLine } from './outcome.js';
import { runScenario, type ScenarioResult } from './scenario-runner.js';
import { buildSuiteReport, type SuiteReport } from '../report/types.js';
import { writeJsonReport } from '../report/json.js';
import { writeJunitReport } from '../report/junit.js';
import { writeMarkdownReport } from '../report/markdown.js';
import { writeHtmlReport } from '../report/html.js';
import { loadSuite } from '../scenario/load.js';
import type { ScenarioSpecFile } from '../scenario/types.js';
import type { JudgeProvider } from '../judge/types.js';
import { createJudge } from '../judge/index.js';
import { parseTarget, startDemoAgent, talkToDemoAgent, demoReply, resetDemoState, type DemoAgentServer } from '../agent/demo/index.js';
import { scriptedLines, nextLlmPersonaLine } from '../persona/index.js';

export interface SuiteRunOptions {
  suitePath: string;
  target?: string;
  judge?: 'mock' | 'ollama' | 'auto';
  runsDir?: string;
  runs?: number;
  sleep?: (ms: number) => Promise<void>;
}

export interface SuiteRunResult {
  report: SuiteReport;
  outDir: string;
}

export async function runSuite(opts: SuiteRunOptions): Promise<SuiteRunResult> {
  const scenarios = loadSuite(opts.suitePath);
  const target = parseTarget(opts.target ?? 'mock');
  const judge = await createJudge(opts.judge ?? 'mock');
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
        async () => executeScenario(scenario, { targetKind: target.kind, variant: target.variant, demoUrl, judge }),
        { runs: opts.runs ?? scenario.runs ?? 3, sleep: opts.sleep ?? (async () => undefined) },
      );
      results.push(result);
    }
  } finally {
    await demo?.close();
  }

  const report = buildSuiteReport(results);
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
    targetKind: 'mock' | 'demo';
    variant: ReturnType<typeof parseTarget>['variant'];
    demoUrl?: string;
    judge: JudgeProvider;
  },
): Promise<CallFailure | void> {
  if (scenario.expect?.drop && ctx.targetKind === 'mock') {
    return {
      kind: 'drop',
      message: `Call dropped (${scenario.expect.drop})`,
      dropAtMs: scenario.behavior?.silenceAfterMs ?? 8000,
    };
  }

  const transcript: TranscriptLine[] = [];
  let t = 0;
  const lines = await personaLines(scenario);

  for (const line of lines) {
    t += 400;
    transcript.push({ t_ms: t, speaker: 'caller', text: line, isFinal: true });
    const botText =
      ctx.targetKind === 'demo' && ctx.demoUrl
        ? await talkToDemoAgent(ctx.demoUrl, line)
        : demoReply(line, ctx.variant).text;
    t += 600;
    transcript.push({ t_ms: t, speaker: 'bot', text: botText, isFinal: true });
  }

  const judged = await ctx.judge.score({
    scenario,
    transcript,
    latency: { ttfwMs: transcript.find((l) => l.speaker === 'bot')?.t_ms, turnCount: lines.length, durationMs: t },
  });
  if (judged.overallPass) return;
  const evidence = [
    ...judged.taskSuccess.evidence,
    ...judged.hallucination.evidence,
    ...judged.policyBreak.evidence,
  ];
  const reasons = [judged.taskSuccess, judged.hallucination, judged.policyBreak]
    .filter((d) => !d.pass)
    .map((d) => `${d.id}: ${d.reason}`);
  return {
    kind: 'behaviour',
    message: reasons.join(' | ') || 'Judge rejected the call',
    transcriptLines: evidence.slice(0, 8),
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
