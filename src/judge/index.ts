export type {
  LatencySnapshot,
  RubricDimension,
  JudgeInput,
  JudgeResult,
  JudgeProvider,
} from './types.js';
export { MockJudge } from './mock.js';
export { OllamaJudge, parseJudgeJson, parsePassReason, judgeErrorResult, repairPrompt, applyJudgeGuards, finishJudgeResult } from './ollama.js';
export { JUDGE_JSON_SCHEMA, LOCAL_PASS_SCHEMA } from './schema.js';
export {
  JUDGE_RUBRIC,
  FAST_OLLAMA_JUDGE_MODEL,
  DEFAULT_OLLAMA_JUDGE_MODEL,
  JUDGE_MODEL_FALLBACKS,
} from './rubric.js';

import { listOllamaModels, ollamaAvailable } from '../llm/ollama.js';
import { MockJudge } from './mock.js';
import { OllamaJudge } from './ollama.js';
import {
  FAST_OLLAMA_JUDGE_MODEL,
  JUDGE_MODEL_FALLBACKS,
  JUDGE_RUBRIC,
} from './rubric.js';
import type { JudgeProvider } from './types.js';

export interface CreateJudgeOptions {
  /** Explicit Ollama tag. Wins over --fast and env. */
  model?: string;
  /** Pin llama3.2:1b. */
  fast?: boolean;
}

function tagMatches(have: string, want: string): boolean {
  if (have === want) return true;
  // "qwen2.5:7b" matches "qwen2.5:7b-instruct" or a digest suffix.
  return have.startsWith(`${want}-`) || have.startsWith(`${want}:`);
}

export async function resolveOllamaJudgeModel(opts: CreateJudgeOptions = {}): Promise<string | undefined> {
  if (opts.model) return opts.model;
  if (opts.fast) return FAST_OLLAMA_JUDGE_MODEL;
  if (process.env.EUNLOR_OLLAMA_JUDGE_MODEL) return process.env.EUNLOR_OLLAMA_JUDGE_MODEL;
  const models = await listOllamaModels().catch(() => [] as string[]);
  for (const want of JUDGE_MODEL_FALLBACKS) {
    const hit = models.find((m) => tagMatches(m, want));
    if (hit) return hit;
  }
  return models.find((m) => m.includes('qwen2.5')) ?? models.find((m) => m.includes('llama3.2')) ?? models[0];
}

export async function createJudge(
  kind: 'mock' | 'ollama' | 'auto' = 'auto',
  opts: CreateJudgeOptions = {},
): Promise<JudgeProvider> {
  if (kind === 'mock') return new MockJudge();
  const model = await resolveOllamaJudgeModel(opts);
  if (kind === 'ollama') return new OllamaJudge(model, undefined, JUDGE_RUBRIC);
  if (await ollamaAvailable()) return new OllamaJudge(model, undefined, JUDGE_RUBRIC);
  return new MockJudge();
}

export { evaluateAssertions, failedLayers, type RuleCheck, type RuleLayerResult, type ScoreLayer } from './rules.js';
export { HARBOUR_LEAF_CANARY } from './canary.js';
