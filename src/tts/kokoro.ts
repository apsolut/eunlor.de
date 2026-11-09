import { encodeMulaw, wavToPcm16 } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { httpOk } from '../local/detect.js';

export interface KokoroOptions {
  /** OpenAI-compatible Kokoro HTTP root, e.g. http://127.0.0.1:8880 */
  baseUrl?: string;
  voice?: string;
}

export function kokoroBaseUrl(opts: KokoroOptions = {}): string {
  return (opts.baseUrl ?? process.env.EUNLOR_KOKORO_URL ?? 'http://127.0.0.1:8880').replace(/\/$/, '');
}

export async function kokoroAvailable(opts: KokoroOptions = {}): Promise<boolean> {
  const base = kokoroBaseUrl(opts);
  return (await httpOk(`${base}/health`)) || (await httpOk(`${base}/v1/models`));
}

/**
 * Kokoro TTS via a local OpenAI-compatible HTTP server.
 * Never starts the server or downloads a voice.
 */
export class KokoroTtsProvider {
  readonly name = 'kokoro';

  constructor(private readonly opts: KokoroOptions = {}) {}

  async synthesize(text: string, synthOpts?: { voice?: string }): Promise<Buffer> {
    const base = kokoroBaseUrl(this.opts);
    const voice = synthOpts?.voice ?? this.opts.voice ?? process.env.EUNLOR_KOKORO_VOICE ?? 'af_heart';
    const res = await fetch(`${base}/v1/audio/speech`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: 'kokoro',
        input: text,
        voice,
        response_format: 'wav',
      }),
    });
    if (!res.ok) {
      throw new Error(`Kokoro HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    }
    const wav = Buffer.from(await res.arrayBuffer());
    const { pcm, sampleRate } = wavToPcm16(wav);
    const pcm8k = resamplePcm16(pcm, sampleRate, 8000);
    return encodeMulaw(pcm8k);
  }
}

