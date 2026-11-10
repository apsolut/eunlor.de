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

/**
 * URLs Twilio may have signed for the same webhook or Media Streams upgrade.
 * HTTP hooks are signed with https://; WebSocket upgrades are often signed
 * with the wss:// Stream URL. Twilio also documents retrying a trailing slash.
 */
export function twilioWebhookUrlCandidates(publicBaseUrl: string, reqUrl: string): string[] {
  const base = publicBaseUrl.replace(/\/$/, '');
  const path = reqUrl.startsWith('/') ? reqUrl : `/${reqUrl}`;
  const httpsBase = base.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
  const wssBase = httpsBase.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  const [pathname, query] = path.split('?');
  const withSlash = pathname.endsWith('/') ? pathname : `${pathname}/`;
  const paths = query != null ? [path, `${withSlash}?${query}`] : [path, withSlash];
  const urls = new Set<string>();
  for (const b of [httpsBase, wssBase]) {
    for (const pth of paths) urls.add(`${b}${pth}`);
  }
  return [...urls];
}

export function twilioSignatureValidAny(opts: {
  authToken: string;
  urls: string[];
  params?: Record<string, string | string[] | undefined>;
  signature?: string | string[];
}): boolean {
  return opts.urls.some((url) =>
    twilioSignatureValid({
      authToken: opts.authToken,
      url,
      params: opts.params,
      signature: opts.signature,
    }),
  );
}
