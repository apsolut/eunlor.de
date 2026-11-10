import { describe, expect, it } from 'vitest';
import { startFixtureWorld, withBrowser, cardTopDelta } from './harness.js';

describe('call layout e2e', () => {
  it('aligns Audio and Judge tops at 1440 and paints caller/bot timeline segments', async () => {
    const world = await startFixtureWorld();
    try {
      await withBrowser(async (page) => {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${world.server.url}/dashboard/calls/call-pass?suite=suite-fixture`, {
          waitUntil: 'domcontentloaded',
        });
        await page.waitForSelector('.call-audio');
        const delta = await cardTopDelta(page);
        expect(delta, 'Audio and Judge tops must match at 1440').not.toBeNull();
        expect(Math.abs(delta!)).toBeLessThan(1);

        const classes = await page.$$eval('.tl-seg', (els) => els.map((e) => e.className));
        expect(classes.some((c) => c.includes('speech') && c.includes('caller'))).toBe(true);
        expect(classes.some((c) => c.includes('speech') && c.includes('bot'))).toBe(true);
        expect(classes.some((c) => c.includes('silence'))).toBe(true);

        const judge = await page.locator('.call-judge').innerHTML();
        expect(judge).not.toContain('Hi, book a table for two at seven.');
        expect(judge).not.toContain('No transcript line refs');

        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(`${world.server.url}/dashboard/calls/call-pass?suite=suite-fixture`, {
          waitUntil: 'domcontentloaded',
        });
        await page.waitForSelector('.call-audio');
        expect(await page.locator('.call-transcript').isVisible()).toBe(true);
      });
    } finally {
      await world.close();
    }
  });
});
