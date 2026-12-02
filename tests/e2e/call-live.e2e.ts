import { describe, expect, it } from 'vitest';
import { startFixtureWorld, withBrowser } from './harness.js';

describe('call my agent in the browser', () => {
  it('live mode: targets, per-target fields, suite confirmation and the live page', async () => {
    const world = await startFixtureWorld({ mock: false });
    try {
      await withBrowser(async (page) => {
        const base = world.server.url;
        await page.goto(`${base}/dashboard/call-my-agent`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('.mode-banner').count()).toBe(0);
        // Phone is not set up under the hermetic env: greyed out, with a reason in the readiness table.
        expect(await page.locator('#cma-target option[value=phone]').evaluate((el) => (el as HTMLOptionElement).disabled)).toBe(true);
        expect(await page.locator('.cma-col').nth(1).innerText()).toMatch(/TWILIO_ACCOUNT_SID/);
        // Only the fields of the chosen target are visible.
        expect(await page.locator('input[name=ws_url]').isVisible()).toBe(false);
        await page.selectOption('#cma-target', 'ws');
        expect(await page.locator('input[name=ws_url]').isVisible()).toBe(true);
        expect(await page.locator('input[name=to]').isVisible()).toBe(false);

        // Suite against a ws:// target asks for confirmation of the exact call count.
        await page.goto(`${base}/dashboard/run-suite`, { waitUntil: 'domcontentloaded' });
        await page.click('#suite-none');
        await page.check('input[name=scenarios][value="01-book-table.yaml"]');
        await page.selectOption('#cma-target', 'ws');
        await page.fill('input[name=ws_url]', 'ws://127.0.0.1:1');
        await page.fill('input[name=runs]', '2');
        await page.fill('input[name=max_calls]', '2');
        await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
        expect(await page.locator('h1').textContent()).toMatch(/Confirm 2 calls/);
        await Promise.all([page.waitForNavigation(), page.click('button:has-text("Place 2 calls")')]);
        expect(page.url()).toMatch(/\/dashboard\/live/);
        // The refused connection shows up on the live page instead of a blank screen.
        await expect.poll(() => page.locator('#live-root').innerText(), { timeout: 20_000 }).toMatch(/ECONNREFUSED|Ended|Call report/i);
      });
    } finally {
      await world.close();
    }
  });

  it('mock mode: banner on every page', async () => {
    const world = await startFixtureWorld({ mock: true });
    try {
      await withBrowser(async (page) => {
        for (const path of ['/dashboard', '/dashboard/runs', '/dashboard/call-my-agent', '/dashboard/live']) {
          await page.goto(`${world.server.url}${path}`, { waitUntil: 'domcontentloaded' });
          expect(await page.locator('.mode-banner').innerText()).toContain('Mock mode: start without --mock to call real agents');
        }
        
      });
    } finally {
      await world.close();
    }
  });
});
