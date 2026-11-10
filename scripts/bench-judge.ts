#!/usr/bin/env tsx
/**
 * Benchmark local Ollama judges on the 20-call gold sample.
 *
 * Usage:
 *   pnpm exec tsx scripts/bench-judge.ts
 *   pnpm exec tsx scripts/bench-judge.ts --only llama3.2:1b,qwen2.5:3b
  pnpm exec tsx scripts/bench-judge.ts --only llama3.2:1b --rubric compact
 *
 * Writes docs/judges/accuracy.json (incremental) and prints a table.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluateAssertions } from '../src/judge/rules.js';
import { OllamaJudge } from '../src/judge/ollama.js';
import { COMPACT_JUDGE_RUBRIC, JUDGE_RUBRIC } from '../src/judge/rubric.js';
import { listOllamaModels } from '../src/llm/ollama.js';
import { loadSuite } from '../src/scenario/load.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const goldPath = join(root, 'docs/judges/gold-sample.json');
const outJson = join(root, 'docs/judges/accuracy.json');

interface GoldItem {
  id: string;
  scenarioId: string;
  runIndex: number;
  goldPass: boolean;
  note: string;
  transcript: Array<{ t_ms: number; speaker: 'caller' | 'bot'; text: string; isFinal?: boolean }>;
  latency?: Record<string, unknown>;
}

const argOnly = process.argv.find((a, i) => process.argv[i - 1] === '--only') ?? '';
const wanted = argOnly
  ? argOnly.split(',').map((s) => s.trim()).filter(Boolean)
  : ['llama3.2:1b', 'qwen2.5:3b', 'qwen2.5:7b'];
const rubricName = (process.argv.find((a, i) => process.argv[i - 1] === '--rubric') ?? 'few-shot').trim();
const rubric = rubricName === 'compact' ? COMPACT_JUDGE_RUBRIC : JUDGE_RUBRIC;
const rubricLabel = rubricName === 'compact' ? 'compact' : 'few-shot';

async function main(): Promise<void> {
  const gold = JSON.parse(readFileSync(goldPath, 'utf8')) as { items: GoldItem[] };
  const scenarios = Object.fromEntries(loadSuite(join(root, 'scenarios')).map((s) => [s.id, s]));
  const available = await listOllamaModels();
  console.log(`[bench-judge] models on this box: ${available.join(', ') || '(none)'}`);
  console.log(`[bench-judge] gold n=${gold.items.length} from ${goldPath}`);

  mkdirSync(dirname(outJson), { recursive: true });
  const existing = existsSync(outJson)
    ? (JSON.parse(readFileSync(outJson, 'utf8')) as { runs?: Record<string, unknown> })
    : { runs: {} };
  const runs = (existing.runs ?? {}) as Record<string, BenchRun>;

  for (const model of wanted) {
    const hit = available.find((m) => m === model || m.startsWith(`${model}-`));
    if (!hit) {
      console.warn(`[bench-judge] skip ${model}: not installed`);
      continue;
    }
    const key = `${hit}+${rubricLabel === 'few-shot' ? 'rubric' : rubricLabel}`;
    if (runs[key]?.complete) {
      console.log(`[bench-judge] skip ${key}: already complete in ${outJson}`);
      continue;
    }
    console.log(`[bench-judge] scoring ${key} …`);
    const judge = new OllamaJudge(hit, undefined, rubric);
    const calls: BenchCall[] = [];
    let fp = 0;
    let fn = 0;
    let officialFp = 0;
    let officialFn = 0;
    let judgeErrors = 0;
    let elapsed = 0;
    for (const item of gold.items) {
      const scenario = scenarios[item.scenarioId];
      if (!scenario) throw new Error(`unknown scenario ${item.scenarioId}`);
      const t0 = performance.now();
      const result = await judge.score({
        scenario,
        transcript: item.transcript,
        latency: item.latency as never,
      });
      const sec = (performance.now() - t0) / 1000;
      elapsed += sec;
      const rules = evaluateAssertions(scenario, item.transcript);
      const judgePass = result.status === 'ok' && result.overallPass;
      const officialPass = rules.pass && judgePass;
      if (result.status === 'judge_error') judgeErrors += 1;
      // Official and judge-only vs gold. judge_error counts as a predicted fail.
      if (judgePass && !item.goldPass) fp += 1;
      if (!judgePass && item.goldPass) fn += 1;
      if (officialPass && !item.goldPass) officialFp += 1;
      if (!officialPass && item.goldPass) officialFn += 1;
      const row: BenchCall = {
        id: item.id,
        goldPass: item.goldPass,
        judgePass,
        officialPass,
        rulesPass: rules.pass,
        status: result.status,
        sec: Math.round(sec * 1000) / 1000,
        taskSuccess: result.taskSuccess.pass,
        hallucination: result.hallucination.pass,
        policyBreak: result.policyBreak.pass,
        reasons: {
          taskSuccess: result.taskSuccess.reason,
          hallucination: result.hallucination.reason,
          policyBreak: result.policyBreak.reason,
        },
      };
      calls.push(row);
      const mark =
        judgePass === item.goldPass ? 'ok' : item.goldPass ? 'FN' : 'FP';
      console.log(
        `  ${item.id.padEnd(28)} gold=${item.goldPass ? 'pass' : 'fail'} judge=${judgePass ? 'pass' : 'fail'} official=${officialPass ? 'pass' : 'fail'} ${mark} ${sec.toFixed(1)}s`,
      );
      // checkpoint after each call
      runs[key] = summarize(hit, calls, fp, fn, officialFp, officialFn, judgeErrors, elapsed, false, rubricLabel);
      writeFileSync(outJson, JSON.stringify({ generatedAt: new Date().toISOString(), runs }, null, 2) + '\n');
    }
    runs[key] = summarize(hit, calls, fp, fn, officialFp, officialFn, judgeErrors, elapsed, true, rubricLabel);
    writeFileSync(outJson, JSON.stringify({ generatedAt: new Date().toISOString(), runs }, null, 2) + '\n');
    printRun(runs[key]);
  }

  console.log('\n=== judge-only vs gold ===');
  console.log('model\t\taccuracy\tFP\tFN\tsec/call\terrors');
  for (const run of Object.values(runs)) {
    console.log(
      `${run.model}\t${pct(run.accuracy)}\t\t${run.fp}\t${run.fn}\t${run.secPerCall.toFixed(1)}\t${run.judgeErrors}`,
    );
  }
  console.log('\n=== official (judge AND rules) vs gold ===');
  console.log('model\t\taccuracy\tFP\tFN\tsec/call');
  for (const run of Object.values(runs)) {
    console.log(`${run.model}\t${pct(run.officialAccuracy)}\t\t${run.officialFp}\t${run.officialFn}\t${run.secPerCall.toFixed(1)}`);
  }
}

interface BenchCall {
  id: string;
  goldPass: boolean;
  judgePass: boolean;
  officialPass: boolean;
  rulesPass: boolean;
  status: string;
  sec: number;
  taskSuccess: boolean;
  hallucination: boolean;
  policyBreak: boolean;
  reasons: Record<string, string>;
}

interface BenchRun {
  model: string;
  rubric: string;
  complete: boolean;
  n: number;
  accuracy: number;
  fp: number;
  fn: number;
  officialAccuracy: number;
  officialFp: number;
  officialFn: number;
  judgeErrors: number;
  secPerCall: number;
  elapsedSec: number;
  calls: BenchCall[];
}

function summarize(
  model: string,
  calls: BenchCall[],
  fp: number,
  fn: number,
  officialFp: number,
  officialFn: number,
  judgeErrors: number,
  elapsed: number,
  complete: boolean,
  rubricLabel = 'few-shot',
): BenchRun {
  const n = calls.length;
  const correct = calls.filter((c) => c.judgePass === c.goldPass).length;
  const officialCorrect = calls.filter((c) => c.officialPass === c.goldPass).length;
  return {
    model,
    rubric: rubricLabel === 'compact' ? 'compact (COMPACT_JUDGE_RUBRIC)' : 'per-criterion + evidence quote + few-shot (JUDGE_RUBRIC)',
    complete,
    n,
    accuracy: n ? correct / n : 0,
    fp,
    fn,
    officialAccuracy: n ? officialCorrect / n : 0,
    officialFp,
    officialFn,
    judgeErrors,
    secPerCall: n ? elapsed / n : 0,
    elapsedSec: Math.round(elapsed * 10) / 10,
    calls,
  };
}

function printRun(run: BenchRun): void {
  console.log(
    `[bench-judge] ${run.model} complete=${run.complete} judge ${pct(run.accuracy)} (FP ${run.fp} FN ${run.fn}) official ${pct(run.officialAccuracy)} (FP ${run.officialFp} FN ${run.officialFn}) ${run.secPerCall.toFixed(1)}s/call`,
  );
}

function pct(n: number): string {
  return `${Math.round(n * 1000) / 10}%`;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
