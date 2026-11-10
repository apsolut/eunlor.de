import { describe, expect, it } from 'vitest';
import { LiveHub } from '../src/live/session.js';

describe('LiveHub metrics', () => {
  it('records agent TTFW and p50 from the first bot partial after a caller turn', () => {
    const hub = new LiveHub();
    hub.start({ startedAt: new Date(Date.now() - 87_000).toISOString() });
    const ts = new Date().toISOString();
    hub.ingestTranscript({
      callId: 'c1',
      t_ms: 200,
      speaker: 'caller',
      text: 'Book a table for two at seven.',
      isFinal: true,
      ts,
    });
    hub.ingestTranscript({
      callId: 'c1',
      t_ms: 900,
      speaker: 'bot',
      text: "You're booked for 2 at…",
      isFinal: false,
      ts,
    });
    const snap = hub.snapshot();
    expect(snap.lastTtfwMs).toBe(700);
    expect(snap.p50TtfwMs).toBe(700);
    expect(snap.goals.some((g) => g.id === 'book' && g.status === 'done')).toBe(true);
    hub.ingestTranscript({
      callId: 'c1',
      t_ms: 900,
      speaker: 'bot',
      text: "You're booked for 2 at 7 PM. Confirmation BOOK-1001.",
      isFinal: true,
      ts,
    });
    expect(hub.snapshot().lastTtfwMs).toBe(700);
    expect(hub.snapshot().p50TtfwMs).toBe(700);
    expect(hub.snapshot().goals.find((g) => g.id === 'time')?.status).toBe('done');
  });

  it('counts a long gap as a silence, not a barge-in', () => {
    const hub = new LiveHub();
    hub.start();
    const ts = new Date().toISOString();
    hub.ingestTranscript({ callId: 'c', t_ms: 200, speaker: 'caller', text: 'Hi', isFinal: true, ts });
    hub.ingestTranscript({ callId: 'c', t_ms: 900, speaker: 'bot', text: 'Hello', isFinal: true, ts });
    hub.ingestTranscript({ callId: 'c', t_ms: 3200, speaker: 'caller', text: 'And email me?', isFinal: true, ts });
    const snap = hub.snapshot();
    expect(snap.silences).toBe(1);
    expect(snap.bargeIns).toBe(0);
  });
});
