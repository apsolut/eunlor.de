import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeMulaw, pcm16ToWav } from './mulaw.js';

/**
 * Accumulate inbound µ-law frames and flush a WAV on stop.
 */
export class MulawRecorder {
  private chunks: Buffer[] = [];
  private totalBytes = 0;

  constructor(runDir: string) {
    mkdirSync(runDir, { recursive: true });
    this.runDir = runDir;
  }

  private readonly runDir: string;

  appendMulaw(base64Payload: string): void {
    const buf = Buffer.from(base64Payload, 'base64');
    this.chunks.push(buf);
    this.totalBytes += buf.length;
  }

  appendMulawBuffer(buf: Buffer): void {
    this.chunks.push(buf);
    this.totalBytes += buf.length;
  }

  getTotalBytes(): number {
    return this.totalBytes;
  }

  /** Decode µ-law → PCM and write inbound.wav; returns path. */
  flushWav(sampleRate = 8000): string {
    const mulaw = Buffer.concat(this.chunks);
    const pcm = decodeMulaw(mulaw);
    const wav = pcm16ToWav(pcm, sampleRate);
    const path = join(this.runDir, 'inbound.wav');
    writeFileSync(path, wav);
    writeFileSync(join(this.runDir, 'inbound.ulaw'), mulaw);
    return path;
  }
}
