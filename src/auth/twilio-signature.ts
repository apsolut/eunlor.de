import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Verify an X-Twilio-Signature header (HMAC-SHA1 of the full URL plus
 * sorted POST params, base64). WebSocket Media Streams also send this
 * header on the HTTP upgrade request.
 */
export function twilioSignatureValid(opts: {
  authToken: string;
  url: string;
  params?: Record<string, string | string[] | undefined>;
  signature?: string | string[];
}): boolean {
  const header = Array.isArray(opts.signature) ? opts.signature[0] : opts.signature;
  if (!header) return false;
  let data = opts.url;
  if (opts.params) {
    for (const key of Object.keys(opts.params).sort()) {
      const value = opts.params[key];
      if (value === undefined) continue;
      data += key + (Array.isArray(value) ? value.join('') : String(value));
    }
  }
  const expected = createHmac('sha1', opts.authToken).update(data, 'utf8').digest('base64');
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signTwilioRequest(authToken: string, url: string, params: Record<string, string> = {}): string {
  let data = url;
  for (const key of Object.keys(params).sort()) data += key + params[key];
  return createHmac('sha1', authToken).update(data, 'utf8').digest('base64');
}
