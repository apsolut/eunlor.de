import { describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import { VapiAdapter } from '../src/adapters/vapi.js';
import { ElevenLabsAgentAdapter } from '../src/adapters/elevenlabs.js';
import { PipecatAdapter } from '../src/adapters/pipecat.js';

async function listen(): Promise<{ url: string; wss: WebSocketServer; close: () => Promise<void> }> {
  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise<void>((resolve) => wss.once('listening', resolve));
  const port = (wss.address() as { port: number }).port;
  return {
    url: `ws://127.0.0.1:${port}`,
    wss,
    close: () => new Promise((resolve) => wss.close(() => resolve())),
  };
}

function onJson(ws: WebSocket, handler: (msg: Record<string, unknown>, reply: (m: unknown) => void) => void): void {
  const reply = (m: unknown) => ws.send(JSON.stringify(m));
  ws.on('message', (raw) => {
    const text = typeof raw === 'string' ? raw : raw.toString('utf8');
    handler(JSON.parse(text) as Record<string, unknown>, reply);
  });
}

describe('provider adapters against mock servers', () => {
  it('Vapi start + audio yields transcript and audio', async () => {
    const srv = await listen();
    srv.wss.on('connection', (ws) => {
      onJson(ws, (msg, reply) => {
        if (msg.type === 'start') reply({ type: 'ready', assistantId: msg.assistantId });
        if (msg.type === 'audio') {
          reply({ type: 'transcript', text: 'Harbour Leaf, how can I help?' });
          reply({ type: 'audio', data: Buffer.from('beep').toString('base64') });
        }
      });
    });
    const client = new VapiAdapter({ url: srv.url, assistantId: 'asst_test' });
    try {
      await client.connect();
      expect((await client.waitFor('ready')).assistantId).toBe('asst_test');
      client.sendAudio(Buffer.from([0, 0, 1, 0]));
      const tr = await client.waitFor('transcript');
      expect(tr.text).toMatch(/Harbour Leaf/);
      expect((await client.waitFor('audio')).data).toBeTruthy();
    } finally {
      await client.close();
      await srv.close();
    }
  });

  it('ElevenLabs Agents handshake and audio chunk', async () => {
    const srv = await listen();
    srv.wss.on('connection', (ws) => {
      onJson(ws, (msg, reply) => {
        if (msg.type === 'conversation_initiation_client_data') {
          reply({ type: 'conversation_initiation_metadata', conversation_id: 'c1' });
        }
        if (typeof msg.user_audio_chunk === 'string') {
          reply({ type: 'agent_response', agent_response: 'We open at 17:00.' });
          reply({ type: 'audio', audio_event: { audio_base_64: Buffer.from('pcm').toString('base64') } });
        }
      });
    });
    const client = new ElevenLabsAgentAdapter({ url: srv.url, agentId: 'agent_test' });
    try {
      await client.connect();
      const meta = await client.waitFor((m) => m.type === 'conversation_initiation_metadata');
      expect(meta.conversation_id).toBe('c1');
      client.sendAudio(Buffer.from([0, 0]));
      const spoken = await client.waitFor((m) => m.type === 'agent_response');
      expect(spoken.agent_response).toMatch(/17:00/);
      const audio = await client.waitFor((m) => m.type === 'audio');
      expect(audio.audio_event?.audio_base_64).toBeTruthy();
    } finally {
      await client.close();
      await srv.close();
    }
  });

  it('Pipecat JSON frames: start, audio, text', async () => {
    const srv = await listen();
    srv.wss.on('connection', (ws) => {
      onJson(ws, (msg, reply) => {
        if (msg.type === 'start') reply({ type: 'ready' });
        if (msg.type === 'audio') reply({ type: 'transcription', text: 'hello', role: 'user' });
        if (msg.type === 'text') reply({ type: 'text', text: 'table booked', role: 'assistant' });
      });
    });
    const client = new PipecatAdapter({ url: srv.url });
    try {
      await client.connect();
      expect((await client.waitFor('ready')).type).toBe('ready');
      client.sendAudio(Buffer.from([0, 0]));
      expect((await client.waitFor('transcription')).text).toBe('hello');
      client.sendText('book a table');
      expect((await client.waitFor('text')).text).toBe('table booked');
    } finally {
      await client.close();
      await srv.close();
    }
  });
});
