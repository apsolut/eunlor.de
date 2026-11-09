import { describe, expect, it } from 'vitest';
import { MediaStreamHandler } from '../src/telephony/media-stream.js';
import { buildStreamTwiml, publicUrlToWs } from '../src/telephony/twilio.js';

describe('Media Streams message parsing', () => {
  it('parses start/media/stop JSON', () => {
    const start = MediaStreamHandler.parseMessage(
      JSON.stringify({
        event: 'start',
        start: {
          streamSid: 'MZx',
          accountSid: 'ACx',
          callSid: 'CAx',
          tracks: ['inbound'],
          customParameters: { callId: 'abc' },
          mediaFormat: { encoding: 'audio/x-mulaw', sampleRate: 8000, channels: 1 },
        },
      }),
    );
    expect(start.event).toBe('start');
    expect(start.start?.customParameters?.callId).toBe('abc');

    const media = MediaStreamHandler.parseMessage(
      JSON.stringify({
        event: 'media',
        media: { track: 'inbound', chunk: '1', timestamp: '0', payload: 'AA==' },
      }),
    );
    expect(media.event).toBe('media');
    expect(media.media?.payload).toBe('AA==');

    const stop = MediaStreamHandler.parseMessage(
      JSON.stringify({ event: 'stop', stop: { accountSid: 'ACx', callSid: 'CAx' } }),
    );
    expect(stop.event).toBe('stop');
  });
});

describe('TwiML helpers', () => {
  it('builds Connect/Stream TwiML with callId param', () => {
    const xml = buildStreamTwiml('wss://example.com/media-stream', 'cid-1');
    expect(xml).toContain('<Connect>');
    expect(xml).toContain('<Stream url="wss://example.com/media-stream"');
    expect(xml).toContain('name="callId"');
    expect(xml).toContain('value="cid-1"');
  });

  it('converts https public URL to wss', () => {
    expect(publicUrlToWs('https://abc.ngrok-free.app', '/media-stream?callId=x')).toBe(
      'wss://abc.ngrok-free.app/media-stream?callId=x',
    );
  });
});
