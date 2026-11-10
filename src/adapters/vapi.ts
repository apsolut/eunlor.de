import WebSocket from 'ws';

/**
 * Vapi WebSocket transport, shaped from public docs (no API keys used here).
 * Client sends a `start` message then base64 PCM16 frames; the assistant
 * replies with `transcript` and `audio` messages.
 */
export interface VapiConnectOptions {
  url: string;
  assistantId?: string;
  sampleRate?: number;
}

export interface VapiMessage {
  type: string;
  [k: string]: unknown;
}

export class VapiAdapter {
  readonly name = 'vapi';
  private ws?: WebSocket;
  private readonly inbox: VapiMessage[] = [];

  constructor(private readonly opts: VapiConnectOptions) {}

  async connect(): Promise<void> {
    this.ws = new WebSocket(this.opts.url);
    this.ws.on('message', (raw) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      try {
        this.inbox.push(JSON.parse(text) as VapiMessage);
      } catch {
        this.inbox.push({ type: 'binary', bytes: text.length });
      }
    });
    await waitOpen(this.ws);
    this.send({
      type: 'start',
      assistantId: this.opts.assistantId ?? 'local-fixture',
      audioFormat: { encoding: 'linear16', sampleRate: this.opts.sampleRate ?? 16_000 },
    });
  }

  sendAudio(pcm16: Buffer): void {
    this.send({ type: 'audio', data: pcm16.toString('base64') });
  }

  send(msg: VapiMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error('vapi socket is not open');
    this.ws.send(JSON.stringify(msg));
  }

  messages(): VapiMessage[] {
    return [...this.inbox];
  }

  async waitFor(type: string, timeoutMs = 2_000): Promise<VapiMessage> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const hit = this.inbox.find((m) => m.type === type);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error(`vapi: timed out waiting for ${type}`);
  }

  async close(): Promise<void> {
    this.ws?.close();
    this.ws = undefined;
  }
}

export function waitOpen(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.OPEN) return Promise.resolve();
  return new Promise((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
}
