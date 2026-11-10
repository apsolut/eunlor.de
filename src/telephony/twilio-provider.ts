import type { TelephonyProvider } from '../providers/types.js';
import {
  loadTwilioConfig,
  startOutboundCall,
  publicUrlToWs,
  hangupCall,
  type TwilioConfig,
} from './twilio.js';

/**
 * Real Twilio telephony adapter (REST outbound + Media Streams TwiML elsewhere).
 * Not exercised in Week-1 mock e2e; requires credentials + public tunnel.
 */
export class TwilioTelephonyProvider implements TelephonyProvider {
  readonly name = 'twilio';

  constructor(private readonly config: TwilioConfig = loadTwilioConfig()) {}

  async startCall(params: {
    to: string;
    callId: string;
    mediaWsUrl: string;
  }): Promise<{ callId: string; externalId?: string; status: string }> {
    void params.mediaWsUrl; // TwiML endpoint embeds WS URL from PUBLIC_BASE_URL
    const result = await startOutboundCall(this.config, {
      to: params.to,
      callId: params.callId,
    });
    return {
      callId: params.callId,
      externalId: result.sid,
      status: result.status,
    };
  }

  async hangup(externalId: string): Promise<void> {
    await hangupCall(this.config, externalId);
  }
}

export { loadTwilioConfig, publicUrlToWs };
