import type { EventEmitter } from 'node:events';

export type Speaker = 'caller' | 'bot' | 'unknown';

export interface TranscriptEvent {
  callId: string;
  speaker: Speaker;
  text: string;
  isFinal: boolean;
  /** Milliseconds since call start */
  t_ms: number;
  /** Wall-clock ISO timestamp */
  ts: string;
  /** Optional confidence 0..1 */
  confidence?: number;
  /** Wall time of our STT job, when the provider reports it. */
  sttProcessingMs?: number;
  /** Duration of the audio that was sent, in ms. */
  audioDurationMs?: number;
}

export interface SttStreamOptions {
  callId: string;
  /** Sample rate of inbound µ-law / PCM; Twilio Media Streams = 8000 */
  sampleRate?: number;
  /** Encoding of audio chunks pushed via sendAudio */
  encoding?: 'mulaw' | 'linear16';
  speaker?: Speaker;
  /** Call start epoch ms for t_ms */
  callStartMs: number;
}

export interface SttStream extends EventEmitter {
  /** Push raw audio (µ-law bytes or linear16 little-endian). */
  sendAudio(chunk: Buffer): void;
  /** Signal end of audio; resolves when stream is fully closed. */
  close(): Promise<void>;
  on(event: 'transcript', listener: (ev: TranscriptEvent) => void): this;
  on(event: 'utterance_end', listener: (ev: { t_ms: number }) => void): this;
  on(event: 'error', listener: (err: Error) => void): this;
  on(event: 'close', listener: () => void): this;
}

export interface SttProvider {
  readonly name: string;
  createStream(opts: SttStreamOptions): SttStream;
}
