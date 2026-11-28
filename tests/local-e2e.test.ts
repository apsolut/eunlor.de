import { describe, expect, it } from 'vitest';
import { RUN_LOCAL_STACK_TESTS } from './setup-hermetic.js';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { whisperCppAvailable } from '../src/stt/whisper-cpp.js';
import { kokoroAvailable } from '../src/tts/kokoro.js';
import { ollamaAvailable } from '../src/llm/ollama.js';
import { runLocalE2e } from '../src/run/local-e2e.js';

describe('free local mode e2e', () => {
  it('runs Kokoro → mock telephony → whisper.cpp → Ollama judge and saves artifacts', async (ctx) => {
    if (!RUN_LOCAL_STACK_TESTS || !whisperCppAvailable() || !(await kokoroAvailable()) || !(await ollamaAvailable())) {
      ctx.skip();
      return;
    }
    const result = await runLocalE2e({
      host: '127.0.0.1',
      port: 0,
      text: 'Hello from Eunlor. I would like to book a table for two at seven.',
      callId: 'local-e2e-test',
    });
    expect(result.transcriptText.toLowerCase()).toMatch(/eunlor/);
    expect(result.transcriptText.toLowerCase()).toMatch(/two at seven/);
    expect(result.transcriptText.toLowerCase()).toMatch(/book a (table|cable)/);
    expect(existsSync(result.wavPath)).toBe(true);
    expect(existsSync(result.transcriptPath)).toBe(true);
    expect(readFileSync(result.transcriptPath, 'utf8').length).toBeGreaterThan(0);
    expect(result.judge).toBeDefined();
    expect(result.judge?.status).not.toBe('judge_error');
    expect(result.judge?.reason.length).toBeGreaterThan(0);
    const inbound = join(result.runDir, 'inbound.wav');
    expect(existsSync(inbound)).toBe(true);
    const jsonl = readFileSync(join(result.runDir, 'transcript.jsonl'), 'utf8');
    expect(jsonl).toMatch(/"speaker":"caller"/);
    expect(jsonl).toMatch(/"speaker":"bot"/);
    const latency = JSON.parse(readFileSync(join(result.runDir, 'latency.json'), 'utf8')) as {
      timeToFirstWordMs?: number;
      sttProcessingMs?: number;
    };
    expect(latency.timeToFirstWordMs).toBeLessThan(2000);
    expect(latency.sttProcessingMs).toBeGreaterThan(0);
  }, { timeout: 120_000, retry: 2 });
});
