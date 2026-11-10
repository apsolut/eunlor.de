import type { TranscriptLine } from '../run/outcome.js';
import type { ScenarioSpecFile } from '../scenario/types.js';

export interface LatencySnapshot {
  ttfwMs?: number;
  sttProcessingMs?: number;
  bargeInMs?: number;
  turnCount?: number;
  durationMs?: number;
}

export interface RubricDimension {
  id: 'task_success' | 'hallucination' | 'policy_break';
  score: number;
  pass: boolean;
  reason: string;
  evidence: TranscriptLine[];
}

export interface JudgeInput {
  scenario: ScenarioSpecFile;
  transcript: TranscriptLine[];
  latency?: LatencySnapshot;
}

export interface JudgeResult {
  taskSuccess: RubricDimension;
  hallucination: RubricDimension;
  policyBreak: RubricDimension;
  latency?: LatencySnapshot;
  overallPass: boolean;
  raw?: string;
  /** Set when the model output could not be turned into a scored rubric. */
  status?: 'ok' | 'judge_error';
  error?: string;
}

export interface JudgeProvider {
  readonly name: string;
  score(input: JudgeInput): Promise<JudgeResult>;
}
