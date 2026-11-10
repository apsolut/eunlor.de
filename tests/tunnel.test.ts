import { describe, expect, it } from 'vitest';
import { httpsPublicUrlFromNgrokTunnels } from '../src/cli/tunnel.ts';

describe('httpsPublicUrlFromNgrokTunnels', () => {
  it('prefers the https public URL and strips a trailing slash', () => {
    expect(
      httpsPublicUrlFromNgrokTunnels({
        tunnels: [
          { public_url: 'http://example.ngrok-free.dev' },
          { public_url: 'https://example.ngrok-free.dev/' },
        ],
      }),
    ).toBe('https://example.ngrok-free.dev');
  });

  it('returns undefined when no https tunnel is present', () => {
    expect(httpsPublicUrlFromNgrokTunnels({ tunnels: [{ public_url: 'http://example.ngrok-free.dev' }] })).toBeUndefined();
    expect(httpsPublicUrlFromNgrokTunnels({ tunnels: [] })).toBeUndefined();
    expect(httpsPublicUrlFromNgrokTunnels({})).toBeUndefined();
  });
});
