import { describe, expect, it } from 'vitest';
import { encodeMulaw } from '../src/audio/mulaw.js';
import {
  findSilenceDrop,
  pcmHasSpeech,
  StreamDropDetector,
} from '../src/run/drop-detector.js';

function tonePcm(ms: number, sampleRate = 8000, amplitude = 8000): Int16Array {
  const n = Math.round((ms / 1000) * sampleRate);
  const pcm = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    pcm[i] = Math.round(amplitude * Math.sin((2 * Math.PI * 440 * i) / sampleRate));
  }
  return pcm;
}

function silencePcm(ms: number, sampleRate = 8000): Int16Array {
  return new Int16Array(Math.round((ms / 1000) * sampleRate));
}

function concatPcm(...parts: Int16Array[]): Int16Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Int16Array(total);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe('StreamDropDetector', () => {
  it('ignores leading silence and flags mid-call silence', () => {
    const det = new StreamDropDetector({ silenceMs: 200, sampleRate: 8000 });
    det.start(0);
    expect(det.pushPcm16(silencePcm(300), 0)).toBeUndefined();
    expect(det.pushPcm16(tonePcm(100), 300)).toBeUndefined();
    expect(det.pushPcm16(silencePcm(20), 400)).toBeUndefined();
    const hit = det.pushPcm16(silencePcm(20), 600);
    expect(hit).toEqual({ reason: 'silence', dropAtMs: 400 });
  });

  it('flags a dead stream when no frames arrive', () => {
    const det = new StreamDropDetector({ silenceMs: 250 });
    det.start(0);
    det.pushPcm16(tonePcm(50), 0);
    expect(det.poll(200)).toBeUndefined();
    expect(det.poll(250)).toEqual({ reason: 'dead_stream', dropAtMs: 0 });
  });

  it('findSilenceDrop scans a finished µ-law recording', () => {
    const pcm = concatPcm(tonePcm(200), silencePcm(300), tonePcm(100));
    const mulaw = encodeMulaw(pcm);
    const hit = findSilenceDrop(mulaw, { silenceMs: 200, sampleRate: 8000 });
    expect(hit?.reason).toBe('silence');
    expect(hit?.dropAtMs).toBeGreaterThanOrEqual(180);
    expect(hit?.dropAtMs).toBeLessThan(280);
  });

  it('pcmHasSpeech distinguishes tone from near-zero', () => {
    expect(pcmHasSpeech(tonePcm(40))).toBe(true);
    expect(pcmHasSpeech(silencePcm(40))).toBe(false);
  });
});
