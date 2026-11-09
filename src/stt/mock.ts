import { EventEmitter } from 'node:events';
import type { SttProvider, SttStream, SttStreamOptions, TranscriptEvent } from './types.js';

export interface MockScriptLine {
  /** Delay from stream open (or previous line) in ms */
  delayMs: number;
  text: string;
  isFinal: boolean;
  speaker?: TranscriptEvent['speaker'];
}

const DEFAULT_SCRIPT: MockScriptLine[] = [
  { delayMs: 400, text: 'Hello', isFinal: false },
  { delayMs: 300, text: 'Hello, how can I help you?', isFinal: true },
  { delayMs: 800, text: 'I need', isFinal: false },
  { delayMs: 400, text: 'I need to reset my password.', isFinal: true },
  { delayMs: 600, text: 'Sure', isFinal: false },
  { delayMs: 350, text: 'Sure, I can help with that.', isFinal: true },
];

/**
 * Mock STT that emits a scripted transcript timeline.
 * Audio bytes are accepted but ignored (useful for e2e without Deepgram).
 */
export class MockSttStream extends EventEmitter implements SttStream {
  private timers: NodeJS.Timeout[] = [];
  private closed = false;
  private bytesReceived = 0;

  constructor(
    private readonly opts: SttStreamOptions,
    private readonly script: MockScriptLine[] = DEFAULT_SCRIPT,
  ) {
    super();
    let acc = 0;
    for (const line of this.script) {
      acc += line.delayMs;
      const delay = acc;
      const timer = setTimeout(() => {
        if (this.closed) return;
        const t_ms = Date.now() - this.opts.callStartMs;
        const ev: TranscriptEvent = {
          callId: this.opts.callId,
          speaker: line.speaker ?? this.opts.speaker ?? 'bot',
          text: line.text,
          isFinal: line.isFinal,
          t_ms,
          ts: new Date().toISOString(),
          confidence: 0.99,
        };
        this.emit('transcript', ev);
        if (line.isFinal) {
          this.emit('utterance_end', { t_ms });
        }
      }, delay);
      this.timers.push(timer);
    }
  }

  sendAudio(chunk: Buffer): void {
    this.bytesReceived += chunk.length;
  }

  getBytesReceived(): number {
    return this.bytesReceived;
  }

  async close(): Promise<void> {
    this.closed = true;
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.emit('close');
  }
}

export class MockSttProvider implements SttProvider {
  readonly name = 'mock';

  constructor(private readonly script?: MockScriptLine[]) {}

  createStream(opts: SttStreamOptions): SttStream {
    return new MockSttStream(opts, this.script);
  }
}
