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
  /** Hard cap on call length, in seconds (Twilio TimeLimit). */
  timeLimitSec?: number;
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
  // Twilio Media Streams: <Connect><Stream url="wss://..."> with custom Parameters.
  // Do not put query strings on the Stream URL (Twilio error 31920).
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
    StatusCallbackMethod: 'POST',
  });
  // Repeated keys — a single space-separated value is rejected as 21626.
  for (const event of ['initiated', 'ringing', 'answered', 'completed']) {
    body.append('StatusCallbackEvent', event);
  }
  if (params.timeLimitSec != null && params.timeLimitSec > 0) {
    body.set('TimeLimit', String(Math.floor(params.timeLimitSec)));
  }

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
    const code = json.code != null ? ` (${json.code})` : '';
    throw new Error(`Twilio Calls API ${res.status}${code}: ${msg}`);
  }

  return {
    sid: String(json.sid),
    status: String(json.status ?? 'queued'),
    to: String(json.to ?? params.to),
    from: String(json.from ?? config.fromNumber),
    callId: params.callId,
  };
}


export interface TwilioBalance {
  currency: string;
  balance: number;
}

function twilioAuthHeader(config: Pick<TwilioConfig, 'accountSid' | 'authToken'>): string {
  return `Basic ${Buffer.from(`${config.accountSid}:${config.authToken}`).toString('base64')}`;
}

async function twilioJson(
  config: Pick<TwilioConfig, 'accountSid' | 'authToken'>,
  path: string,
  init: { method?: string; body?: URLSearchParams } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  const url = `https://api.twilio.com/2010-04-01/Accounts/${config.accountSid}${path}`;
  const headers: Record<string, string> = { Authorization: twilioAuthHeader(config) };
  if (init.body) headers['Content-Type'] = 'application/x-www-form-urlencoded';
  const res = await fetchImpl(url, { method: init.method ?? 'GET', headers, body: init.body });
  const json = (await res.json()) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, json };
}

/** Current account credit. Never log the raw payload if it could include sid/token. */
export async function fetchTwilioBalance(
  config: Pick<TwilioConfig, 'accountSid' | 'authToken'>,
  fetchImpl: typeof fetch = fetch,
): Promise<TwilioBalance> {
  const { ok, status, json } = await twilioJson(config, '/Balance.json', {}, fetchImpl);
  if (!ok) {
    const msg = (json.message as string) || (json.error_message as string) || String(status);
    throw new Error(`Twilio Balance API ${status}: ${msg}`);
  }
  const balance = Number.parseFloat(String(json.balance ?? 'NaN'));
  const currency = String(json.currency ?? 'USD');
  if (!Number.isFinite(balance)) throw new Error('Twilio Balance API returned a non-numeric balance');
  return { currency, balance };
}

/** Hang up a live call via the Calls REST resource. */
export async function hangupCall(
  config: Pick<TwilioConfig, 'accountSid' | 'authToken'>,
  callSid: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!/^CA[0-9a-fA-F]{32}$/.test(callSid)) {
    throw new Error('Invalid call SID');
  }
  const { ok, status, json } = await twilioJson(
    config,
    `/Calls/${callSid}.json`,
    { method: 'POST', body: new URLSearchParams({ Status: 'completed' }) },
    fetchImpl,
  );
  if (!ok) {
    const msg = (json.message as string) || (json.error_message as string) || String(status);
    throw new Error(`Twilio hangup ${status}: ${msg}`);
  }
}

export interface IncomingNumberVoiceUpdate {
  phoneNumberSid: string;
  voiceUrl: string;
  voiceMethod?: 'GET' | 'POST';
}

/** Point (or clear) a number's inbound Voice webhook. Pass an empty voiceUrl to clear it. */
export async function updateIncomingNumberVoiceUrl(
  config: Pick<TwilioConfig, 'accountSid' | 'authToken'>,
  params: IncomingNumberVoiceUpdate,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  if (!/^PN[0-9a-fA-F]{32}$/.test(params.phoneNumberSid)) {
    throw new Error('Invalid incoming-number SID');
  }
  const body = new URLSearchParams({
    VoiceUrl: params.voiceUrl,
    VoiceMethod: params.voiceMethod ?? 'POST',
  });
  const { ok, status, json } = await twilioJson(
    config,
    `/IncomingPhoneNumbers/${params.phoneNumberSid}.json`,
    { method: 'POST', body },
    fetchImpl,
  );
  if (!ok) {
    const msg = (json.message as string) || (json.error_message as string) || String(status);
    throw new Error(`Twilio IncomingPhoneNumbers ${status}: ${msg}`);
  }
}

/** Split µ-law into 20 ms Twilio frames (160 bytes at 8 kHz), padded with µ-law silence. */
export function chunkMulawFrames(mulaw: Buffer, frameSize = 160): Buffer[] {
  const frames: Buffer[] = [];
  for (let i = 0; i < mulaw.length; i += frameSize) {
    const slice = mulaw.subarray(i, i + frameSize);
    if (slice.length === frameSize) {
      frames.push(Buffer.from(slice));
    } else {
      const padded = Buffer.alloc(frameSize, 0xff);
      slice.copy(padded);
      frames.push(padded);
    }
  }
  return frames;
}
