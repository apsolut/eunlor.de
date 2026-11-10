import type { WebSocket } from 'ws';
import { MulawRecorder } from '../audio/recorder.js';
import { LatencyTracker } from '../metrics/latency.js';
import type { Speaker, SttProvider, SttStream, TranscriptEvent } from '../stt/types.js';
import { chunkMulawFrames } from './twilio.js';
import { TranscriptSink } from '../transcript/sink.js';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { StreamDropDetector, type DropDetection } from '../run/drop-detector.js';

export type MediaStreamEventType = 'connected' | 'start' | 'media' | 'mark' | 'stop';

export interface TwilioMediaMessage {
  event: MediaStreamEventType | string;
  sequenceNumber?: string;
  streamSid?: string;
  start?: {
    streamSid: string;
    accountSid: string;
    callSid: string;
    tracks: string[];
    customParameters?: Record<string, string>;
    mediaFormat?: { encoding: string; sampleRate: number; channels: number };
  };
  media?: {
    track: string;
    chunk: string;
    timestamp: string;
    payload: string;
  };
  mark?: { name: string };
  stop?: { accountSid: string; callSid: string };
}

export interface CallSession {
  callId: string;
  streamSid?: string;
  callSid?: string;
  callStartMs: number;
  sink: TranscriptSink;
  recorder: MulawRecorder;
  latency: LatencyTracker;
  stt: SttStream;
  /** Outbound mulaw frames waiting to be sent back to Twilio (caller-persona TTS). */
  outboundQueue: Buffer[];
  ws: WebSocket;
  dropDetector: StreamDropDetector;
  drop?: DropDetection;
  endedBy?: 'stop' | 'close';
  privateDropTimer?: ReturnType<typeof setInterval>;
  finalizing?: Promise<void>;
}

export interface MediaStreamHandlerOptions {
  runsDir: string;
  sttProvider: SttProvider;
  /** Resolve callId from custom params / query; default uses customParameters.callId or generated. */
  resolveCallId?: (msg: TwilioMediaMessage, queryCallId?: string) => string;
  onSessionStart?: (session: CallSession) => void;
  onSessionEnd?: (session: CallSession) => void;
  onTranscript?: (ev: TranscriptEvent, session: CallSession) => void;
  /** Label applied to the inbound (callee or caller) STT stream. Default bot. */
  speaker?: Speaker;
  /** Mid-call silence / dead-stream window. Default 8s. */
  silenceMs?: number;
}

/**
 * Handle one Twilio Media Streams WebSocket connection.
 * Supports two-way audio: inbound media → STT/recorder; outboundQueue → media events back.
 */
export class MediaStreamHandler {
  private sessions = new Map<WebSocket, CallSession>();

  constructor(private readonly opts: MediaStreamHandlerOptions) {}

  getSession(ws: WebSocket): CallSession | undefined {
    return this.sessions.get(ws);
  }

  getSessions(): CallSession[] {
    return [...this.sessions.values()];
  }

  async stopAll(): Promise<string[]> {
    const ids: string[] = [];
    for (const [ws, session] of [...this.sessions.entries()]) {
      ids.push(session.callId);
      if (session.endedBy !== 'stop') {
        session.endedBy = 'stop';
        await this.finalize(session);
        this.sessions.delete(ws);
        try { ws.close(); } catch { /* already closed */ }
        this.opts.onSessionEnd?.(session);
      }
    }
    return ids;
  }

  attach(ws: WebSocket, queryCallId?: string): void {
    ws.on('message', (raw) => {
      void this.onMessage(ws, raw.toString(), queryCallId);
    });
    ws.on('close', () => {
      void this.onClose(ws);
    });
    ws.on('error', (err) => {
      console.error('[media-stream] ws error', err);
    });
  }

  /** Queue µ-law audio to send toward the callee (future TTS persona). */
  sendMulawToCall(ws: WebSocket, mulaw: Buffer): void {
    const session = this.sessions.get(ws);
    if (!session?.streamSid) {
      session?.outboundQueue.push(mulaw);
      return;
    }
    this.emitMedia(ws, session.streamSid, mulaw);
  }

