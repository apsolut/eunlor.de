import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/** A single path segment: no slashes, no `..`, no absolute paths. */
export function isSafeSegment(value: string): boolean {
  if (!value || value === '.' || value === '..') return false;
  if (isAbsolute(value)) return false;
  if (value.includes('/') || value.includes('\\') || value.includes('\0')) return false;
  if (value.split(/[/\\]/).includes('..')) return false;
  return true;
}

/**
 * Resolve `root/parts` and return the path only if it stays inside root.
 * Rejects `..`, absolute segments, and prefix tricks (`/runs` vs `/runs-leak`).
 */
export function safeResolve(root: string, ...parts: string[]): string | undefined {
  if (!parts.every(isSafeSegment)) return undefined;
  const base = resolve(root);
  const resolved = resolve(join(base, ...parts));
  const rel = relative(base, resolved);
  if (!rel || rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel)) return undefined;
  return resolved;
}

export function requestOrigin(headers: { origin?: string | string[]; referer?: string | string[] }): string | undefined {
  const origin = header(headers.origin);
  if (origin) return origin.replace(/\/$/, '');
  const referer = header(headers.referer);
  if (!referer) return undefined;
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}

function header(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw?.trim() || undefined;
}

/** CSRF: cookie-backed mutating requests must come from a trusted origin. */
export function originAllowed(opts: { origin?: string; allowed: string[] }): boolean {
  if (!opts.origin) return false;
  const got = opts.origin.replace(/\/$/, '').toLowerCase();
  return opts.allowed.some((a) => a.replace(/\/$/, '').toLowerCase() === got);
}

export interface RateLimitResult {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
}

interface Bucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, Bucket>();

/** Fixed-window limiter (in-memory, per process). */
export function rateLimit(key: string, opts: { windowMs?: number; max?: number } = {}): RateLimitResult {
  const windowMs = opts.windowMs ?? 15 * 60_000;
  const max = opts.max ?? 10;
  const now = Date.now();
  const current = buckets.get(key);
  if (!current || current.resetAt <= now) {
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, remaining: max - 1, retryAfterSec: Math.ceil(windowMs / 1000) };
  }
  current.count += 1;
  const retryAfterSec = Math.max(1, Math.ceil((current.resetAt - now) / 1000));
  if (current.count > max) return { ok: false, remaining: 0, retryAfterSec };
  return { ok: true, remaining: Math.max(0, max - current.count), retryAfterSec };
}

/** @internal tests */
export function resetRateLimits(): void {
  buckets.clear();
}

export function isLoginPath(url: string): boolean {
  const path = (url.split('?')[0] ?? '').toLowerCase();
  return (
    path.includes('/sign-in') ||
    path.includes('/signin') ||
    path.endsWith('/login') ||
    /\/api\/auth\/sign-in\b/.test(path)
  );
}
