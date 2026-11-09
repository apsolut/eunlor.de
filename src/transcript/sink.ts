import { EventEmitter } from 'node:events';
import { createWriteStream, mkdirSync, type WriteStream } from 'node:fs';
import { join } from 'node:path';
import type { TranscriptEvent } from '../stt/types.js';

export interface TranscriptSinkOptions {
  callId: string;
  runsDir: string;
}

/**
 * Fan-out for live transcript events: console, SSE/WS subscribers, JSONL file.
 */
export class TranscriptSink extends EventEmitter {
  private jsonl: WriteStream;
  private readonly runDir: string;
  readonly events: TranscriptEvent[] = [];

  constructor(opts: TranscriptSinkOptions) {
    super();
    this.runDir = join(opts.runsDir, opts.callId);
    mkdirSync(this.runDir, { recursive: true });
    this.jsonl = createWriteStream(join(this.runDir, 'transcript.jsonl'), { flags: 'a' });
  }

  getRunDir(): string {
    return this.runDir;
  }

  push(ev: TranscriptEvent): void {
    this.events.push(ev);
    const line = JSON.stringify(ev);
    this.jsonl.write(line + '\n');
    const tag = ev.isFinal ? 'FINAL' : 'interim';
    console.log(`[transcript ${ev.t_ms}ms] (${ev.speaker}/${tag}) ${ev.text}`);
    this.emit('transcript', ev);
  }

  async close(): Promise<void> {
    await new Promise<void>((resolve, reject) => {
      this.jsonl.end((err: Error | null | undefined) => (err ? reject(err) : resolve()));
    });
  }
}