  /** Send a complete utterance as 20 ms µ-law frames. */
  sendMulawFrames(ws: WebSocket, mulaw: Buffer, frameSize = 160): void {
    for (const frame of chunkMulawFrames(mulaw, frameSize)) {
      this.sendMulawToCall(ws, frame);
    }
  }

  flushOutbound(session: CallSession): void {
    if (!session.streamSid) return;
    while (session.outboundQueue.length) {
      const chunk = session.outboundQueue.shift()!;
      this.emitMedia(session.ws, session.streamSid, chunk);
    }
  }

  private emitMedia(ws: WebSocket, streamSid: string, mulaw: Buffer): void {
    if (ws.readyState !== ws.OPEN) return;
    const msg = {
      event: 'media',
      streamSid,
      media: {
        payload: mulaw.toString('base64'),
      },
    };
    ws.send(JSON.stringify(msg));
  }

  private async onMessage(ws: WebSocket, raw: string, queryCallId?: string): Promise<void> {
    let msg: TwilioMediaMessage;
    try {
      msg = JSON.parse(raw) as TwilioMediaMessage;
    } catch {
      console.warn('[media-stream] non-JSON frame ignored');
      return;
    }

    switch (msg.event) {
      case 'connected':
        console.log('[media-stream] connected');
        break;
      case 'start':
        this.onStart(ws, msg, queryCallId);
        break;
      case 'media':
        this.onMedia(ws, msg);
        break;
      case 'mark':
        console.log('[media-stream] mark', msg.mark?.name);
        break;
      case 'stop':
        await this.onStop(ws, msg);
        break;
      default:
        // ignore unknown
        break;
    }
  }

  private onStart(ws: WebSocket, msg: TwilioMediaMessage, queryCallId?: string): void {
    const callId =
      this.opts.resolveCallId?.(msg, queryCallId) ??
      msg.start?.customParameters?.callId ??
      queryCallId ??
      msg.start?.callSid ??
      `call_${Date.now()}`;

    const callStartMs = Date.now();
    const sink = new TranscriptSink({ callId, runsDir: this.opts.runsDir });
    const recorder = new MulawRecorder(sink.getRunDir());
    const latency = new LatencyTracker(callId);
    const stt = this.opts.sttProvider.createStream({
      callId,
      callStartMs,
      sampleRate: msg.start?.mediaFormat?.sampleRate ?? 8000,
      encoding: 'mulaw',
      speaker: this.opts.speaker ?? 'bot',
    });

    let sessionRef: CallSession | undefined;
    stt.on('transcript', (ev: TranscriptEvent) => {
      sink.push(ev);
      if (sessionRef) this.opts.onTranscript?.(ev, sessionRef);
      if (ev.sttProcessingMs !== undefined) latency.noteSttProcessing(ev.sttProcessingMs);
      if (ev.speaker === 'bot' || ev.speaker === 'unknown') {
        const sample = latency.markBotTranscript(ev.t_ms);
        if (sample) {
          if (ev.sttProcessingMs !== undefined) sample.sttProcessingMs = ev.sttProcessingMs;
          console.log(
            `[latency] agent-ttfw=${sample.timeToFirstWordMs}ms stt=${sample.sttProcessingMs ?? 'n/a'}ms (callId=${callId})`,
          );
          writeFileSync(
            join(sink.getRunDir(), 'latency.json'),
            JSON.stringify(sample, null, 2),
          );
        }
      }
      if (ev.speaker === 'caller' && ev.isFinal) {
        latency.markCallerUtteranceEnd(ev.t_ms);
        const sample = latency.getSample();
        if (sample || ev.sttProcessingMs !== undefined) {
          writeFileSync(
            join(sink.getRunDir(), 'latency.json'),
            JSON.stringify(latency.getSample() ?? { callId, sttProcessingMs: ev.sttProcessingMs }, null, 2),
          );
        }
      }
    });

    stt.on('utterance_end', ({ t_ms }) => {
      // Treat STT utterance_end on bot channel as potential turn boundary marker
      void t_ms;
    });

    stt.on('error', (err) => console.error('[stt]', err));

    const session: CallSession = {
      callId,
      streamSid: msg.start?.streamSid ?? msg.streamSid,
      callSid: msg.start?.callSid,
      callStartMs,
      sink,
      recorder,
      latency,
      stt,
      outboundQueue: [],
      ws,
      dropDetector: new StreamDropDetector({
        silenceMs: this.opts.silenceMs,
        sampleRate: msg.start?.mediaFormat?.sampleRate ?? 8000,
      }),
    };
    session.dropDetector.start(0);
    session.privateDropTimer = setInterval(() => {
      const tMs = Date.now() - session.callStartMs;
      const hit = session.dropDetector.poll(tMs);
      if (hit) session.drop = hit;
    }, 50);
    sessionRef = session;
    this.sessions.set(ws, session);
    console.log(
      `[media-stream] start callId=${callId} streamSid=${session.streamSid} callSid=${session.callSid}`,
    );
    this.flushOutbound(session);
    this.opts.onSessionStart?.(session);

    // Seed a synthetic caller-utterance-end so latency scaffold can fire on first bot word in mock
    latency.markCallerUtteranceEnd(0);
  }

