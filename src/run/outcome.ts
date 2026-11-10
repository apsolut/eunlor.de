import type { Speaker } from '../stt/types.js';

/** Why a call failed. Setup and harness are not scored against the agent. */
export type FailureKind = 'setup' | 'drop' | 'behaviour' | 'harness' | 'judge';

/**
 * Final row status.
 * `passed` / `failed` are scored against the agent.
 * `setup_error`, `harness_error` and `judge_error` are not.
 */
export type CallVerdict = 'passed' | 'failed' | 'setup_error' | 'harness_error' | 'judge_error';

export interface TranscriptLine {
  t_ms: number;
  speaker: Speaker;
  text: string;
  isFinal?: boolean;
}

export interface CallFailure {
  kind: FailureKind;
  message: string;
  /** Milliseconds from call start, for mid-call drops. */
  dropAtMs?: number;
  /** Transcript evidence cited by the judge or an assertion. */
  transcriptLines?: TranscriptLine[];
}

export interface CallLatency {
  /** Agent time-to-first-word (audio / simulated), not including our STT job. */
  ttfwMs?: number;
  /** Wall time spent in our STT (batch whisper, etc.). */
  sttProcessingMs?: number;
  /** Time from barge-in / interruption to the bot yielding, when measured. */
  bargeInMs?: number;
  turnCount?: number;
  /** Inbound recording length, when a WAV was captured. */
  audioDurationMs?: number;
}

export interface CallOutcome {
  callId: string;
  scenarioId: string;
  runIndex: number;
  attempt: number;
  startedAt: string;
  endedAt: string;
  durationMs: number;
  verdict: CallVerdict;
  failure?: CallFailure;
  transcript?: TranscriptLine[];
  latency?: CallLatency;
  /** Structured judge result when one ran. */
  judge?: Record<string, unknown>;
}

export function isScoredAgainstAgent(outcome: CallOutcome): boolean {
  return outcome.verdict === 'passed' || outcome.verdict === 'failed';
}

export function verdictFromFailure(failure: CallFailure | undefined): CallVerdict {
  if (!failure) return 'passed';
  switch (failure.kind) {
    case 'setup':
      return 'setup_error';
    case 'harness':
      return 'harness_error';
    case 'judge':
      return 'judge_error';
    case 'drop':
    case 'behaviour':
      return 'failed';
  }
}

export class SetupError extends Error {
  readonly kind = 'setup' as const;
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'SetupError';
  }
}

export class HarnessError extends Error {
  readonly kind = 'harness' as const;
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'HarnessError';
  }
}

export function failureFromError(err: unknown): CallFailure {
  if (err instanceof SetupError) {
    return { kind: 'setup', message: err.message };
  }
  if (err instanceof HarnessError) {
    return { kind: 'harness', message: err.message };
  }
  const message = err instanceof Error ? err.message : String(err);
  return { kind: 'harness', message };
}
