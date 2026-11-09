/**
 * Twilio REST helpers for outbound calls with Media Streams.
 * Env-driven; never called in --mock mode.
 */

export interface TwilioConfig {
  accountSid: string;
  authToken: string;
  fromNumber: string;
  publicBaseUrl: string;
}

export interface OutboundCallParams {
  to: string;
  callId: string;
  /** Optional status callback path (appended to publicBaseUrl) */
  statusCallbackPath?: string;
}

export interface OutboundCallResult {
  sid: string;
  status: string;
  to: string;
  from: string;
  callId: string;
}

export function loadTwilioConfig(env: NodeJS.ProcessEnv = process.env): TwilioConfig {
  const accountSid = env.TWILIO_ACCOUNT_SID?.trim();
  const authToken = env.TWILIO_AUTH_TOKEN?.trim();
  const fromNumber = env.TWILIO_FROM_NUMBER?.trim();
  const publicBaseUrl = env.PUBLIC_BASE_URL?.trim()?.replace(/\/$/, '');

  const missing: string[] = [];
  if (!accountSid) missing.push('TWILIO_ACCOUNT_SID');
  if (!authToken) missing.push('TWILIO_AUTH_TOKEN');
  if (!fromNumber) missing.push('TWILIO_FROM_NUMBER');
  if (!publicBaseUrl) missing.push('PUBLIC_BASE_URL');
  if (missing.length) {
    throw new Error(`Missing Twilio env: ${missing.join(', ')}. Use --mock for local testing.`);
  }

  return { accountSid: accountSid!, authToken: authToken!, fromNumber: fromNumber!, publicBaseUrl: publicBaseUrl! };
}

/** Build TwiML that connects the call audio to our Media Streams WebSocket. */
export function buildStreamTwiml(wsUrl: string, callId: string): string {
  // Twilio Media Streams: <Connect><Stream url="wss://...">
  return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Connect>
    <Stream url="${escapeXml(wsUrl)}">
      <Parameter name="callId" value="${escapeXml(callId)}" />
    </Stream>
  </Connect>
</Response>`;
}

function escapeXml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/** Convert https://host → wss://host for Media Streams. */
export function publicUrlToWs(publicBaseUrl: string, path: string): string {
  const u = new URL(path, publicBaseUrl.endsWith('/') ? publicBaseUrl : publicBaseUrl + '/');
  u.protocol = u.protocol === 'https:' ? 'wss:' : 'ws:';
  return u.toString();
}

/**
 * Place an outbound call via Twilio REST.
 * Uses fetch (Node 20+); no twilio SDK dependency to keep the install light.
 */
export async function startOutboundCall(
  config: TwilioConfig,
  params: OutboundCallParams,
  fetchImpl: typeof fetch = fetch,
): Promise<OutboundCallResult> {
  const twimlUrl = `${config.publicBaseUrl}/twiml?callId=${encodeURIComponent(params.callId)}`;
  const statusCallback =
    params.statusCallbackPath != null
      ? `${config.publicBaseUrl}${params.statusCallbackPath}`
      : `${config.publicBaseUrl}/twilio/status`;

  const body = new URLSearchParams({
    To: params.to,
    From: config.fromNumber,
    Url: twimlUrl,
    Method: 'POST',
    StatusCallback: statusCallback,
    StatusCallbackEvent: 'initiated ringing answered completed',
    StatusCallbackMethod: 'POST',
  });

  const auth = Buffer.from(`${config.accountSid}:${config.authToken}`).toString('base64');
  const url = `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}/Calls.json`;

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body,
  });

  const json = (await res.json()) as Record<string, unknown>;
  if (!res.ok) {
    const msg = (json.message as string) || (json.error_message as string) || res.statusText;
    throw new Error(`Twilio Calls API ${res.status}: ${msg}`);
  }

  return {
    sid: String(json.sid),
    status: String(json.status ?? 'queued'),
    to: String(json.to ?? params.to),
    from: String(json.from ?? config.fromNumber),
    callId: params.callId,
  };
}
