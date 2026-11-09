/**
 * G.711 µ-law (mu-law) encode/decode for Twilio Media Streams (8 kHz mono).
 * Spec: ITU-T G.711
 */

const BIAS = 0x84;
const CLIP = 32635;

const MULAW_DECODE_TABLE = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  MULAW_DECODE_TABLE[i] = mulawByteToPcm16(i);
}

function mulawByteToPcm16(mulaw: number): number {
  const mu = ~mulaw & 0xff;
  const sign = mu & 0x80;
  const exponent = (mu >> 4) & 0x07;
  const mantissa = mu & 0x0f;
  let sample = ((mantissa << 3) + BIAS) << exponent;
  sample -= BIAS;
  return sign !== 0 ? -sample : sample;
}

/** Decode a single µ-law byte to signed 16-bit PCM. */
export function decodeMulawSample(mulaw: number): number {
  return MULAW_DECODE_TABLE[mulaw & 0xff]!;
}

/** Decode a µ-law buffer to Int16Array PCM. */
export function decodeMulaw(mulaw: Buffer | Uint8Array): Int16Array {
  const out = new Int16Array(mulaw.length);
  for (let i = 0; i < mulaw.length; i++) {
    out[i] = MULAW_DECODE_TABLE[mulaw[i]!]!;
  }
  return out;
}

/** Encode a single signed 16-bit PCM sample to µ-law. */
export function encodeMulawSample(sample: number): number {
  let sign = 0;
  if (sample < 0) {
    sign = 0x80;
    sample = -sample;
  }
  if (sample > CLIP) sample = CLIP;
  sample += BIAS;

  let exponent = 7;
  for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; expMask >>= 1) {
    exponent--;
  }
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  const mulaw = ~(sign | (exponent << 4) | mantissa) & 0xff;
  return mulaw;
}

/** Encode Int16Array PCM to µ-law Buffer. */
export function encodeMulaw(pcm: Int16Array): Buffer {
  const out = Buffer.alloc(pcm.length);
  for (let i = 0; i < pcm.length; i++) {
    out[i] = encodeMulawSample(pcm[i]!);
  }
  return out;
}

/** Build a mono 8 kHz 16-bit PCM WAV buffer from Int16 samples. */
export function pcm16ToWav(pcm: Int16Array, sampleRate = 8000): Buffer {
  const dataSize = pcm.length * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // audio format = PCM
  buffer.writeUInt16LE(1, 22); // channels
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buffer.writeUInt16LE(2, 32); // block align
  buffer.writeUInt16LE(16, 34); // bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < pcm.length; i++) {
    buffer.writeInt16LE(pcm[i]!, 44 + i * 2);
  }
  return buffer;
}

/** Parse a mono PCM WAV; returns sample rate + Int16 samples. */
export function wavToPcm16(wav: Buffer): { sampleRate: number; pcm: Int16Array } {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error('Not a RIFF/WAVE file');
  }
  let offset = 12;
  let sampleRate = 8000;
  let bitsPerSample = 16;
  let channels = 1;
  let dataOffset = -1;
  let dataSize = 0;

  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    const chunkStart = offset + 8;
    if (id === 'fmt ') {
      channels = wav.readUInt16LE(chunkStart + 2);
      sampleRate = wav.readUInt32LE(chunkStart + 4);
      bitsPerSample = wav.readUInt16LE(chunkStart + 14);
    } else if (id === 'data') {
      dataOffset = chunkStart;
      dataSize = size;
      break;
    }
    offset = chunkStart + size + (size % 2);
  }

  if (dataOffset < 0) throw new Error('WAV missing data chunk');
  if (bitsPerSample !== 16) throw new Error(`Unsupported bitsPerSample=${bitsPerSample}`);
  if (channels !== 1) throw new Error(`Only mono WAV supported, got channels=${channels}`);

  const sampleCount = Math.floor(dataSize / 2);
  const pcm = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    pcm[i] = wav.readInt16LE(dataOffset + i * 2);
  }
  return { sampleRate, pcm };
}

/** Generate a short speech-like tone burst sequence (8 kHz PCM). */
export function generateSpeechLikeTone(durationMs = 2000, sampleRate = 8000): Int16Array {
  const n = Math.floor((durationMs / 1000) * sampleRate);
  const pcm = new Int16Array(n);
  // Alternate voiced formant-ish bursts with silence to mimic speech cadence
  const burstMs = 180;
  const gapMs = 120;
  const burstSamples = Math.floor((burstMs / 1000) * sampleRate);
  const gapSamples = Math.floor((gapMs / 1000) * sampleRate);
  let i = 0;
  let burst = 0;
  while (i < n) {
    const f0 = 140 + (burst % 3) * 40;
    const f1 = 500 + (burst % 4) * 200;
    for (let j = 0; j < burstSamples && i < n; j++, i++) {
      const t = j / sampleRate;
      const env = Math.sin(Math.PI * (j / burstSamples));
      const s =
        0.45 * Math.sin(2 * Math.PI * f0 * t) +
        0.3 * Math.sin(2 * Math.PI * f1 * t) +
        0.1 * Math.sin(2 * Math.PI * (f1 * 2) * t);
      pcm[i] = Math.max(-32767, Math.min(32767, Math.floor(s * env * 16000)));
    }
    i += gapSamples;
    burst++;
  }
  return pcm;
}
