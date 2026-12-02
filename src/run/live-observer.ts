/**
 * Lets a caller (the dashboard) watch a suite run call by call. The suite
 * runners stay unchanged for the CLI: with no observer they behave as before.
 */
import type { TranscriptLine } from './outcome.js';
import type { CallExecution } from './scenario-runner.js';

export interface LiveCallMeta {
  callId: string;
  scenario: string;
  persona: string;
  target: string;
  /** Success checks shown as the live goal list. */
  success?: string[];
}

export interface LiveCallEnd {
  pass: boolean;
  reason?: string;
}

export interface LiveObserver {
  callStart(meta: LiveCallMeta): void;
  line(line: TranscriptLine): void;
  callEnd(end: LiveCallEnd): void;
}

export async function observeCall(
  live: LiveObserver | undefined,
  meta: LiveCallMeta,
  run: (onLine: (line: TranscriptLine) => void) => Promise<CallExecution>,
): Promise<CallExecution> {
  if (!live) return run(() => undefined);
  live.callStart(meta);
  try {
    const result = await run((l) => live.line(l));
    live.callEnd({ pass: !result.failure, reason: result.failure?.message });
    return result;
  } catch (err) {
    live.callEnd({ pass: false, reason: err instanceof Error ? err.message : String(err) });
    throw err;
  }
}
