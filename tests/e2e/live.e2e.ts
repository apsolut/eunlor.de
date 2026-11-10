import { describe, expect, it } from 'vitest';
import { startFixtureWorld, withBrowser } from './harness.js';

describe('live call SSE', () => {
  it('shows an empty state, streams a chat transcript, then an ended report link', async () => {
    const world = await startFixtureWorld();
    try {
      await withBrowser(async (page) => {
        await page.goto(`${world.server.url}/dashboard/live`, { waitUntil: 'domcontentloaded' });
        await expect.poll(() => page.locator('#live-root').textContent()).toMatch(/No call is running/i);
        expect(await page.locator('a.pill:has-text("Call my agent")').count()).toBeGreaterThan(0);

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
        await expect.poll(() => page.locator('#live-chat').textContent()).toMatch(/booked/);
        expect(await page.locator('#live-status').textContent()).toMatch(/Live/i);
        expect(await page.locator('#m-ttfw').textContent()).toMatch(/ms/);

        world.server.endLive({
          reportHref: '/dashboard/calls/call-pass?suite=suite-fixture',
          judge: {
            status: 'ok',
            overallPass: true,
            taskSuccess: 'Booking confirmed.',
            hallucination: 'No invented facts.',
            policyBreak: 'Policies held.',
          },
        });
        await expect.poll(() => page.locator('#live-root').textContent()).toMatch(/Open call report|Ended/i);
        expect(await page.locator('a:has-text("Open call report")').getAttribute('href')).toMatch(/call-pass/);
      });
    } finally {
      await world.close();
    }
  });
});
