import { describe, expect, it } from 'vitest';
import { startFixtureWorld, withBrowser } from './harness.js';

describe('auth signup and invite', () => {
  it('creates the first admin, issues an invite, redeems it, and honors closed signup', async () => {
    const world = await startFixtureWorld({ auth: true, empty: true });
    try {
      await withBrowser(async (page, browser) => {
        const base = world.server.url;
        await page.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
        await page.fill('input[name=name]', 'Alek');
        await page.fill('input[name=email]', 'alek@eunlor.local');
        await page.fill('input[name=password]', 'correct-horse-battery');
        await page.click('button[type=submit]');
        await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

        await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
        await page.fill('input[name=name]', 'ci-token');
        await page.click('form[action="/api/eunlor/tokens"] button[type=submit]');
        await page.waitForURL(/settings/, { timeout: 10_000 });
        expect(await page.locator('h1').textContent()).toMatch(/Settings/);
        expect(await page.locator('body').innerText()).toMatch(/admin/i);
        await page.waitForSelector('form[action="/api/eunlor/invites"]');
        await page.click('form[action="/api/eunlor/invites"] button[type=submit]');
        await page.waitForURL(/invite=/, { timeout: 10_000 });
        const inviteLink = (await page.locator('.auth-secret .secret').first().textContent())?.trim();
        expect(inviteLink).toMatch(/invite=/);

        const guest = await browser.newContext();
        const g = await guest.newPage();
        await g.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
        expect(await g.locator('body').innerText()).toMatch(/invite is required/i);

        await g.goto(inviteLink!, { waitUntil: 'domcontentloaded' });
        expect(await g.locator('.lede').textContent()).toMatch(/invite/i);
        await g.fill('input[name=name]', 'Teammate');
        await g.fill('input[name=email]', 'team@eunlor.local');
        await g.fill('input[name=password]', 'correct-horse-battery');
        await g.click('button[type=submit]');
        await g.waitForURL(/\/dashboard/, { timeout: 15_000 });
        expect(await g.locator('h1').textContent()).toMatch(/Overview/);
        await guest.close();

        await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
        await page.selectOption('select[name=mode]', 'closed');
        await page.click('form[action="/api/eunlor/signup-mode"] button[type=submit]');
        await page.waitForTimeout(400);

        const closed = await browser.newContext();
        const c = await closed.newPage();
        await c.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
        expect(await c.locator('body').innerText()).toMatch(/Signup is closed/i);
        await closed.close();
      });
    } finally {
      await world.close();
    }
  });
});
