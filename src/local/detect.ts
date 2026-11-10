import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';

/** Return the first executable path among explicit values and PATH names. */
export function findExecutable(candidates: Array<string | undefined>): string | undefined {
  for (const raw of candidates) {
    if (!raw) continue;
    if (raw.includes('/') || raw.includes('\\')) {
      if (isExecutable(raw)) return raw;
      continue;
    }
    const found = which(raw);
    if (found) return found;
  }
  return undefined;
}

export function which(name: string): string | undefined {
  const pathEnv = process.env.PATH ?? '';
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    const candidate = join(dir, name);
    if (isExecutable(candidate)) return candidate;
  }
  return undefined;
}

export function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/** GET a URL and return true on 2xx. Never throws. Short timeout, no retries. */
export async function httpOk(url: string, timeoutMs = 1500): Promise<boolean> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ac.signal });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
