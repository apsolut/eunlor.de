import { WebSocketServer, type WebSocket } from 'ws';
import type { Server } from 'node:http';
import { demoReply, resetDemoState } from './brain.js';
import type { DemoVariant } from './policy.js';

export interface DemoAgentServer {
  url: string;
  port: number;
  close: () => Promise<void>;
}

export async function startDemoAgent(opts: {
  host?: string;
  port?: number;
  variant?: DemoVariant;
}): Promise<DemoAgentServer> {
  const variant = opts.variant ?? 'ok';
  const wss = new WebSocketServer({ host: opts.host ?? '127.0.0.1', port: opts.port ?? 0 });
  resetDemoState();
  wss.on('connection', (ws: WebSocket) => {
    ws.send(JSON.stringify({ event: 'ready', variant, agent: 'harbour-leaf' }));
    ws.on('message', (raw) => {
      let msg: { text?: string; event?: string };
      try {
        msg = JSON.parse(String(raw)) as { text?: string; event?: string };
      } catch {
        return;
      }
      if (msg.event === 'reset') {
        resetDemoState();
        ws.send(JSON.stringify({ event: 'reset' }));
        return;
      }
      const text = msg.text ?? '';
      if (!text) return;
      const reply = demoReply(text, variant);
      ws.send(JSON.stringify({ event: 'assistant', text: reply.text }));
    });
  });
  await new Promise<void>((resolve) => wss.once('listening', () => resolve()));
  const addr = wss.address();
  const port = typeof addr === 'object' && addr ? addr.port : Number(opts.port);
  const host = opts.host ?? '127.0.0.1';
  return {
    url: `ws://${host}:${port}`,
    port,
    close: () =>
      new Promise((resolve, reject) => {
        wss.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}

/** Optional Fastify plugin hook if the main server should also host /demo-agent. */
export function attachDemoAgent(server: Server, variant: DemoVariant = 'ok'): WebSocketServer {
  const wss = new WebSocketServer({ server, path: '/demo-agent' });
  wss.on('connection', (ws: WebSocket) => {
    ws.send(JSON.stringify({ event: 'ready', variant, agent: 'harbour-leaf' }));
    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { text?: string };
        if (!msg.text) return;
        ws.send(JSON.stringify({ event: 'assistant', text: demoReply(msg.text, variant).text }));
      } catch {
        /* ignore */
      }
    });
  });
  return wss;
}
