import { describe, expect, it } from 'vitest';
import { loadSuite } from '../src/scenario/load.js';
import { simulateTimings, seedFrom } from '../src/run/timing.js';

describe('seeded mock timings', () => {
  it('is deterministic for a scenario and run, and fills barge-in on interruptions', () => {
    const [booking] = loadSuite('scenarios/01-book-table.yaml');
    const [barge] = loadSuite('scenarios/07-barge-in.yaml');
    const a = simulateTimings(booking, 1);
    const b = simulateTimings(booking, 1);
    const c = simulateTimings(booking, 2);
    expect(a.durationMs).toBe(b.durationMs);
    expect(a.latency.ttfwMs).toBe(b.latency.ttfwMs);
    expect(a.durationMs).toBeGreaterThan(1000);
    expect(a.latency.ttfwMs).toBeGreaterThanOrEqual(280);
    expect(c.latency.ttfwMs).not.toBe(a.latency.ttfwMs);
    expect(simulateTimings(barge, 1).latency.bargeInMs).toBeGreaterThan(100);
    expect(simulateTimings(booking, 1).latency.bargeInMs).toBeUndefined();
    expect(seedFrom(['a'])).toBe(seedFrom(['a']));
  });
});
