/**
 * VAPI web-call target config. The public key comes from VAPI_PUBLIC_KEY and is
 * never logged or written to a report; the assistant id comes from the target
 * string (`vapi:<assistantId>`) or VAPI_ASSISTANT_ID.
 */
export const VAPI_MAX_CALL_SECONDS = 60;
export const VAPI_DEFAULT_MAX_CALLS = 8;

export interface VapiTargetRef {
  assistantId?: string;
}

export interface VapiWebConfig {
  publicKey: string;
  assistantId: string;
  maxCallSeconds: number;
}

const ASSISTANT_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `vapi` or `vapi:<assistant-id>`. Anything else returns undefined. */
export function parseVapiTarget(target: string): VapiTargetRef | undefined {
  if (target === 'vapi') return {};
  if (!target.startsWith('vapi:')) return undefined;
  const id = target.slice('vapi:'.length).trim();
  if (!id) return {};
  if (!ASSISTANT_ID.test(id)) {
    throw new Error(`Unknown target ${target}. Use vapi or vapi:<assistant-uuid>.`);
  }
  return { assistantId: id.toLowerCase() };
}

export function loadVapiWebConfig(
  env: NodeJS.ProcessEnv = process.env,
  overrides: { assistantId?: string; publicKey?: string; maxCallSeconds?: number } = {},
): VapiWebConfig {
  const publicKey = (overrides.publicKey ?? env.VAPI_PUBLIC_KEY ?? '').trim();
  if (!publicKey) throw new Error('VAPI_PUBLIC_KEY is required for a VAPI web call (the public key, not the private one).');
  const assistantId = (overrides.assistantId ?? env.VAPI_ASSISTANT_ID ?? '').trim();
  if (!assistantId) throw new Error('A VAPI assistant id is required: --target vapi:<assistant-uuid> or VAPI_ASSISTANT_ID.');
  if (!ASSISTANT_ID.test(assistantId)) throw new Error('VAPI assistant id must be a UUID.');
  const cap = overrides.maxCallSeconds ?? VAPI_MAX_CALL_SECONDS;
  const maxCallSeconds = Math.max(10, Math.min(VAPI_MAX_CALL_SECONDS, Math.round(cap)));
  return { publicKey, assistantId: assistantId.toLowerCase(), maxCallSeconds };
}

/** Strip the key (and anything key-shaped) from text before it reaches a log or report. */
export function redactVapiSecrets(text: string, secrets: string[]): string {
  let out = text;
  for (const s of secrets) {
    if (s) out = out.split(s).join('[redacted]');
  }
  return out;
}

export interface VapiTranscriptMessage {
  type?: string;
  role?: string;
  transcriptType?: string;
  transcript?: string;
}

export interface VendorTranscriptLine {
  atMs: number;
  role: 'user' | 'assistant';
  text: string;
}

/** Final transcript messages only, in order. */
export function finalTranscripts(events: Array<{ at: number; data?: unknown; type: string }>): VendorTranscriptLine[] {
  const out: VendorTranscriptLine[] = [];
  for (const e of events) {
    if (e.type !== 'message') continue;
    const m = e.data as VapiTranscriptMessage | undefined;
    if (!m || m.type !== 'transcript' || m.transcriptType !== 'final') continue;
    const text = (m.transcript ?? '').trim();
    if (!text) continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    out.push({ atMs: e.at, role, text });
  }
  return out;
}
