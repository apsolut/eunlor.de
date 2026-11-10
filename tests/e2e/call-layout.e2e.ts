import { describe, expect, it } from 'vitest';
import { startFixtureWorld, withBrowser, cardTopDelta, twoColumnPages } from './harness.js';

describe('two-column layout e2e', () => {
  it('aligns the left and right cards at 1440 on every two-column page', async () => {
    const world = await startFixtureWorld();
    try {
      await withBrowser(async (page) => {
        await page.setViewportSize({ width: 1440, height: 900 });

        for (const row of twoColumnPages) {
          if (row.setup === 'live') {
            world.server.startLive({
              callId: 'align-live',
              scenario: 'Book a table',
              persona: 'Maya',
              target: 'mock (Harbour Leaf)',
              startedAt: new Date(Date.now() - 87_000).toISOString(),
            });
            const ts = new Date().toISOString();
            world.server.emitTranscript({
              callId: 'align-live',
              t_ms: 200,
              speaker: 'caller',
              text: 'Hello from Eunlor. I would like to book a table for two at seven.',
              isFinal: true,
              ts,
            });
            world.server.emitTranscript({
              callId: 'align-live',
              t_ms: 900,
              speaker: 'bot',
              text: "You're booked for 2 at 7 PM. Confirmation BOOK-1001.",
              isFinal: true,
              ts,
            });
          }
          await page.goto(`${world.server.url}${row.path}`, { waitUntil: 'domcontentloaded' });
          await page.waitForSelector(row.left);
          await page.waitForSelector(row.right);
          const delta = await cardTopDelta(page, row.left, row.right);
          expect(delta, `${row.name} tops must be measurable`).not.toBeNull();
          expect(Math.abs(delta!), `${row.name} right card must align with the left (delta ${delta}px)`).toBeLessThan(1);
        }

        await page.goto(`${world.server.url}/dashboard/calls/call-pass?suite=suite-fixture`, {
          waitUntil: 'domcontentloaded',
        });
        const classes = await page.$$eval('.tl-seg', (els) => els.map((e) => e.className));
        expect(classes.some((c) => c.includes('speech') && c.includes('caller'))).toBe(true);
        expect(classes.some((c) => c.includes('speech') && c.includes('bot'))).toBe(true);
        expect(classes.some((c) => c.includes('silence'))).toBe(true);
        const judge = await page.locator('.call-judge').innerHTML();
        expect(judge).not.toContain('Hi, book a table for two at seven.');
        expect(judge).not.toContain('No transcript line refs');
      });
    } finally {
      await world.close();
    }
  });
});
