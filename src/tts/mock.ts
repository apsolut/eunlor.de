import { encodeMulaw, generateSpeechLikeTone } from '../audio/mulaw.js';
import type { TtsProvider } from '../providers/types.js';

/** Mock TTS: ignores text, returns a short speech-like µ-law burst. */
export class MockTtsProvider implements TtsProvider {
  readonly name = 'mock-tts';

  async synthesize(text: string, _opts?: { voice?: string }): Promise<Buffer> {
    const durationMs = Math.min(3000, Math.max(400, text.length * 40));
    const pcm = generateSpeechLikeTone(durationMs, 8000);
    return encodeMulaw(pcm);
  }
}
