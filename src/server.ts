import Fastify from 'fastify';
import websocket from '@fastify/websocket';
import type { WebSocket } from 'ws';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { buildStreamTwiml, publicUrlToWs } from './telephony/twilio.js';
import { MediaStreamHandler } from './telephony/media-stream.js';
import type { SttProvider, TranscriptEvent } from './stt/types.js';
import type { TranscriptSink } from './transcript/sink.js';
import { registerDashboard } from './dashboard/routes.js';
import formbody from '@fastify/formbody';
import { authEnabled, assertAuthBind, ensureForwardedFor, listenErrorMessage, resolvePublicBaseUrl } from './auth/policy.js';
import { registerTwilioVerification } from './auth/routes.js';
import type { AuthRuntime } from './auth/instance.js';
import { LiveHub } from './live/session.js';
import { attachInboundBot, type InboundBot } from './telephony/inbound-bot.js';
import { CallController } from './dashboard/calls.js';

export interface ServerOptions {
  host?: string;
  port?: number;
  publicBaseUrl?: string;
  runsDir?: string;
  sttProvider: SttProvider;
  /** Mid-call silence / dead-stream window (ms). Default 8000. */
  silenceMs?: number;
  scenariosDir?: string;
  /** Put the local Harbour Leaf bot on POST /inbound/twiml (live Twilio self-test). */
  inboundBot?: { harbourLeafUrl: string };
  /**
   * Import runs from a local seed directory on startup (`seeds/local` by default).
   * Pass `false` to skip. Existing run ids are left untouched.
   */
  localSeedDir?: string | false;
  /** Dashboard shows the mock-mode banner and greys out real targets. */
  mock?: boolean;
  /** Fixed tool detection for the dashboard readiness view (tests). Default: detect on this machine. */
  probes?: import('./run/readiness.js').Probes;
}


export interface EunlorServer {
  url: string;
  port: number;
  host: string;
  mediaHandler: MediaStreamHandler;
  close: () => Promise<void>;
  onTranscript: (cb: (ev: TranscriptEvent) => void) => () => void;
  emitTranscript: (ev: TranscriptEvent) => void;
  endLive: (opts?: { reportHref?: string; judge?: import('./live/session.js').LiveJudgePreview }) => void;
  startLive: (meta?: import('./live/session.js').LiveStartMeta) => void;
}

/**
 * Fastify server:
 *  - POST/GET /twiml → TwiML with <Connect><Stream>
 *  - WS /media-stream → Twilio Media Streams
 *  - GET /transcripts (SSE) → live transcript fan-out
 *  - WS /live → same events over WebSocket
 *  - GET /health
 */
