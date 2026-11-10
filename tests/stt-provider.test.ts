import { describe, expect, it } from 'vitest';
import { createSttProvider } from '../src/stt/index.js';
import { whisperCppAvailable } from '../src/stt/whisper-cpp.js';
import { shouldCloseUtterance, sliceConcat } from '../src/stt/whisper-cpp.js';
import { chunkMulawFrames } from '../src/telephony/twilio.js';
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

  it('recognises inbound Twilio paths', () => {
    expect(twilioPath('/inbound/twiml?x=1')).toBe(true);
    expect(twilioPath('/inbound/media-stream')).toBe(true);
    expect(isTwilioMediaPath('/inbound/media-stream?callId=1')).toBe(true);
    expect(isTwilioMediaPath('/twiml')).toBe(false);
  });
});
