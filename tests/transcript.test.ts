import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MockSttProvider } from '../src/stt/mock.js';
import { TranscriptSink } from '../src/transcript/sink.js';
import type { TranscriptEvent } from '../src/stt/types.js';

describe('transcript event ordering', () => {
  it('mock STT emits interim then final in order', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-'));
    const callId = 'order-test';
    const sink = new TranscriptSink({ callId, runsDir: dir });
    const events: TranscriptEvent[] = [];
    sink.on('transcript', (e) => events.push(e));

    const stt = new MockSttProvider([
      { delayMs: 20, text: 'Hi', isFinal: false },
      { delayMs: 30, text: 'Hi there', isFinal: true },
      { delayMs: 20, text: 'Bye', isFinal: true },
    ]).createStream({ callId, callStartMs: Date.now(), speaker: 'bot' });

    stt.on('transcript', (e) => sink.push(e));

    await new Promise((r) => setTimeout(r, 200));
    await stt.close();
    await sink.close();

    expect(events.length).toBe(3);
    expect(events.map((e) => e.text)).toEqual(['Hi', 'Hi there', 'Bye']);
    expect(events.map((e) => e.isFinal)).toEqual([false, true, true]);
    // timestamps non-decreasing
    for (let i = 1; i < events.length; i++) {
      expect(events[i]!.t_ms).toBeGreaterThanOrEqual(events[i - 1]!.t_ms);
    }

    const jsonl = readFileSync(join(dir, callId, 'transcript.jsonl'), 'utf8')
      .trim()
      .split('\n');
    expect(jsonl.length).toBe(3);

    rmSync(dir, { recursive: true, force: true });
  });
});
