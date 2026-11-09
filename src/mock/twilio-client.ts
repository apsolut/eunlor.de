import WebSocket from 'ws';
import { readFileSync, existsSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  encodeMulaw,
  generateSpeechLikeTone,
  pcm16ToWav,
  wavToPcm16,
  decodeMulaw,
} from '../audio/mulaw.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface MockTwilioClientOptions {
  /** e.g. ws://127.0.0.1:8080/media-stream?callId=... */
  mediaWsUrl: string;
  callId: string;
  /** Optional path to 8 kHz mono PCM WAV; otherwise generate a tone */
  wavPath?: string;
  /** Frame size in mulaw bytes (Twilio typically ~20ms = 160 bytes @ 8kHz) */
  frameBytes?: number;
  /** Delay between frames in ms */
  frameIntervalMs?: number;
  /** How long to stream before sending stop (ms); 0 = entire file */
  maxDurationMs?: number;
  /**
   * After this many ms of audio, send µ-law silence instead of the fixture
   * (for mid-call silence / drop tests).
   */
  silenceAfterMs?: number;
  /**
   * Close the socket after this many ms without a `stop` event
   * (early hang-up / dropped call).
   */
  hangUpAfterMs?: number;
  /**
   * Stop sending frames after this many ms and leave the socket open
   * (dead stream). The caller should use a short drop timeout.
   */
  deadAfterMs?: number;
  /** Optional hook invoked on each tick, for tests that poll a drop detector. */
  onTick?: (tMs: number) => void;
}

/**
 * Fake Twilio Media Streams client:
 * connects to our WS, sends connected/start/media/stop like Twilio would.
 */
export async function runMockTwilioClient(opts: MockTwilioClientOptions): Promise<{
  framesSent: number;
  bytesSent: number;
}> {
  const frameBytes = opts.frameBytes ?? 160;
  const frameIntervalMs = opts.frameIntervalMs ?? 20;

  const mulaw = loadOrGenerateMulaw(opts.wavPath);
  const streamSid = `MZ_mock_${opts.callId}`;
  const callSid = `CA_mock_${opts.callId}`;

  const ws = new WebSocket(opts.mediaWsUrl);

  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });

  ws.send(JSON.stringify({ event: 'connected', protocol: 'Call', version: '1.0.0' }));
  ws.send(
    JSON.stringify({
      event: 'start',
      sequenceNumber: '1',
      streamSid,
      start: {
        streamSid,
        accountSid: 'ACmock',
        callSid,
        tracks: ['inbound'],
        customParameters: { callId: opts.callId },
        mediaFormat: { encoding: 'audio/x-mulaw', sampleRate: 8000, channels: 1 },
      },
    }),
  );

  let framesSent = 0;
  let bytesSent = 0;
  let seq = 2;
  let offset = 0;
  const started = Date.now();
  const maxDuration = opts.maxDurationMs ?? 0;
  let endReason: 'complete' | 'hangup' | 'dead' = 'complete';

  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      if (maxDuration > 0 && Date.now() - started >= maxDuration) {
        clearInterval(timer);
        resolve();
        return;
      }
      if (opts.silenceAfterMs === undefined && offset >= mulaw.length) {
        clearInterval(timer);
        resolve();
        return;
      }
      const elapsed = Date.now() - started;
      if (opts.onTick) opts.onTick(elapsed);
      if (opts.hangUpAfterMs !== undefined && elapsed >= opts.hangUpAfterMs) {
        endReason = 'hangup';
        clearInterval(timer);
        ws.close();
        resolve();
        return;
      }
      if (opts.deadAfterMs !== undefined && elapsed >= opts.deadAfterMs) {
        endReason = 'dead';
        // Leave the socket open but stop sending.
        clearInterval(timer);
        resolve();
        return;
      }
      let slice: Buffer;
      if (opts.silenceAfterMs !== undefined && elapsed >= opts.silenceAfterMs) {
        slice = Buffer.alloc(frameBytes, 0xff);
      } else {
        if (offset >= mulaw.length) {
          clearInterval(timer);
          resolve();
          return;
        }
        slice = Buffer.from(mulaw.subarray(offset, offset + frameBytes));
        offset += slice.length;
      }
      const payload = slice.toString('base64');
      ws.send(
        JSON.stringify({
          event: 'media',
          sequenceNumber: String(seq++),
          streamSid,
          media: {
            track: 'inbound',
            chunk: String(framesSent + 1),
            timestamp: String(framesSent * frameIntervalMs),
            payload,
          },
        }),
      );
      framesSent++;
      bytesSent += slice.length;
    }, frameIntervalMs);
  });

  if (endReason === 'complete') {
    ws.send(
      JSON.stringify({
        event: 'stop',
        sequenceNumber: String(seq++),
        streamSid,
        stop: { accountSid: 'ACmock', callSid },
      }),
    );
    await sleep(100);
    ws.close();
    await sleep(50);
  } else if (endReason === 'hangup') {
    await sleep(100);
  }
  // dead: leave the socket open for the drop detector to poll

  return { framesSent, bytesSent };
}

function loadOrGenerateMulaw(wavPath?: string): Buffer {
  if (wavPath && existsSync(wavPath)) {
    const wav = readFileSync(wavPath);
    const { pcm, sampleRate } = wavToPcm16(wav);
    if (sampleRate !== 8000) {
      throw new Error(`Mock client expects 8 kHz WAV, got ${sampleRate}`);
    }
    return encodeMulaw(pcm);
  }
  // Ensure fixture exists for reproducibility
  const fixtureDir = join(__dirname, '../../fixtures');
  mkdirSync(fixtureDir, { recursive: true });
  const fixtureWav = join(fixtureDir, 'speech-like-8k.wav');
  const pcm = generateSpeechLikeTone(2500, 8000);
  if (!existsSync(fixtureWav)) {
    writeFileSync(fixtureWav, pcm16ToWav(pcm, 8000));
  }
  return encodeMulaw(pcm);
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Round-trip helper used by tests: mulaw → pcm → mulaw sanity */
export function roundTripMulaw(mulaw: Buffer): Buffer {
  return encodeMulaw(decodeMulaw(mulaw));
}