  private onMedia(ws: WebSocket, msg: TwilioMediaMessage): void {
    const session = this.sessions.get(ws);
    if (!session || !msg.media?.payload) return;
    // Bidirectional streams also echo the audio we send; only inbound is the other party.
    if (msg.media.track === 'outbound') return;
    session.recorder.appendMulaw(msg.media.payload);
    const bytes = Buffer.from(msg.media.payload, 'base64');
    session.stt.sendAudio(bytes);
    const tMs = Number(msg.media.timestamp);
    const at = Number.isFinite(tMs) ? tMs : Date.now() - session.callStartMs;
    const hit = session.dropDetector.pushMulaw(bytes, at);
    if (hit) session.drop = hit;
  }

  private async onStop(ws: WebSocket, _msg: TwilioMediaMessage): Promise<void> {
    const session = this.sessions.get(ws);
    if (!session) return;
    console.log(`[media-stream] stop callId=${session.callId}`);
    session.endedBy = 'stop';
    await this.finalize(session);
    this.sessions.delete(ws);
    this.opts.onSessionEnd?.(session);
  }

  private async onClose(ws: WebSocket): Promise<void> {
    const session = this.sessions.get(ws);
    if (!session) return;
    // If stop already started finalize, just join it — don't reclassify as a hang-up.
    if (session.endedBy === 'stop' || session.finalizing) {
      await this.finalize(session);
      this.sessions.delete(ws);
      return;
    }
    session.endedBy = 'close';
    if (!session.drop) {
      session.drop = {
        reason: 'hangup',
        dropAtMs: Date.now() - session.callStartMs,
      };
    }
    await this.finalize(session);
    this.sessions.delete(ws);
    this.opts.onSessionEnd?.(session);
  }

  private async finalize(session: CallSession): Promise<void> {
    if (session.finalizing) return session.finalizing;
    session.finalizing = this.finalizeOnce(session);
    return session.finalizing;
  }

  private async finalizeOnce(session: CallSession): Promise<void> {
    if (session.privateDropTimer) {
      clearInterval(session.privateDropTimer);
      session.privateDropTimer = undefined;
    }
    try {
      await session.stt.close();
    } catch (err) {
      console.error('[stt] close error', err);
    }
    try {
      const wavPath = session.recorder.flushWav(8000);
      console.log(`[media-stream] wrote ${wavPath} (${session.recorder.getTotalBytes()} mulaw bytes)`);
    } catch (err) {
      console.error('[recorder] flush error', err);
    }
    try {
      await session.sink.close();
    } catch (err) {
      console.error('[sink] close error', err);
    }
    const meta = {
      callId: session.callId,
      streamSid: session.streamSid,
      callSid: session.callSid,
      callStartMs: session.callStartMs,
      endedAt: new Date().toISOString(),
      transcriptEvents: session.sink.events.length,
      latency: session.latency.getSample(),
    };
    writeFileSync(join(session.sink.getRunDir(), 'meta.json'), JSON.stringify(meta, null, 2));
  }

  /** Parse a raw Twilio Media Streams JSON string (for unit tests). */
  static parseMessage(raw: string): TwilioMediaMessage {
    return JSON.parse(raw) as TwilioMediaMessage;
  }
}
