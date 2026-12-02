import { afterAll, afterEach } from 'vitest';

/** Set to 1 to run tests that call a local whisper.cpp, Kokoro, or Ollama stack. Off in CI. */
export const RUN_LOCAL_STACK_TESTS = process.env.EUNLOR_LOCAL_STACK_TESTS === '1';

/**
 * Keep unit / e2e / visual tests independent of the operator's shell.
 * AUTH_SECRET (and related keys) in the environment previously turned
 * dashboard tests into a login-wall run. Tests that need auth still set
 * EUNLOR_AUTH=on themselves.
 */
const ISOLATED = [
  'AUTH_SECRET',
  'EUNLOR_AUTH',
  'SIGNUP_MODE',
  'EUNLOR_AUTH_DB',
  'DATABASE_URL',
  'PUBLIC_BASE_URL',
  'EUNLOR_PORT',
  'EUNLOR_API_URL',
  'EUNLOR_API_TOKEN',
  'PORT',
  'HOST',
  'TWILIO_ACCOUNT_SID',
  'TWILIO_AUTH_TOKEN',
  'TWILIO_FROM_NUMBER',
  'TWILIO_PHONE_NUMBER_SID',
  'DEEPGRAM_API_KEY',
  'EUNLOR_DEFAULT_TO',
  'VAPI_PUBLIC_KEY',
  'VAPI_ASSISTANT_ID',
  'LIVEKIT_URL',
  'LIVEKIT_API_KEY',
  'LIVEKIT_API_SECRET',
  'EUNLOR_CHROME_PATH',
] as const;

const original: Record<string, string | undefined> = {};
for (const key of ISOLATED) original[key] = process.env[key];

export function applyHermeticEnv(): void {
  for (const key of ISOLATED) delete process.env[key];
  process.env.EUNLOR_AUTH = 'off';
}

export function restoreOperatorEnv(): void {
  for (const key of ISOLATED) delete process.env[key];
  for (const [key, value] of Object.entries(original)) {
    if (value !== undefined) process.env[key] = value;
  }
}

applyHermeticEnv();

afterEach(() => applyHermeticEnv());
afterAll(() => restoreOperatorEnv());
