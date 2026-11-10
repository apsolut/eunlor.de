#!/usr/bin/env -S pnpm exec tsx
/**
 * Capture every dashboard/auth page state at 1440 and 390 for visual QA.
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { startFixtureWorld, withBrowser } from '../tests/e2e/harness.js';

const outDir = join(process.cwd(), 'docs', 'screenshots', 'matrix');
mkdirSync(outDir, { recursive: true });

const shots: string[] = [];

async function shot(page: import('playwright-core').Page, name: string) {
  for (const width of [1440, 390] as const) {
    await page.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
    await page.waitForTimeout(150);
    const file = join(outDir, `${name}-${width}.png`);
    await page.screenshot({ path: file, fullPage: true });
    shots.push(file);
  }
}

async function main() {
  const populated = await startFixtureWorld();
  try {
    await withBrowser(async (page) => {
      const base = populated.server.url;
      await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'runs-populated');

      await page.goto(`${base}/dashboard/runs/suite-fixture`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'suite-all');

      await page.goto(`${base}/dashboard/runs/suite-fixture?filter=failed`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'suite-failed');

      await page.goto(`${base}/dashboard/runs/suite-fixture?filter=flaky`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'suite-flaky');

      await page.goto(`${base}/dashboard/calls/call-pass?suite=suite-fixture`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'call-passed');

      await page.goto(`${base}/dashboard/calls/drop-1?suite=suite-fixture`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'call-failed');

      await page.goto(`${base}/dashboard/calls/call-judge-error?suite=suite-fixture`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'call-judge-error');

      await page.goto(`${base}/dashboard/calls/missing-call`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'call-missing');

      await page.goto(`${base}/dashboard/live`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'live-idle');

      await page.goto(`${base}/dashboard/scenarios`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'scenarios-populated');

      await page.fill('textarea[name=source]', 'not: valid: yaml: [');
      await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
      await shot(page, 'scenarios-invalid');

      await page.goto(`${base}/dashboard/call-my-agent`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'cma-form');

      await Promise.all([page.waitForNavigation({ timeout: 60_000 }), page.click('button[type=submit]')]);
      await shot(page, 'cma-result');
    });
  } finally {
    await populated.close();
  }

  const empty = await startFixtureWorld({ empty: true });
  try {
    await withBrowser(async (page) => {
      await page.goto(`${empty.server.url}/dashboard`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'runs-empty');
      await page.goto(`${empty.server.url}/dashboard/call-my-agent`, { waitUntil: 'domcontentloaded' });
      await page.click('button[type=submit]');
      await page.waitForTimeout(300);
      await shot(page, 'cma-error');
    });
  } finally {
    await empty.close();
  }

  const auth = await startFixtureWorld({ auth: true, empty: true });
  try {
    await withBrowser(async (page) => {
      const base = auth.server.url;
      await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'login');

      await page.goto(`${base}/login?error=${encodeURIComponent('Sign in failed')}`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'login-error');

      await page.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'signup-first-admin');

      await page.fill('input[name=name]', 'Alek');
      await page.fill('input[name=email]', 'alek@eunlor.local');
      await page.fill('input[name=password]', 'correct-horse-battery');
      await page.click('button[type=submit]');
      await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

      await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
      await shot(page, 'settings');

      await page.fill('input[name=name]', 'ci-token');
      await page.click('form[action="/api/eunlor/tokens"] button[type=submit]');
      await page.waitForURL(/settings/, { timeout: 10_000 });
      await shot(page, 'settings-token');

      await page.selectOption('select[name=mode]', 'closed');
      await page.click('form[action="/api/eunlor/signup-mode"] button[type=submit]');
      await page.waitForTimeout(400);

      const ctx = await page.context().browser()?.newContext({ viewport: { width: 1440, height: 900 } });
      if (ctx) {
        const p2 = await ctx.newPage();
        await p2.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
        for (const width of [1440, 390] as const) {
          await p2.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
          await p2.waitForTimeout(150);
          const file = join(outDir, `signup-closed-${width}.png`);
          await p2.screenshot({ path: file, fullPage: true });
          shots.push(file);
        }
        await p2.goto(`${base}/signup?invite=`, { waitUntil: 'domcontentloaded' });
        for (const width of [1440, 390] as const) {
          await p2.setViewportSize({ width, height: width === 1440 ? 900 : 844 });
          await p2.waitForTimeout(150);
          const file = join(outDir, `invite-required-${width}.png`);
          await p2.screenshot({ path: file, fullPage: true });
          shots.push(file);
        }
        await ctx.close();
      }
    });
  } finally {
    await auth.close();
  }

  writeFileSync(join(outDir, 'index.txt'), shots.join('\n') + '\n');
  console.log(`wrote ${shots.length} screenshots to ${outDir}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
