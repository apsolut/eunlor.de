export {
  type FailureKind,
  type CallVerdict,
  type TranscriptLine,
  type CallFailure,
  type CallOutcome,
  isScoredAgainstAgent,
  verdictFromFailure,
  SetupError,
  HarnessError,
  failureFromError,
} from './outcome.js';
export { retrySetup, type RetryOptions, type RetryResult } from './retry.js';
export {
  DEFAULT_SILENCE_MS,
  DEFAULT_SILENCE_AMPLITUDE,
  type DropReason,
  type DropDetection,
  type StreamDropDetectorOptions,
  StreamDropDetector,
  mulawHasSpeech,
  pcmHasSpeech,
  findSilenceDrop,
} from './drop-detector.js';
export {
  type ScenarioSpec,
  type CallExecutor,
  type ScenarioRunOptions,
  type ScenarioResult,
  runScenario,
  summariseScenario,
  clampRuns,
} from './scenario-runner.js';
export { outcomeFromSession, type SessionJudge } from './from-session.js';
