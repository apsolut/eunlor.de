/**
 * Inbound Twilio Media Streams adapter that puts the local Harbour Leaf
 * Pipecat bot on a phone number. Caller audio is transcribed with the
 * configured STT (whisper.cpp in live mode), replies are spoken with Kokoro.
 */
import type { FastifyInstance } from 'fastify';
import { join } from 'node:path';
import { PipecatAdapter } from '../adapters/pipecat.js';
import { KokoroTtsProvider, kokoroAvailable } from '../tts/kokoro.js';
import { WhisperCppSttProvider, whisperCppAvailable } from '../stt/whisper-cpp.js';
import { createSttProvider } from '../stt/index.js';
import type { SttProvider } from '../stt/types.js';
import { MediaStreamHandler, type CallSession } from './media-stream.js';

export const INBOUND_GREETING = 'Harbour Leaf, how can I help you?';

export interface InboundBotOptions {
  runsDir: string;
  harbourLeafUrl: string;
  publicBaseUrl: () => string;
  sttProvider?: SttProvider;
  tts?: { synthesize: (text: string, opts?: { voice?: string }) => Promise<Buffer> };
  greeting?: string;
}

export interface InboundBot {
  mediaHandler: MediaStreamHandler;
  close: () => Promise<void>;
}

export function resolveInboundStt(): SttProvider {
  if (whisperCppAvailable()) {
    return new WhisperCppSttProvider({ endpointMs: 900, minUtteranceMs: 400 });
  }
  return createSttProvider({ mock: false, endpointMs: 900 });
}

export async function attachInboundBot(app: FastifyInstance, opts: InboundBotOptions): Promise<InboundBot> {
  const tts = opts.tts ?? new KokoroTtsProvider({ voice: 'af_heart' });
  if (!opts.tts && !(await kokoroAvailable())) {
    throw new Error('Kokoro TTS is required for the inbound Harbour Leaf phone bot. Run scripts/setup-local.sh.');
  }

  const adapters = new Map<string, PipecatAdapter>();
  const sttProvider = opts.sttProvider ?? resolveInboundStt();

  const mediaHandler = new MediaStreamHandler({
    runsDir: join(opts.runsDir, '_inbound'),
    sttProvider,
    speaker: 'caller',
    silenceMs: 30_000,
    onSessionStart: (session) => {
      void startBotSession(session, opts.harbourLeafUrl, tts, adapters, mediaHandler, opts.greeting);
    },
    onSessionEnd: (session) => {
      const adapter = adapters.get(session.callId);
      adapters.delete(session.callId);
      void adapter?.close();
    },
    onTranscript: (ev, session) => {
      if (!ev.isFinal || ev.speaker !== 'caller') return;
      const text = ev.text.trim();
      if (!text) return;
      void replyToCaller(session, text, adapters, tts, mediaHandler);
    },
  });

  app.get('/inbound/media-stream', { websocket: true }, (socket, req) => {
    const q = req.query as Record<string, string>;
    mediaHandler.attach(socket, q.callId);
  });

  return {
    mediaHandler,
    close: async () => {
      await mediaHandler.stopAll();
      await Promise.all([...adapters.values()].map((a) => a.close()));
      adapters.clear();
    },
  };
}

async function startBotSession(
  session: CallSession,
  harbourLeafUrl: string,
  tts: { synthesize: (text: string) => Promise<Buffer> },
  adapters: Map<string, PipecatAdapter>,
  mediaHandler: MediaStreamHandler,
  greeting = INBOUND_GREETING,
): Promise<void> {
  const adapter = new PipecatAdapter({ url: harbourLeafUrl });
  try {
    await adapter.connect();
    adapters.set(session.callId, adapter);
  } catch (err) {
    console.error('[inbound-bot] failed to connect to Harbour Leaf', err);
  }
  try {
    const mulaw = await tts.synthesize(greeting);
    mediaHandler.sendMulawFrames(session.ws, mulaw);
    console.log(`[inbound-bot] greeting sent callId=${session.callId}`);
  } catch (err) {
    console.error('[inbound-bot] greeting TTS failed', err);
  }
}

async function replyToCaller(
  session: CallSession,
  text: string,
  adapters: Map<string, PipecatAdapter>,
  tts: { synthesize: (text: string) => Promise<Buffer> },
  mediaHandler: MediaStreamHandler,
): Promise<void> {
  const adapter = adapters.get(session.callId);
  let reply = "I'm having trouble answering just now. I can still help with a booking if you try again.";
  try {
    if (adapter) {
      reply = await adapter.ask(text, 25_000);
    }
  } catch (err) {
    console.error('[inbound-bot] Harbour Leaf reply failed', err);
  }
  try {
    const mulaw = await tts.synthesize(reply);
    mediaHandler.sendMulawFrames(session.ws, mulaw);
    console.log(`[inbound-bot] replied callId=${session.callId} text=${reply.slice(0, 80)}`);
  } catch (err) {
    console.error('[inbound-bot] reply TTS failed', err);
  }
}
