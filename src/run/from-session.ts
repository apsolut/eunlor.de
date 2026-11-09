import type { CallSession } from '../telephony/media-stream.js';
import type { CallFailure, CallOutcome, TranscriptLine } from './outcome.js';
import { verdictFromFailure } from './outcome.js';

export interface SessionJudge {
  pass: boolean;
  evidence?: TranscriptLine[];
  notes?: string;
}

export function outcomeFromSession(
  session: CallSession,
  opts: {
    scenarioId: string;
    runIndex?: number;
    attempt?: number;
    judge?: SessionJudge;
    endedAt?: Date;
  },
): CallOutcome {
  const ended = opts.endedAt ?? new Date();
  const durationMs = Math.max(0, ended.getTime() - session.callStartMs);
  let failure: CallFailure | undefined;
  if (session.drop) {
    failure = {
      kind: 'drop',
      message: `Call dropped (${session.drop.reason})`,
      dropAtMs: session.drop.dropAtMs,
    };
  } else if (opts.judge && !opts.judge.pass) {
    failure = {
      kind: 'behaviour',
      message: opts.judge.notes ?? 'Judge rejected the call',
      transcriptLines: opts.judge.evidence,
    };
  }
  return {
    callId: session.callId,
    scenarioId: opts.scenarioId,
    runIndex: opts.runIndex ?? 1,
    attempt: opts.attempt ?? 1,
    startedAt: new Date(session.callStartMs).toISOString(),
    endedAt: ended.toISOString(),
    durationMs,
    verdict: verdictFromFailure(failure),
    failure,
  };
}
