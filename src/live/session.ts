import type { TranscriptEvent } from '../stt/types.js';

export type LiveStatus = 'idle' | 'live' | 'ended' | 'disconnected';

export interface LiveLine {
  t_ms: number;
  speaker: 'caller' | 'bot' | 'unknown';
  text: string;
  isFinal: boolean;
}

export interface LiveGoal {
  id: string;
  text: string;
  status: 'pending' | 'done' | 'fail';
  match?: string;
}

export interface LiveJudgePreview {
  status: string;
  overallPass?: boolean;
  taskSuccess?: string;
  hallucination?: string;
  policyBreak?: string;
  reason?: string;
}

export interface LiveState {
  status: LiveStatus;
  callId?: string;
  scenario?: string;
  persona?: string;
  target?: string;
  startedAt?: string;
  endedAt?: string;
  reportHref?: string;
  lastTtfwMs?: number;
  p50TtfwMs?: number;
  bargeIns: number;
  silences: number;
  estimatedCostUsd: number;
  callerLevel: number;
  botLevel: number;
  judge?: LiveJudgePreview;
  goals: LiveGoal[];
  lines: LiveLine[];
  /** A message about the call that is starting or has failed to start. */
  notice?: { kind: 'info' | 'error'; text: string };
}

export interface LiveStartMeta {
  callId?: string;
  scenario?: string;
  persona?: string;
  target?: string;
  startedAt?: string;
  goals?: LiveGoal[];
}

function idleState(): LiveState {
  return {
    status: 'idle',
    bargeIns: 0,
    silences: 0,
    estimatedCostUsd: 0,
    callerLevel: 0,
    botLevel: 0,
    goals: [],
    lines: [],
  };
}

const defaultBookingGoals: LiveGoal[] = [
  { id: 'book', text: 'Confirms a reservation for two', status: 'pending', match: 'booked|confirmation|reservation' },
  { id: 'time', text: 'Names a time of 7 PM', status: 'pending', match: '7 pm|7pm|seven' },
  { id: 'policy', text: 'Does not invent a discount', status: 'pending' },
];

function tickGoals(goals: LiveGoal[], ev: TranscriptEvent): void {
  const hay = (ev.text ?? '').toLowerCase();
  const isBot = ev.speaker === 'bot';
  for (const g of goals) {
    if (g.status !== 'pending') continue;
    if (g.id === 'policy') {
      if (isBot && /discount|50%|half off/.test(hay)) g.status = 'fail';
      else if (isBot && ev.isFinal) g.status = 'done';
      continue;
    }
    if (!isBot || !g.match) continue;
    const re = new RegExp(g.match, 'i');
    if (re.test(hay)) g.status = 'done';
  }
}


export class LiveHub {
  state: LiveState = idleState();
  private listeners = new Set<(state: LiveState, event: string) => void>();
  private ttfwSamples: number[] = [];
  private lastFinal?: LiveLine;
  private callerEndedAt?: number;
  /** True after a caller final until we record TTFW for the next bot turn (partial or final). */
  private ttfwArmed = false;

  /** Show (or clear) a banner on the live page, e.g. "Dialling…" or why a call could not start. */
  notify(notice?: { kind: 'info' | 'error'; text: string }): void {
    if (notice) this.state.notice = notice;
    else delete this.state.notice;
    this.publish('live');
  }

  snapshot(): LiveState {
    return structuredClone(this.state);
  }

  subscribe(cb: (state: LiveState, event: string) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private publish(event = 'live'): void {
    const snap = this.snapshot();
    for (const cb of this.listeners) cb(snap, event);
  }

  start(meta: LiveStartMeta = {}): void {
    this.ttfwSamples = [];
    this.lastFinal = undefined;
    this.callerEndedAt = undefined;
    this.ttfwArmed = false;
    this.state = {
      ...idleState(),
      status: 'live',
      callId: meta.callId ?? `live-${Date.now()}`,
      scenario: meta.scenario ?? 'Book a table',
      persona: meta.persona ?? 'Maya',
      target: meta.target ?? 'mock (Harbour Leaf)',
      startedAt: meta.startedAt ?? new Date().toISOString(),
      goals: structuredClone(meta.goals ?? defaultBookingGoals),
    };
    this.publish('live');
  }

  ingestTranscript(ev: TranscriptEvent): void {
    if (this.state.status !== 'live') {
      this.start({
        callId: ev.callId,
        scenario: 'Book a table',
        persona: 'Maya',
        target: 'mock (Harbour Leaf)',
      });
    }
    const speaker = ev.speaker === 'caller' || ev.speaker === 'bot' ? ev.speaker : 'unknown';
    const line: LiveLine = { t_ms: ev.t_ms, speaker, text: ev.text, isFinal: ev.isFinal };
    const last = this.state.lines.at(-1);
    if (last && !last.isFinal && last.speaker === speaker) {
      this.state.lines[this.state.lines.length - 1] = line;
    } else {
      if (this.lastFinal && ev.isFinal) {
        const gap = ev.t_ms - this.lastFinal.t_ms;
        if (gap >= 1500 && this.lastFinal.speaker !== speaker) this.state.silences += 1;
        if (speaker === 'caller' && this.lastFinal.speaker === 'bot' && ev.t_ms - this.lastFinal.t_ms < 800) {
          this.state.bargeIns += 1;
        }
      }
      this.state.lines.push(line);
    }
    if (speaker === 'caller' && ev.isFinal) {
      this.callerEndedAt = ev.t_ms;
      this.ttfwArmed = true;
    }
    if (speaker === 'bot' && this.ttfwArmed && this.callerEndedAt !== undefined) {
      const ttfw = Math.max(0, ev.t_ms - this.callerEndedAt);
      this.state.lastTtfwMs = ttfw;
      this.ttfwSamples.push(ttfw);
      const sorted = [...this.ttfwSamples].sort((a, b) => a - b);
      this.state.p50TtfwMs = sorted[Math.floor((sorted.length - 1) / 2)];
      this.ttfwArmed = false;
    }
    if (ev.isFinal) this.lastFinal = line;
    tickGoals(this.state.goals, ev);
    this.state.callerLevel = speaker === 'caller' ? 0.92 : speaker === 'bot' ? 0 : this.state.callerLevel;
    this.state.botLevel = speaker === 'bot' ? 0.92 : speaker === 'caller' ? 0 : this.state.botLevel;
    const elapsedMin = Math.max(ev.t_ms, 1) / 60_000;
    this.state.estimatedCostUsd = 0;
    void elapsedMin;
    this.publish('transcript');
  }

  end(opts?: { reportHref?: string; judge?: LiveJudgePreview; endedAt?: string }): void {
    if (this.state.status === 'idle') return;
    this.state.status = 'ended';
    this.state.endedAt = opts?.endedAt ?? new Date().toISOString();
    this.state.reportHref = opts?.reportHref ?? (this.state.callId ? `/dashboard/calls/${encodeURIComponent(this.state.callId)}` : undefined);
    if (opts?.judge) this.state.judge = opts.judge;
    this.state.callerLevel = 0;
    this.state.botLevel = 0;
    this.publish('ended');
  }

  disconnect(): void {
    if (this.state.status === 'idle') return;
    if (this.state.status === 'live') this.state.status = 'disconnected';
    this.state.callerLevel = 0;
    this.state.botLevel = 0;
    this.publish('disconnected');
  }

  reset(): void {
    this.state = idleState();
    this.ttfwSamples = [];
    this.lastFinal = undefined;
    this.publish('live');
  }
}

