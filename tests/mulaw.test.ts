import { describe, expect, it } from 'vitest';
import {
  decodeMulaw,
  encodeMulaw,
  encodeMulawSample,
  decodeMulawSample,
  pcm16ToWav,
  wavToPcm16,
  generateSpeechLikeTone,
} from '../src/audio/mulaw.js';

describe('mulaw', () => {
  it('round-trips silence near zero', () => {
    const pcm = new Int16Array([0, 0, 0, 0]);
    const mu = encodeMulaw(pcm);
    const back = decodeMulaw(mu);
    for (let i = 0; i < pcm.length; i++) {
      expect(Math.abs(back[i]!)).toBeLessThan(100);
    }
  });

  it('encode/decode sample is symmetric-ish for mid amplitudes', () => {
    for (const s of [-8000, -1000, 0, 1000, 8000, 16000]) {
      const mu = encodeMulawSample(s);
      const back = decodeMulawSample(mu);
      // µ-law is lossy; allow ~2% of full scale
      expect(Math.abs(back - s)).toBeLessThan(800);
    }
  });

  it('wav round-trip preserves PCM', () => {
    const pcm = generateSpeechLikeTone(200, 8000);
    const wav = pcm16ToWav(pcm, 8000);
    const parsed = wavToPcm16(wav);
    expect(parsed.sampleRate).toBe(8000);
    expect(parsed.pcm.length).toBe(pcm.length);
    expect(parsed.pcm[10]).toBe(pcm[10]);
  });
});
