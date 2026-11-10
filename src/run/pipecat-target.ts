import { PipecatAdapter } from '../adapters/pipecat.js';

export interface PipecatSession {
  ask: (text: string) => Promise<string>;
  close: () => Promise<void>;
}

/** Open one WebSocket session against a live Pipecat bot. */
export async function openPipecatSession(url: string): Promise<PipecatSession> {
  const client = new PipecatAdapter({ url, sampleRate: 16_000 });
  await client.connect();
  return {
    ask: (text) => client.ask(text, Number(process.env.EUNLOR_PIPECAT_TIMEOUT_MS ?? 60_000)),
    close: () => client.close(),
  };
}