export async function startServer(opts: ServerOptions): Promise<EunlorServer> {
  const host = opts.host ?? process.env.HOST ?? '0.0.0.0';
  let port = opts.port ?? Number(process.env.PORT ?? 8080);
  if (port === 0) port = await reservePort(host === '0.0.0.0' ? '127.0.0.1' : host);
  const runsDir = opts.runsDir ?? join(process.cwd(), 'runs');
  const scenariosDir = opts.scenariosDir ?? join(process.cwd(), 'scenarios');
  if (opts.localSeedDir !== false && process.env.EUNLOR_SKIP_LOCAL_SEED !== '1') {
    const { importLocalSeed, DEFAULT_LOCAL_SEED_DIR } = await import('./run/local-seed.js');
    const seedDir =
      opts.localSeedDir ??
      process.env.EUNLOR_LOCAL_SEED_DIR ??
      join(process.cwd(), DEFAULT_LOCAL_SEED_DIR);
    const seeded = importLocalSeed({ seedDir, runsDir });
    if (seeded.imported.length) {
      console.log(`[server] imported ${seeded.imported.length} local seed run(s)`);
    }
  }

  assertAuthBind(host);
  const app = Fastify({ logger: false, trustProxy: true });
  app.addHook('onRequest', (req, _reply, done) => {
    ensureForwardedFor(req.headers as Record<string, string | string[] | undefined>, req.ip ?? req.socket?.remoteAddress);
    done();
  });
  await app.register(websocket);
  let runtime: AuthRuntime | undefined;
  let inbound: InboundBot | undefined;
  const publicBase = resolvePublicBaseUrl(
    process.env,
    opts.publicBaseUrl ?? (process.env.PUBLIC_BASE_URL ? undefined : `http://127.0.0.1:${port || 8080}`),
  );
  await app.register(formbody);
  if (authEnabled()) {
    const { createAuthRuntime } = await import('./auth/instance.js');
    const { registerAuth } = await import('./auth/routes.js');
    runtime = await createAuthRuntime({ baseURL: publicBase });
    await registerAuth(app, runtime, { publicBaseUrl: publicBase, bindHost: host, runsDir });
  }
  const liveHub = new LiveHub();
  let handle: EunlorServer | undefined;
  const calls = new CallController({ runsDir, scenariosDir, liveHub, getServer: () => handle });
  await registerDashboard(app, { runsDir, scenariosDir, liveHub, authRuntime: runtime, calls, mock: opts.mock, probes: opts.probes });

  app.post('/api/live/stop', async (_req, _reply) => {
    calls.cancel();
    await mediaHandler.stopAll();
    const current = liveHub.snapshot();
    if (current.status === 'live' || current.status === 'disconnected') {
      liveHub.end({ reportHref: current.reportHref, judge: current.judge });
    }
    return liveHub.snapshot();
  });

  const transcriptListeners = new Set<(ev: TranscriptEvent) => void>();
  const liveSockets = new Set<WebSocket>();

  const mediaHandler = new MediaStreamHandler({
    runsDir,
    sttProvider: opts.sttProvider,
    silenceMs: opts.silenceMs,
    onSessionStart: (session) => {
      liveHub.start({
        callId: session.callId,
        scenario: 'Live call',
        persona: 'Caller',
        target: opts.sttProvider.name,
      });
    },
    onSessionEnd: (session) => {
      liveHub.end({ reportHref: `/dashboard/calls/${encodeURIComponent(session.callId)}` });
    },
  });

  const originalAttach = mediaHandler.attach.bind(mediaHandler);
  mediaHandler.attach = (ws: WebSocket, queryCallId?: string) => {
    originalAttach(ws, queryCallId);
    const tryWire = () => {
      const session = mediaHandler.getSession(ws);
      if (!session) {
        setTimeout(tryWire, 10);
        return;
      }
      wireSink(session.sink);
    };
    tryWire();
  };

  function publishTranscript(ev: TranscriptEvent): void {
    for (const cb of transcriptListeners) cb(ev);
    const payload = JSON.stringify(ev);
    for (const sock of liveSockets) {
      if (sock.readyState === sock.OPEN) sock.send(payload);
    }
    liveHub.ingestTranscript(ev);
  }

  function wireSink(sink: TranscriptSink): void {
    sink.on('transcript', (ev: TranscriptEvent) => publishTranscript(ev));
  }

  app.get('/health', async () => ({ ok: true, stt: opts.sttProvider.name }));

  // publicBaseUrl may depend on bound port; resolve lazily per request
  const resolvePublicBase = (): string => {
    const bound = Number((app.server.address() as { port?: number } | null)?.port ?? port);
    return (opts.publicBaseUrl ?? process.env.PUBLIC_BASE_URL ?? `http://127.0.0.1:${bound}`).replace(
      /\/$/,
      '',
    );
  };

  registerTwilioVerification(app, { publicBaseUrl: resolvePublicBase, bindHost: host });

  if (opts.inboundBot?.harbourLeafUrl) {
    inbound = await attachInboundBot(app, {
      runsDir,
      harbourLeafUrl: opts.inboundBot.harbourLeafUrl,
      publicBaseUrl: resolvePublicBase,
    });
  }

  app.all('/twiml', async (req, reply) => {
    const q = req.query as Record<string, string>;
    const body = (req.body ?? {}) as Record<string, string>;
    const callId = q.callId || body.callId || `call_${Date.now()}`;
    const wsUrl = publicUrlToWs(resolvePublicBase(), '/media-stream');
    reply.type('text/xml').send(buildStreamTwiml(wsUrl, callId));
  });

  app.all('/inbound/twiml', async (req, reply) => {
    const q = req.query as Record<string, string>;
    const body = (req.body ?? {}) as Record<string, string>;
    const callId = q.callId || body.CallSid || body.callId || `inbound_${Date.now()}`;
    const wsUrl = publicUrlToWs(resolvePublicBase(), '/inbound/media-stream');
    reply.type('text/xml').send(buildStreamTwiml(wsUrl, callId));
  });

  app.post('/twilio/status', async (req, reply) => {
    const body = req.body as Record<string, string>;
    console.log('[twilio:status]', body.CallStatus ?? body.CallSid, body);
    reply.send({ ok: true });
  });

  app.get('/media-stream', { websocket: true }, (socket, req) => {
    const q = req.query as Record<string, string>;
    mediaHandler.attach(socket, q.callId);
  });

  app.get('/live', { websocket: true }, (socket) => {
    liveSockets.add(socket);
    socket.on('close', () => liveSockets.delete(socket));
  });

  app.get('/transcripts', async (req, reply) => {
    reply.hijack();
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    reply.raw.write(': connected\n\n');

    const onEv = (ev: TranscriptEvent) => {
      reply.raw.write(`event: transcript\ndata: ${JSON.stringify(ev)}\n\n`);
    };
    const onLive = (state: import('./live/session.js').LiveState) => {
      reply.raw.write(`event: live\ndata: ${JSON.stringify(state)}\n\n`);
    };
    transcriptListeners.add(onEv);
    const unsubLive = liveHub.subscribe(onLive);
    onLive(liveHub.snapshot());
    req.raw.on('close', () => {
      transcriptListeners.delete(onEv);
      unsubLive();
    });
  });

  try {
    await app.listen({ host, port });
  } catch (err) {
    throw new Error(listenErrorMessage(err, port));
  }
  const addr = app.server.address();
  const boundPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${boundPort}`;
  console.log(`[server] listening on ${url} (stt=${opts.sttProvider.name})`);
  console.log(`[server] dashboard ${url}/dashboard`);

  handle = {
    url,
    port: boundPort,
    host,
    mediaHandler,
    close: async () => {
      await inbound?.close();
      await app.close();
      await runtime?.close();
    },
    onTranscript: (cb) => {
      transcriptListeners.add(cb);
      return () => transcriptListeners.delete(cb);
    },
    emitTranscript: publishTranscript,
    endLive: (opts) => liveHub.end(opts),
    startLive: (meta) => liveHub.start(meta),
  };
  return handle;
}


function reservePort(host: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, host, () => {
      const addr = srv.address();
      const p = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(p)));
    });
    srv.on('error', reject);
  });
}
