import { DeepgramSttProvider } from './deepgram.js';
import { MockSttProvider, type MockScriptLine } from './mock.js';
import { MoonshineSttProvider, moonshineAvailable } from './moonshine.js';
import { WhisperCppSttProvider, whisperCppAvailable } from './whisper-cpp.js';
import type { SttProvider } from './types.js';

export type { SttProvider, SttStream, SttStreamOptions, TranscriptEvent, Speaker } from './types.js';
export { MockSttProvider, MockSttStream } from './mock.js';
export type { MockScriptLine } from './mock.js';
export { DeepgramSttProvider, DeepgramSttStream } from './deepgram.js';
export { WhisperCppSttProvider, whisperCppAvailable, parseWhisperOutput, resolveWhisperLanguage, selectWhisperModel, whisperCppTranscribeArgs } from './whisper-cpp.js';
export { MoonshineSttProvider, moonshineAvailable } from './moonshine.js';

/**
 * Prefer mock unless explicitly requesting a real provider.
 * `mock: false` uses whisper.cpp, then Moonshine, then the Deepgram stub
 * (which still throws on createStream if no local STT is installed).
 */
export function createSttProvider(opts: {
  mock?: boolean;
  deepgramApiKey?: string;
  script?: MockScriptLine[];
  /** Silence (ms) that ends a whisper.cpp utterance mid-call. Only used when whisper is selected. */
  endpointMs?: number;
}): SttProvider {
  if (opts.mock === true) return new MockSttProvider(opts.script);
  if (opts.deepgramApiKey) return new DeepgramSttProvider(opts.deepgramApiKey);
  if (opts.mock === false) {
    if (whisperCppAvailable()) {
      return new WhisperCppSttProvider({ endpointMs: opts.endpointMs });
    }
    if (moonshineAvailable()) return new MoonshineSttProvider();
    return new DeepgramSttProvider(opts.deepgramApiKey);
  }
  return new MockSttProvider(opts.script);
}
