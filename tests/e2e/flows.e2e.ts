import { describe, expect, it } from 'vitest';
import { startFixtureWorld, withBrowser } from './harness.js';

describe('dashboard and auth flows', () => {
  it('covers populated, failed, flaky, judge_error, and scenario validation', async () => {
    const world = await startFixtureWorld();
    try {
      await withBrowser(async (page) => {
        const base = world.server.url;
        await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
        await expect.poll(() => page.locator('h1').textContent()).toMatch(/Overview/);
        await page.goto(`${base}/dashboard/runs`, { waitUntil: 'domcontentloaded' });
        await expect.poll(() => page.locator('h1').textContent()).toMatch(/Runs/);
        expect(await page.locator('table.grid').count()).toBeGreaterThan(0);

        await page.goto(`${base}/dashboard/runs/suite-fixture`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('.scenario-group').count()).toBeGreaterThan(1);
        await page.click('a:has-text("failed")');
        await page.waitForSelector('.scenario-group');
        const failedNames = await page.locator('.scenario-group .sg-name').allTextContents();
        expect(failedNames.join(' ')).toMatch(/silence|Flaky|Judge/i);

        await page.goto(`${base}/dashboard/runs/suite-fixture?filter=flaky`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('.scenario-group .sg-name').textContent()).toMatch(/Flaky/);

        await page.goto(`${base}/dashboard/calls/call-judge-error?suite=suite-fixture`, {
          waitUntil: 'domcontentloaded',
        });
        expect(await page.locator('.call-judge').innerText()).toMatch(/judge_error|did not parse/i);

        const missing = await page.goto(`${base}/dashboard/calls/missing-call`, { waitUntil: 'domcontentloaded' });
        expect(missing?.status()).toBe(404);
        expect(await page.content()).toMatch(/not found/i);

        await page.goto(`${base}/dashboard/scenarios`, { waitUntil: 'domcontentloaded' });
        await page.fill('textarea[name=source]', 'not: valid: yaml: [');
        await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
        expect(await page.locator('h1').textContent()).toMatch(/Invalid YAML/i);

        await page.goto(`${base}/dashboard/call-my-agent`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('h1').textContent()).toMatch(/Call my agent/);

        await page.goto(`${base}/dashboard/live`, { waitUntil: 'domcontentloaded' });
        await expect.poll(() => page.locator('#live-root').textContent()).toMatch(/No call is running|Live call/i);
      });
    } finally {
      await world.close();
    }
  });

  it('redirects unauthenticated users and completes first-admin signup', async () => {
    const world = await startFixtureWorld({ auth: true });
    try {
      await withBrowser(async (page) => {
        const base = world.server.url;
        await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
        expect(page.url()).toMatch(/\/login/);
        expect(await page.locator('h1').textContent()).toMatch(/Sign in/);

        await page.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
        await page.fill('input[name=name]', 'Alek');
        await page.fill('input[name=email]', 'alek@eunlor.local');
        await page.fill('input[name=password]', 'correct-horse-battery');
        await page.click('button[type=submit]');
        await page.waitForURL(/\/dashboard/, { timeout: 15_000 });
        expect(await page.locator('h1').textContent()).toMatch(/Overview/);

        await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('h2').allTextContents().then((t) => t.join(' '))).toMatch(/token|Passkey|Signup/i);
      });
    } finally {
      await world.close();
    }
  });

  it('shows an empty runs state', async () => {
    const world = await startFixtureWorld({ empty: true });
    try {
      await withBrowser(async (page) => {
        await page.goto(`${world.server.url}/dashboard/runs`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('.empty').textContent()).toMatch(/No runs yet/i);
      });
    } finally {
      await world.close();
    }
  });
});
