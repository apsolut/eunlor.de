/**
 * Basic latency scaffold: time from caller utterance end → first bot word.
 * Week 1 records the metric; later weeks enrich with turn-level scoring.
 */

export interface LatencySample {
  callId: string;
  /** ms from call start when caller utterance ended */
  callerUtteranceEndMs: number;
  /** ms from call start of first bot transcript (interim or final) */
  firstBotWordMs: number;
  /** firstBotWordMs - callerUtteranceEndMs (agent, not STT job time) */
  timeToFirstWordMs: number;
  /** Wall time spent in our STT, when known. */
  sttProcessingMs?: number;
}

export class LatencyTracker {
  private callerUtteranceEndMs: number | null = null;
  private firstBotWordMs: number | null = null;
  private sample: LatencySample | null = null;
  private pendingSttMs: number | undefined;

  constructor(private readonly callId: string) {}

  markCallerUtteranceEnd(t_ms: number): void {
    // Keep the latest caller utterance end before a bot reply
    if (this.firstBotWordMs !== null && t_ms > this.firstBotWordMs) {
      // new turn
      this.firstBotWordMs = null;
      this.sample = null;
    }
    this.callerUtteranceEndMs = t_ms;
  }

  markBotTranscript(t_ms: number): LatencySample | null {
    if (this.callerUtteranceEndMs === null) return null;
    if (this.firstBotWordMs !== null) return this.sample;
    this.firstBotWordMs = t_ms;
    this.sample = {
      callId: this.callId,
      callerUtteranceEndMs: this.callerUtteranceEndMs,
      firstBotWordMs: t_ms,
      timeToFirstWordMs: t_ms - this.callerUtteranceEndMs,
      sttProcessingMs: this.pendingSttMs,
    };
    return this.sample;
  }

  noteSttProcessing(ms: number): LatencySample | null {
    this.pendingSttMs = ms;
    if (this.sample) this.sample.sttProcessingMs = ms;
    return this.sample;
  }

  getSample(): LatencySample | null {
    return this.sample;
  }
}
