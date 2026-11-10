import { describe, expect, it } from 'vitest';
import { createSttProvider } from '../src/stt/index.js';
import { whisperCppAvailable } from '../src/stt/whisper-cpp.js';
import { shouldCloseUtterance, sliceConcat } from '../src/stt/whisper-cpp.js';
import { chunkMulawFrames, startOutboundCall } from '../src/telephony/twilio.js';
import { isSelfCallRefusal, isPlusOneBlocked } from '../src/run/twilio-live.js';
import { twilioPath, isTwilioMediaPath } from '../src/auth/routes.js';

describe('createSttProvider', () => {
  it('returns mock by default and when mock is true', () => {
    expect(createSttProvider({}).name).toBe('mock');
    expect(createSttProvider({ mock: true }).name).toBe('mock');
  });

  it('prefers whisper.cpp when mock is false and the local stack is present', () => {
    if (!whisperCppAvailable()) return;
    expect(createSttProvider({ mock: false }).name).toBe('whisper.cpp');
  });

  it('still selects the Deepgram stub when an API key is provided', () => {
    expect(createSttProvider({ mock: false, deepgramApiKey: 'dg-test' }).name).toBe('deepgram-stub');
  });
});

describe('whisper utterance endpointing', () => {
  it('closes only after enough speech and silence', () => {
    expect(shouldCloseUtterance({ endpointMs: 0, minUtteranceMs: 400, speechMs: 800, silenceMs: 900 })).toBe(false);
    expect(shouldCloseUtterance({ endpointMs: 900, minUtteranceMs: 400, speechMs: 200, silenceMs: 900 })).toBe(false);
    expect(shouldCloseUtterance({ endpointMs: 900, minUtteranceMs: 400, speechMs: 500, silenceMs: 400 })).toBe(false);
    expect(shouldCloseUtterance({ endpointMs: 900, minUtteranceMs: 400, speechMs: 500, silenceMs: 900 })).toBe(true);
  });

  it('slices concatenated chunk ranges', () => {
    const chunks = [Buffer.from('aaaa'), Buffer.from('bbbb'), Buffer.from('cccc')];
    expect(sliceConcat(chunks, 2, 9).toString()).toBe('aabbbbc');
    expect(sliceConcat(chunks, 0, 0).length).toBe(0);
  });
});

describe('Twilio helpers', () => {
  it('pads µ-law into 20 ms frames', () => {
    const frames = chunkMulawFrames(Buffer.alloc(200, 0x11), 160);
    expect(frames).toHaveLength(2);
    expect(frames[0]!.length).toBe(160);
    expect(frames[1]![159]).toBe(0xff);
    expect(frames[1]![0]).toBe(0x11);
  });

  it('detects a self-call API refusal only for the same From/To', () => {
    expect(isSelfCallRefusal('The From and To numbers cannot be the same', '+15551234567', '+15551234567')).toBe(true);
    expect(isSelfCallRefusal('some other error', '+15551234567', '+15551234567')).toBe(false);
    expect(isSelfCallRefusal('The From and To numbers cannot be the same', '+15551234567', '+15551212')).toBe(false);
  });

  it('detects Twilio 21216 +1 blocks', () => {
    expect(isPlusOneBlocked('Twilio Calls API 400 (21216): Account not allowed to call +15551234567')).toBe(true);
    expect(isPlusOneBlocked('some other error')).toBe(false);
  });

  it('sends TimeLimit on outbound calls when requested', async () => {
    const seen: { url?: string; body?: string } = {};
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.url = String(url);
      seen.body = String(init?.body ?? '');
      return new Response(JSON.stringify({ sid: 'CA' + 'a'.repeat(32), status: 'queued', to: '+15551234567', from: '+15550001111' }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      });
    }) as typeof fetch;
    const result = await startOutboundCall(
      { accountSid: 'AC' + 'b'.repeat(32), authToken: 'token', fromNumber: '+15550001111', publicBaseUrl: 'https://example.test' },
      { to: '+15551234567', callId: 'cid-1', timeLimitSec: 60 },
      fetchImpl,
    );
    expect(result.status).toBe('queued');
    expect(seen.body).toContain('TimeLimit=60');
    expect(seen.body).toContain('To=%2B15551234567');
    expect(seen.body).toContain('StatusCallbackEvent=initiated');
    expect(seen.body).toContain('StatusCallbackEvent=completed');
    expect(seen.body).not.toContain('initiated+ringing');
    expect(seen.url).toContain('/Calls.json');
    expect(seen.url).not.toContain('token');
  });

  it('recognises inbound Twilio paths', () => {
    expect(twilioPath('/inbound/twiml?x=1')).toBe(true);
    expect(twilioPath('/inbound/media-stream')).toBe(true);
    expect(isTwilioMediaPath('/inbound/media-stream?callId=1')).toBe(true);
    expect(isTwilioMediaPath('/twiml')).toBe(false);
  });
});
