import { DeepgramSttProvider } from './deepgram.js';
import { MockSttProvider, type MockScriptLine } from './mock.js';
import type { SttProvider } from './types.js';

export type { SttProvider, SttStream, SttStreamOptions, TranscriptEvent, Speaker } from './types.js';
export { MockSttProvider, MockSttStream } from './mock.js';
export type { MockScriptLine } from './mock.js';
export { DeepgramSttProvider, DeepgramSttStream } from './deepgram.js';
export { WhisperCppSttProvider, whisperCppAvailable, parseWhisperOutput } from './whisper-cpp.js';
export { MoonshineSttProvider, moonshineAvailable } from './moonshine.js';

/** Prefer mock unless explicitly requesting a real provider (stubs still throw). */
export function createSttProvider(opts: {
  mock?: boolean;
  deepgramApiKey?: string;
  script?: MockScriptLine[];
}): SttProvider {
  if (opts.mock !== false && (opts.mock || !opts.deepgramApiKey)) {
    return new MockSttProvider(opts.script);
  }
  return new DeepgramSttProvider(opts.deepgramApiKey);
}
