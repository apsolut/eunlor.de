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


/** Published or configured public origin. Falls back to 127.0.0.1 and EUNLOR_PORT. */
export function resolvePublicBaseUrl(env: NodeJS.ProcessEnv = process.env, explicit?: string): string {
  const raw = (explicit ?? env.PUBLIC_BASE_URL ?? '').trim();
  if (raw) return raw.replace(/\/$/, '');
  const port = (env.EUNLOR_PORT ?? env.PORT ?? '8080').trim() || '8080';
  return `http://127.0.0.1:${port}`;
}

export function trustedOrigins(baseURL: string, env: NodeJS.ProcessEnv = process.env): string[] {
  const origins = new Set<string>([
    new URL(baseURL).origin,
    'http://127.0.0.1:8080',
    'http://localhost:8080',
  ]);
  const ports = new Set<string>();
  for (const raw of [env.EUNLOR_PORT, env.PORT]) {
    const p = raw?.trim();
    if (p && /^\d+$/.test(p)) ports.add(p);
  }
  try {
    const published = new URL(baseURL).port;
    if (published) ports.add(published);
  } catch {
    /* ignore */
  }
  for (const port of ports) {
    origins.add(`http://127.0.0.1:${port}`);
    origins.add(`http://localhost:${port}`);
  }
  return [...origins];
}

/** Env SIGNUP_MODE, when set, wins over a persisted settings row. */
export function effectiveSignupMode(dbMode: SignupMode | undefined, envRaw: string | undefined): SignupMode {
  if (envRaw !== undefined && envRaw.trim() !== '') return parseSignupMode(envRaw);
  return dbMode ?? 'invite';
}

export function signupModePinnedByEnv(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(env.SIGNUP_MODE?.trim());
}

export function defaultApiUrl(env: NodeJS.ProcessEnv = process.env): string {
  const raw = (env.EUNLOR_API_URL ?? env.PUBLIC_BASE_URL ?? '').trim();
  if (raw) return raw.replace(/\/$/, '');
  const port = (env.EUNLOR_PORT ?? env.PORT ?? '8080').trim() || '8080';
  return `http://127.0.0.1:${port}`;
}

export function listenErrorMessage(err: unknown, port: number): string {
  const e = err as { code?: string; message?: string };
  const text = `${e.code ?? ''} ${e.message ?? err}`;
  if (text.includes('EADDRINUSE')) {
    return `Port ${port} is already in use (EADDRINUSE). Try another with --port ${port + 1}, or stop the process bound to ${port}.`;
  }
  return e.message ?? String(err);
}

/** Strip an IPv4-mapped IPv6 prefix so Better Auth can parse the address. */
export function normalizeSocketIp(ip: string | undefined | null): string {
  if (!ip) return '';
  const trimmed = ip.trim();
  if (trimmed.startsWith('::ffff:')) return trimmed.slice(7);
  return trimmed;
}

/**
 * Better Auth's rate limiter only reads X-Forwarded-For / configured headers
 * (not the socket) and warns in production when the header is missing — which
 * is the default for a published Docker port. Fill the header from the socket
 * only when it is absent, so a real edge proxy's value is left alone.
 */
export function ensureForwardedFor(
  headers: Record<string, string | string[] | undefined>,
  socketIp: string | undefined | null,
): Record<string, string | string[] | undefined> {
  const existing = headers['x-forwarded-for'];
  const present = Array.isArray(existing) ? existing[0] : existing;
  if (present && String(present).trim()) return headers;
  const ip = normalizeSocketIp(socketIp);
  if (ip) headers['x-forwarded-for'] = ip;
  return headers;
}
