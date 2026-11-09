import { createMockAgentTarget, createPhoneAgentTarget } from '../agent/index.js';
import { createSttProvider } from '../stt/index.js';
import { MockTelephonyProvider } from '../telephony/mock.js';
import { TwilioTelephonyProvider } from '../telephony/twilio-provider.js';
import { MockTtsProvider } from '../tts/index.js';
import type { VoiceGuardProviders } from './types.js';

export type {
  TelephonyProvider,
  SttProvider,
  TtsProvider,
  AgentTarget,
  VoiceGuardProviders,
} from './types.js';

export function createMockProviders(opts?: {
  agentAddress?: string;
}): VoiceGuardProviders {
  return {
    telephony: new MockTelephonyProvider(),
    stt: createSttProvider({ mock: true }),
    tts: new MockTtsProvider(),
    agent: createMockAgentTarget(opts?.agentAddress),
  };
}

/**
 * Build providers from env.
 * Defaults to full mock when Twilio creds are absent or VOICEGUARD_MOCK=1.
 * Deepgram remains a stub that throws if selected without --mock.
 */
export function createProvidersFromEnv(env: NodeJS.ProcessEnv = process.env): VoiceGuardProviders {
  const mock =
    env.VOICEGUARD_MOCK === '1' ||
    env.VOICEGUARD_MOCK === 'true' ||
    !env.TWILIO_ACCOUNT_SID;

  if (mock) return createMockProviders();

  const to = env.VOICEGUARD_DEFAULT_TO ?? '+10000000000';
  return {
    telephony: new TwilioTelephonyProvider(),
    stt: createSttProvider({ mock: false, deepgramApiKey: env.DEEPGRAM_API_KEY }),
    tts: new MockTtsProvider(),
    agent: createPhoneAgentTarget(to),
  };
}
