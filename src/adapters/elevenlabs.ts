import WebSocket from 'ws';
import { waitOpen } from './vapi.js';

/**
 * ElevenLabs Agents / ConvAI WebSocket client, shaped from public docs.
 * Handshake: conversation_initiation_client_data
 * Uplink: { user_audio_chunk: base64 }
 * Downlink: { type: 'audio' | 'agent_response' | 'ping', ... }
 */
export interface ElevenLabsConnectOptions {
  url: string;
  agentId?: string;
}

export interface ElevenLabsMessage {
  type?: string;
  user_audio_chunk?: string;
  agent_response?: string;
  audio_event?: { audio_base_64?: string };
  [k: string]: unknown;
}

export class ElevenLabsAgentAdapter {
  readonly name = 'elevenlabs-agents';
  private ws?: WebSocket;
  private readonly inbox: ElevenLabsMessage[] = [];

  constructor(private readonly opts: ElevenLabsConnectOptions) {}

  async connect(): Promise<void> {
    const url = this.opts.agentId && !this.opts.url.includes('agent_id=')
      ? `${this.opts.url}${this.opts.url.includes('?') ? '&' : '?'}agent_id=${encodeURIComponent(this.opts.agentId)}`
      : this.opts.url;
    this.ws = new WebSocket(url);
    this.ws.on('message', (raw) => {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      this.inbox.push(JSON.parse(text) as ElevenLabsMessage);
    });
    await waitOpen(this.ws);
    this.send({ type: 'conversation_initiation_client_data', agent_id: this.opts.agentId ?? 'local-fixture' });
  }

  sendAudio(pcm16: Buffer): void {
    this.send({ user_audio_chunk: pcm16.toString('base64') });
  }

  send(msg: ElevenLabsMessage): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) throw new Error('elevenlabs socket is not open');
    this.ws.send(JSON.stringify(msg));
  }

  messages(): ElevenLabsMessage[] {
    return [...this.inbox];
  }

  async waitFor(pred: (m: ElevenLabsMessage) => boolean, timeoutMs = 2_000): Promise<ElevenLabsMessage> {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const hit = this.inbox.find(pred);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('elevenlabs: timed out waiting for message');
  }

  async close(): Promise<void> {
    this.ws?.close();
    this.ws = undefined;
  }
}
