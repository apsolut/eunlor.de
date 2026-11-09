import { EventEmitter } from 'node:events';
import type { SttProvider, SttStream, SttStreamOptions } from './types.js';

/**
 * Stub Deepgram adapter.
 * Real streaming WS wiring is deferred until provider research lands.
 * Instantiating is fine; createStream throws so --mock stays the default path.
 */
export class DeepgramSttStream extends EventEmitter implements SttStream {
  sendAudio(_chunk: Buffer): void {
    /* stub */
  }
  async close(): Promise<void> {
    this.emit('close');
  }
}

export class DeepgramSttProvider implements SttProvider {
  readonly name = 'deepgram-stub';

  constructor(private readonly apiKey?: string) {}

  createStream(_opts: SttStreamOptions): SttStream {
    void this.apiKey;
    throw new Error(
      'Deepgram STT is a stub pending provider research. Use --mock or MOCK_STT=1.',
    );
  }
}
