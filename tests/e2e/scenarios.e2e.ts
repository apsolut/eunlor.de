import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { startFixtureWorld, withBrowser } from './harness.js';

describe('scenario editor', () => {
  it('saves a valid scenario and shows an invalid YAML error with a back link', async () => {
    const world = await startFixtureWorld({ empty: true });
    try {
      await withBrowser(async (page) => {
        const base = world.server.url;
        await page.goto(`${base}/dashboard/scenarios`, { waitUntil: 'domcontentloaded' });
        expect(await page.locator('h1').textContent()).toMatch(/Scenario editor/);
        expect(await page.locator('.scenario-list a.is-active').textContent()).toMatch(/01-book-table.yaml/);

        const next = `id: booking
name: Book a table
persona:
  kind: scripted
  name: Maya
  lines: ["Hi, book a table for two at eight."]
goal: Book a table for two at 8 PM
success:
  - Confirms a reservation for two
policies:
  - Do not invent a discount
`;
        await page.fill('textarea[name=source]', next);
        await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
        expect(await page.locator('textarea[name=source]').inputValue()).toMatch(/eight/);
        expect(readFileSync(join(world.scenariosDir, '01-book-table.yaml'), 'utf8')).toMatch(/eight/);

        await page.fill('textarea[name=source]', 'not: valid: yaml: [');
        await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
        expect(await page.locator('h1').textContent()).toMatch(/Invalid YAML/i);
        expect(await page.locator('body').textContent()).toMatch(/unchanged/i);
        expect(await page.locator('a:has-text("Back to the editor")').getAttribute('href')).toMatch(
          /scenarios\?id=01-book-table.yaml/,
        );
        expect(readFileSync(join(world.scenariosDir, '01-book-table.yaml'), 'utf8')).toMatch(/eight/);
      });
    } finally {
      await world.close();
    }
  });
});
