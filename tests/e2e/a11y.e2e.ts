import { describe, expect, it } from 'vitest';
import { assertNoHorizontalPageScroll, assertPanelPadding, assertTapTargets, expectNoSeriousAxe } from './a11y.js';
import { startFixtureWorld, withBrowser } from './harness.js';

describe('axe and mobile targets', () => {
  it('has no serious or critical axe issues on primary pages, and 44px targets at 390', async () => {
    const world = await startFixtureWorld();
    try {
      await withBrowser(async (page) => {
        const base = world.server.url;
        const pages = [
          ['overview', `${base}/dashboard`],
          ['runs', `${base}/dashboard/runs`],
          ['suite', `${base}/dashboard/runs/suite-fixture`],
          ['empty-filter', `${base}/dashboard/runs/suite-clean?filter=failed`],
          ['call', `${base}/dashboard/calls/call-pass?suite=suite-fixture`],
          ['call-404', `${base}/dashboard/calls/missing-call`],
          ['live', `${base}/dashboard/live`],
          ['scenarios', `${base}/dashboard/scenarios`],
          ['cma', `${base}/dashboard/call-my-agent`],
          ['run-suite', `${base}/dashboard/run-suite`],
          ['setup', `${base}/dashboard/setup`],
        ] as const;
        for (const [label, url] of pages) {
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          await expectNoSeriousAxe(page, `${label} 1440`);
          await assertPanelPadding(page, `${label} 1440`);
        }

        await page.setViewportSize({ width: 390, height: 844 });
        for (const [label, url] of pages) {
          await page.goto(url, { waitUntil: 'domcontentloaded' });
          await expectNoSeriousAxe(page, `${label} 390`);
          await assertTapTargets(page);
          await assertNoHorizontalPageScroll(page, `${label} 390`);
          await assertPanelPadding(page, `${label} 390`);
        }
      });
    } finally {
      await world.close();
    }
  }, 120_000);

  it('has no serious or critical axe issues on auth pages', async () => {
    const world = await startFixtureWorld({ auth: true, empty: true });
    try {
      await withBrowser(async (page) => {
        const base = world.server.url;
        await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
        await expectNoSeriousAxe(page, 'login');
        await page.setViewportSize({ width: 390, height: 844 });
        await expectNoSeriousAxe(page, 'login 390');
        await assertTapTargets(page);
        await assertNoHorizontalPageScroll(page, 'login 390');

        await page.setViewportSize({ width: 1440, height: 900 });
        await page.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
        await expectNoSeriousAxe(page, 'signup');
      });
    } finally {
      await world.close();
    }
  });
});
