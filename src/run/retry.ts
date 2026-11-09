import { SetupError } from './outcome.js';

export interface RetryOptions {
  /** Extra attempts after the first try. Default 2 (3 attempts in total). */
  retries?: number;
  /** Initial backoff in ms. Default 200. Doubles after each failed attempt. */
  initialBackoffMs?: number;
  /** Optional clock for tests. */
  sleep?: (ms: number) => Promise<void>;
}

export interface RetryResult<T> {
  value: T;
  attempts: number;
}

/**
 * Run `fn` and retry only on SetupError, twice by default, with exponential backoff.
 * Other errors are not retried.
 */
export async function retrySetup<T>(fn: () => Promise<T>, opts: RetryOptions = {}): Promise<RetryResult<T>> {
  const retries = opts.retries ?? 2;
  const initialBackoffMs = opts.initialBackoffMs ?? 200;
  const sleep = opts.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)));

  let attempt = 0;
  let lastSetup: SetupError | undefined;
  while (attempt <= retries) {
    attempt++;
    try {
      const value = await fn();
      return { value, attempts: attempt };
    } catch (err) {
      if (!(err instanceof SetupError)) throw err;
      lastSetup = err;
      if (attempt > retries) break;
      const backoff = initialBackoffMs * 2 ** (attempt - 1);
      await sleep(backoff);
    }
  }
  throw lastSetup ?? new SetupError('setup failed');
}
