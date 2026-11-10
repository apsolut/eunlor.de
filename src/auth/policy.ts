import { AsyncLocalStorage } from 'node:async_hooks';

export type SignupMode = 'open' | 'invite' | 'closed';

export function isLoopbackHost(host: string): boolean {
  const h = host.trim().toLowerCase().replace(/^\[|\]$/g, '');
  return (
    h === '127.0.0.1' ||
    h === '::1' ||
    h === 'localhost' ||
    h === '::ffff:127.0.0.1' ||
    h.startsWith('127.')
  );
}

/**
 * Auth is required when EUNLOR_AUTH=on, or when AUTH_SECRET is set and
 * EUNLOR_AUTH is not explicitly off. Single-user (no login) is allowed
 * only on a loopback bind.
 */
export function authEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const mode = (env.EUNLOR_AUTH ?? env.AUTH_MODE ?? '').trim().toLowerCase();
  if (mode === 'off' || mode === 'false' || mode === '0' || mode === 'none') return false;
  if (mode === 'on' || mode === 'true' || mode === '1' || mode === 'required') return true;
  return Boolean(env.AUTH_SECRET?.trim());
}

export function parseSignupMode(raw: string | undefined): SignupMode {
  const v = (raw ?? 'invite').trim().toLowerCase();
  if (v === 'open' || v === 'invite' || v === 'closed') return v;
  throw new Error(`SIGNUP_MODE must be open, invite, or closed (got ${raw})`);
}

export function assertAuthBind(bindHost: string, env: NodeJS.ProcessEnv = process.env): void {
  const enabled = authEnabled(env);
  if (!enabled && !isLoopbackHost(bindHost)) {
    throw new Error(
      `Refusing to start: auth is disabled but the bind address "${bindHost}" is not loopback. ` +
        'Set AUTH_SECRET and EUNLOR_AUTH=on, or bind to 127.0.0.1 / localhost.',
    );
  }
  if (enabled && !env.AUTH_SECRET?.trim()) {
    throw new Error(
      'AUTH_SECRET is required when auth is enabled. Generate one with: openssl rand -base64 32',
    );
  }
}

export const signupStore = new AsyncLocalStorage<{ inviteOk: boolean }>();
