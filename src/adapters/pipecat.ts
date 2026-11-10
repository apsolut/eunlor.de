import WebSocket from 'ws';
import { waitOpen } from './vapi.js';

/**
 * Pipecat WebSocket transport (JSON frames). Compatible with the public
 * websocket input/output frame shape used by pipecat-ai examples:
 *   { type: 'audio', data: base64, sampleRate, numChannels }
 *   { type: 'text' | 'transcription', text, role }
 */
export interface PipecatConnectOptions {
  url: string;
  sampleRate?: number;
}

export interface PipecatFrame {
  type: string;
  data?: string;
  text?: string;
  role?: string;
  sampleRate?: number;
  numChannels?: number;
  [k: string]: unknown;
}

export class PipecatAdapter {
  readonly name = 'pipecat-ws';
  private ws?: WebSocket;
  private readonly inbox: PipecatFrame[] = [];
  private seen = 0;

  constructor(private readonly opts: PipecatConnectOptions) {}

  async connect(): Promise<void> {
    this.ws = new WebSocket(this.opts.url);
    this.ws.on('message', (raw) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      this.inbox.push(JSON.parse(text) as PipecatFrame);
    });
    await waitOpen(this.ws);
    this.send({ type: 'start', sampleRate: this.opts.sampleRate ?? 16_000, numChannels: 1 });
  }

  sendAudio(pcm16: Buffer): void {
    this.send({
      type: 'audio',
      data: pcm16.toString('base64'),
      sampleRate: this.opts.sampleRate ?? 16_000,
      numChannels: 1,
    });
  }

  sendText(text: string): void {
    this.send({ type: 'text', text, role: 'user' });
  }

  send(frame: PipecatFrame): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error('pipecat socket is not open');
    this.ws.send(JSON.stringify(frame));
  }

  messages(): PipecatFrame[] {
    return [...this.inbox];
  }

  async waitFor(type: string, timeoutMs = 2_000): Promise<PipecatFrame> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const idx = this.inbox.findIndex((m, i) => i >= this.seen && m.type === type);
      if (idx >= 0) {
        this.seen = idx + 1;
        return this.inbox[idx]!;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`pipecat: timed out waiting for ${type}`);
  }

  /**
   * Send a user utterance and wait for the next assistant text/transcription
   * frame from a live Pipecat transport.
   */
  async ask(text: string, timeoutMs = 20_000): Promise<string> {
    this.sendText(text);
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const idx = this.inbox.findIndex((m, i) => {
        if (i < this.seen) return false;
        if (m.type !== 'text' && m.type !== 'transcription') return false;
        const role = String(m.role ?? 'assistant');
        return role !== 'user';
      });
      if (idx >= 0) {
        this.seen = idx + 1;
        const frame = this.inbox[idx]!;
        const out = (frame.text ?? '').trim();
        if (out) return out;
      }
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`pipecat: timed out waiting for a reply to: ${text}`);
  }

  async close(): Promise<void> {
    this.ws?.close();
    this.ws = undefined;
  }
}
