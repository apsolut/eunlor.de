/**
 * Provider-agnostic interfaces for VoiceGuard.
 * Week 1: mocks work end-to-end. Real Twilio/Deepgram/TTS/Agent adapters come after provider research.
 */

import type { TranscriptEvent, SttStream, SttStreamOptions, SttProvider } from '../stt/types.js';

export type { TranscriptEvent, SttStream, SttStreamOptions, SttProvider };

/** Place / manage outbound (or inbound) voice calls. */
export interface TelephonyProvider {
  readonly name: string;
  /** Start a call that eventually connects audio to our Media Streams WS. */
  startCall(params: {
    to: string;
    callId: string;
    /** Public WS URL Twilio (or mock) should connect to */
    mediaWsUrl: string;
  }): Promise<{ callId: string; externalId?: string; status: string }>;
  /** Optional hangup */
  hangup?(externalId: string): Promise<void>;
}

/** Text-to-speech for caller-persona audio injection (Week 2+). */
export interface TtsProvider {
  readonly name: string;
  /** Synthesize text → µ-law 8 kHz mono buffer (Twilio-friendly). */
  synthesize(text: string, opts?: { voice?: string }): Promise<Buffer>;
}

/**
 * Target under test: the voice/chat agent we call.
 * Week 1 only needs a phone number (or mock). Later: SIP, WebSocket agent APIs, etc.
 */
export interface AgentTarget {
  readonly name: string;
  readonly kind: 'phone' | 'sip' | 'websocket' | 'mock';
  /** E.164 or mock address used by TelephonyProvider.startCall({ to }) */
  address: string;
  metadata?: Record<string, string>;
}

export interface VoiceGuardProviders {
  telephony: TelephonyProvider;
  stt: SttProvider;
  tts: TtsProvider;
  agent: AgentTarget;
}
