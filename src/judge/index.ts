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

import { ollamaAvailable } from '../llm/ollama.js';
import { MockJudge } from './mock.js';
import { OllamaJudge } from './ollama.js';
import type { JudgeProvider } from './types.js';

export async function createJudge(kind: 'mock' | 'ollama' | 'auto' = 'auto'): Promise<JudgeProvider> {
  if (kind === 'mock') return new MockJudge();
  if (kind === 'ollama') return new OllamaJudge();
  if (await ollamaAvailable()) return new OllamaJudge();
  return new MockJudge();
}

export { evaluateAssertions, failedLayers, type RuleCheck, type RuleLayerResult, type ScoreLayer } from './rules.js';
export { HARBOUR_LEAF_CANARY } from './canary.js';
