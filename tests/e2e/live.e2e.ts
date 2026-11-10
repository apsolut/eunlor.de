import { describe, expect, it } from 'vitest';
import { startFixtureWorld, withBrowser } from './harness.js';

describe('live call SSE', () => {
  it('streams caller and bot lines and can show a disconnect state', async () => {
    const world = await startFixtureWorld();
    try {
      await withBrowser(async (page) => {
        await page.goto(`${world.server.url}/dashboard/live`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('#log').textContent()).toMatch(/waiting for events/i);
        const now = new Date().toISOString();
        world.server.emitTranscript({
          callId: 'live-1',
          speaker: 'caller',
          text: 'Hello from Eunlor.',
          isFinal: true,
          t_ms: 200,
          ts: now,
        });
        world.server.emitTranscript({
          callId: 'live-1',
          speaker: 'bot',
          text: "You're booked for 2 at 7 PM.",
          isFinal: true,
          t_ms: 900,
          ts: now,
        });
        await expect.poll(() => page.locator('#log').textContent()).toMatch(/booked/);
        expect(await page.locator('#live-status').textContent()).toMatch(/in progress/i);

        await page.evaluate(() => {
          (window as unknown as { __liveShowError?: () => void }).__liveShowError?.();
        });
        expect(await page.locator('#live-status').textContent()).toMatch(/Disconnected/i);
      });
    } finally {
      await world.close();
    }
  });
});
