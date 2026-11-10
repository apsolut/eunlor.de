/**
 * LiveKit target config, tokens, and audio timing helpers.
 * Token minting uses livekit-server-sdk; the RTC client is loaded separately.
 */
import { AccessToken } from 'livekit-server-sdk';

export const DEFAULT_LIVEKIT_URL = 'ws://127.0.0.1:7880';

/** Documented livekit-server --dev credentials. Used only for loopback URLs. */
const DEV_API_KEY = 'devkey';
const DEV_API_SECRET = 'secret';

export interface LiveKitTargetRef {
  url: string;
  room?: string;
}

export interface LiveKitConfig extends LiveKitTargetRef {
  apiKey: string;
  apiSecret: string;
}

export interface LiveKitTokenOptions {
  apiKey: string;
  apiSecret: string;
  identity: string;
  room: string;
  name?: string;
  ttl?: string | number;
}

export function isLoopbackLiveKitUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === '127.0.0.1' || host === 'localhost' || host === '::1';
  } catch {
    return false;
  }
}

/**
 * Parse the `--target livekit` / `livekit:ws://host:port[/room]` form.
 * A `#room` fragment also sets the room name.
 */
export function parseLiveKitTarget(target: string): LiveKitTargetRef | undefined {
  if (target !== 'livekit' && !target.startsWith('livekit:')) return undefined;
  if (target === 'livekit') return { url: DEFAULT_LIVEKIT_URL };
  const rest = target.slice('livekit:'.length).trim();
  if (!rest) return { url: DEFAULT_LIVEKIT_URL };

  let raw = rest;
  let fragmentRoom: string | undefined;
  const hash = raw.indexOf('#');
  if (hash >= 0) {
    fragmentRoom = raw.slice(hash + 1).trim() || undefined;
    raw = raw.slice(0, hash);
  }

  if (!/^(ws|wss|http|https):\/\//i.test(raw)) {
    throw new Error(
      `Unknown target ${target}. Use livekit, livekit:ws://host:port, or livekit:ws://host:port/room.`,
    );
  }
  const asWs = raw.replace(/^http:\/\//i, 'ws://').replace(/^https:\/\//i, 'wss://');
  const u = new URL(asWs);
  const pathRoom = u.pathname.replace(/^\/+/, '').replace(/\/+$/, '') || undefined;
  u.pathname = '/';
  u.hash = '';
  u.search = '';
  const url = u.toString().replace(/\/$/, '');
  return { url, room: fragmentRoom ?? pathRoom };
}

export function loadLiveKitConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: Partial<LiveKitConfig> = {},
): LiveKitConfig {
  const url = (overrides.url ?? env.LIVEKIT_URL ?? DEFAULT_LIVEKIT_URL).replace(/\/$/, '');
  const room = overrides.room ?? env.LIVEKIT_ROOM ?? undefined;
  const loopback = isLoopbackLiveKitUrl(url);
  const apiKey = overrides.apiKey ?? env.LIVEKIT_API_KEY ?? (loopback ? DEV_API_KEY : '');
  const apiSecret = overrides.apiSecret ?? env.LIVEKIT_API_SECRET ?? (loopback ? DEV_API_SECRET : '');
  if (!apiKey || !apiSecret) {
    throw new Error('LIVEKIT_API_KEY and LIVEKIT_API_SECRET are required for a non-loopback LiveKit URL.');
  }
  return { url, apiKey, apiSecret, room };
}

export async function mintLiveKitToken(opts: LiveKitTokenOptions): Promise<string> {
  const at = new AccessToken(opts.apiKey, opts.apiSecret, {
    identity: opts.identity,
    name: opts.name ?? opts.identity,
    ttl: opts.ttl ?? '15m',
  });
  at.addGrant({
    roomJoin: true,
    room: opts.room,
    roomCreate: true,
    canPublish: true,
    canSubscribe: true,
    canPublishData: true,
  });
  return at.toJwt();
}

/** Decode JWT claims without verifying. Do not log the token. */
export function peekJwtClaims(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length < 2 || !parts[1]) throw new Error('invalid jwt');
  const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (parts[1].length % 4)) % 4);
  return JSON.parse(Buffer.from(padded, 'base64').toString('utf8')) as Record<string, unknown>;
}

export function timeToFirstWordMs(utteranceEndedAtMs: number, firstAgentAtMs?: number): number | undefined {
  if (firstAgentAtMs === undefined) return undefined;
  return Math.max(0, Math.round(firstAgentAtMs - utteranceEndedAtMs));
}

export function bargeInYieldMs(interruptStartedAtMs: number, agentStoppedAtMs?: number): number | undefined {
  if (agentStoppedAtMs === undefined) return undefined;
  return Math.max(0, Math.round(agentStoppedAtMs - interruptStartedAtMs));
}

export function rmsInt16(samples: Int16Array): number {
  if (samples.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] ?? 0;
    sum += v * v;
  }
  return Math.sqrt(sum / samples.length);
}

/** First 20 ms window whose RMS is at or above the threshold, in ms from the start of `pcm`. */
export function speechOnsetMs(pcm: Int16Array, sampleRate: number, threshold = 600): number | undefined {
  const window = Math.max(1, Math.round(sampleRate * 0.02));
  for (let i = 0; i + window <= pcm.length; i += window) {
    if (rmsInt16(pcm.subarray(i, i + window)) >= threshold) {
      return Math.round((i / sampleRate) * 1000);
    }
  }
  return undefined;
}

/** End of the last voiced window, plus a short hang, in ms from the start of `pcm`. */
export function speechOffsetMs(
  pcm: Int16Array,
  sampleRate: number,
  threshold = 600,
  hangMs = 200,
): number | undefined {
  const onset = speechOnsetMs(pcm, sampleRate, threshold);
  if (onset === undefined) return undefined;
  const window = Math.max(1, Math.round(sampleRate * 0.02));
  let last = Math.round((onset / 1000) * sampleRate);
  for (let i = last; i + window <= pcm.length; i += window) {
    if (rmsInt16(pcm.subarray(i, i + window)) >= threshold) last = i + window;
  }
  const end = Math.min(pcm.length, last + Math.round((hangMs / 1000) * sampleRate));
  return Math.round((end / sampleRate) * 1000);
}

export function concatPcm16(chunks: Int16Array[]): Int16Array {
  const total = chunks.reduce((n, c) => n + c.length, 0);
  const out = new Int16Array(total);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.length;
  }
  return out;
}

export function chunkPcm16(pcm: Int16Array, sampleRate: number, frameMs = 20): Int16Array[] {
  const frame = Math.max(1, Math.round((sampleRate * frameMs) / 1000));
  const out: Int16Array[] = [];
  for (let i = 0; i < pcm.length; i += frame) {
    out.push(pcm.subarray(i, Math.min(pcm.length, i + frame)));
  }
  return out;
}

export function pcm16FromBuffer(buf: Buffer): Int16Array {
  return new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.byteLength / 2));
}

export function copyInt16(src: Int16Array): Int16Array {
  const out = new Int16Array(src.length);
  out.set(src);
  return out;
}
