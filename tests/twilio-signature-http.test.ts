import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.js';
import { createMockProviders } from '../src/providers/index.js';
import { signTwilioRequest } from '../src/auth/twilio-signature.js';
import { buildStreamTwiml } from '../src/telephony/twilio.js';

const PREV: Record<string, string | undefined> = {};
function setEnv(key: string, value: string | undefined) {
  if (!(key in PREV)) PREV[key] = process.env[key];
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

afterEach(() => {
  for (const [k, v] of Object.entries(PREV)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
    delete PREV[k];
  }
});

describe('Twilio signed webhooks without dashboard auth', () => {
  it('accepts a signed POST /twiml and inbound TwiML and rejects an unsigned one', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-twilio-http-'));
    setEnv('EUNLOR_AUTH', 'off');
    setEnv('AUTH_SECRET', undefined);
    setEnv('TWILIO_AUTH_TOKEN', 'twilio-test-token');
    const providers = createMockProviders();
    const publicBaseUrl = 'http://127.0.0.1';
    const server = await startServer({
      host: '127.0.0.1',
      port: 0,
      runsDir: join(dir, 'runs'),
      scenariosDir: join(dir, 'scenarios'),
      sttProvider: providers.stt,
      publicBaseUrl,
    });
    try {
      const unsigned = await fetch(`${server.url}/twiml?callId=c1`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: 'CallSid=CA1',
      });
      expect(unsigned.status).toBe(401);

      const url = `${publicBaseUrl}/twiml?callId=c1`;
      const params = { CallSid: 'CA1' };
      const sig = signTwilioRequest('twilio-test-token', url, params);
      const signed = await fetch(`${server.url}/twiml?callId=c1`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'X-Twilio-Signature': sig,
        },
        body: 'CallSid=CA1',
      });
      expect(signed.status, await signed.clone().text()).toBe(200);
      const xml = await signed.text();
      expect(xml).toContain('<Stream');
      expect(xml).toContain('callId');
      expect(xml).toContain('ws://127.0.0.1/media-stream');
      expect(xml).not.toContain('/media-stream?');

      const inboundUrl = `${publicBaseUrl}/inbound/twiml`;
      const inboundParams = { CallSid: 'CA2' };
      const inboundSig = signTwilioRequest('twilio-test-token', inboundUrl, inboundParams);
      const inbound = await fetch(`${server.url}/inbound/twiml`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          'X-Twilio-Signature': inboundSig,
        },
        body: 'CallSid=CA2',
      });
      // inbound bot is not attached in this test, so the route should 404
      // unless we only register the TwiML path with the bot. The TwiML route
      // is registered only when inboundBot is enabled.
      expect(inbound.status, await inbound.clone().text()).toBe(200);
      expect(await inbound.text()).toContain('/inbound/media-stream');
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 20_000);

  it('buildStreamTwiml points at the given websocket and still carries callId as a Parameter', () => {
    const xml = buildStreamTwiml('wss://example.test/inbound/media-stream', 'ab');
    expect(xml).toContain('wss://example.test/inbound/media-stream"');
    expect(xml).not.toContain('media-stream?');
    expect(xml).toContain('<Parameter name="callId" value="ab"');
    expect(xml).toContain('<Connect>');
  });
});
