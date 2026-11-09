import { describe, expect, it } from 'vitest';
import { HarnessError, SetupError } from '../src/run/outcome.js';
import { retrySetup } from '../src/run/retry.js';

describe('retrySetup', () => {
  it('retries setup errors twice with exponential backoff and is not a scored failure', async () => {
    const sleeps: number[] = [];
    let n = 0;
    const result = await retrySetup(
      async () => {
        n++;
        if (n < 3) throw new SetupError(`attempt ${n}`);
        return 'ok';
      },
      {
        retries: 2,
        initialBackoffMs: 50,
        sleep: async (ms) => {
          sleeps.push(ms);
        },
      },
    );
    expect(result).toEqual({ value: 'ok', attempts: 3 });
    expect(sleeps).toEqual([50, 100]);
  });

  it('gives up after the configured retries', async () => {
    const fn = async () => {
      throw new SetupError('still down');
    };
    await expect(retrySetup(fn, { retries: 2, sleep: async () => undefined })).rejects.toThrow(
      'still down',
    );
  });

  it('does not retry harness or other errors', async () => {
    let n = 0;
    await expect(
      retrySetup(async () => {
        n++;
        throw new HarnessError('crash');
      }),
    ).rejects.toBeInstanceOf(HarnessError);
    expect(n).toBe(1);

    n = 0;
    await expect(
      retrySetup(async () => {
        n++;
        throw new Error('nope');
      }),
    ).rejects.toThrow('nope');
    expect(n).toBe(1);
  });
});
