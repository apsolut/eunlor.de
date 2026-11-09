import type { TelephonyProvider } from '../providers/types.js';

/**
 * Mock telephony: does not place a real call.
 * The mock Media Streams client connects separately (see src/mock/twilio-client.ts).
 */
export class MockTelephonyProvider implements TelephonyProvider {
  readonly name = 'mock-telephony';
  readonly calls: Array<{ to: string; callId: string; mediaWsUrl: string }> = [];

  async startCall(params: {
    to: string;
    callId: string;
    mediaWsUrl: string;
  }): Promise<{ callId: string; externalId?: string; status: string }> {
    this.calls.push(params);
    return {
      callId: params.callId,
      externalId: `CA_mock_${params.callId}`,
      status: 'mock-queued',
    };
  }

  async hangup(externalId: string): Promise<void> {
    void externalId;
  }
}
