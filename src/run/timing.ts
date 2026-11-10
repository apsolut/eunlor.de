import type { ScenarioSpecFile } from '../scenario/types.js';
import type { CallLatency } from './outcome.js';

/** FNV-1a style seed so the same scenario + run always gets the same timings. */
export function seedFrom(parts: Array<string | number>): number {
  let h = 2166136261;
  const s = parts.map(String).join(':');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function next(state: { n: number }): number {
  // xorshift32
  let x = state.n || 1;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  state.n = x >>> 0;
  return state.n / 0xffffffff;
}

function between(rng: { n: number }, min: number, max: number): number {
  return Math.round(min + next(rng) * (max - min));
}

export interface SimulatedTimings {
  durationMs: number;
  latency: CallLatency;
}

/**
 * Realistic, seeded call timings for text-mode mock/demo suite runs.
 * Barge-in is only filled for interruption scenarios.
 */
export function simulateTimings(scenario: ScenarioSpecFile, runIndex: number): SimulatedTimings {
  const rng = { n: seedFrom([scenario.id, runIndex]) };
  const turns = Math.max(1, scenario.persona.lines?.length ?? 2);
  const ttfwMs = between(rng, 280, 720);
  const sttProcessingMs = between(rng, 40, 90); // text mock has no batch STT
  const talkMs = turns * between(rng, 1600, 2400);
  let bargeInMs: number | undefined;
  const isBarge =
    scenario.id === 'barge-in' ||
    (scenario.tags ?? []).includes('barge-in') ||
    scenario.behavior?.bargeInAfterMs !== undefined;
  if (isBarge) {
    bargeInMs = between(rng, 180, 480);
  }
  if (scenario.expect?.drop) {
    const dropAt = scenario.behavior?.silenceAfterMs ?? scenario.behavior?.hangUpAfterMs ?? 8000;
    return {
      durationMs: dropAt + between(rng, 80, 240),
      latency: {
        ttfwMs: scenario.expect.drop === 'silence' ? undefined : ttfwMs,
        sttProcessingMs,
        bargeInMs,
        turnCount: turns,
      },
    };
  }
  return {
    durationMs: ttfwMs + talkMs,
    latency: { ttfwMs, sttProcessingMs, bargeInMs, turnCount: turns },
  };
}
