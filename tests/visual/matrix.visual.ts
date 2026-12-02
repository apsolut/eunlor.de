import { writeFileSync } from 'node:fs';
import type { Browser, Page } from 'playwright-core';
import { describe, it } from 'vitest';
import { buildLeaderboard, collectReports, renderLeaderboardHtml } from '../../src/report/leaderboard.js';
import { assertNoHorizontalPageScroll, assertPanelPadding } from '../e2e/a11y.js';
import { FIXTURE_NOW, startFixtureWorld } from '../e2e/harness.js';
import { VIEWPORTS, freezePage, stabilizePage } from './helpers.js';
import { toHaveScreenshot } from './toHaveScreenshot.js';

async function capture(page: Page, name: string, opts: { maskClock?: boolean } = {}) {
  await stabilizePage(page, opts);
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(80);
    await assertPanelPadding(page, `${name}-${vp.width}`);
    if (vp.width === 390) await assertNoHorizontalPageScroll(page, `${name}-390`);
    await toHaveScreenshot(page, `${name}-${vp.width}.png`);
  }
}

describe('visual regression', () => {
  it('captures every matrix state at 1440 and 390', async () => {
    const { withBrowser } = await import('../e2e/harness.js');
    await withBrowser(async (page: Page, browser: Browser) => {
    await freezePage(page);
  const populated = await startFixtureWorld();
  try {
    const base = populated.server.url;
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'overview');

    await page.goto(`${base}/dashboard/runs`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'runs-populated');

    await page.goto(`${base}/dashboard/runs/suite-fixture`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'suite-all');

    await page.goto(`${base}/dashboard/runs/suite-fixture?filter=failed`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'suite-failed');

    await page.goto(`${base}/dashboard/runs/suite-fixture?filter=flaky`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'suite-flaky');

    await page.goto(`${base}/dashboard/runs/suite-clean?filter=failed`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'suite-empty-filter');

    await page.goto(`${base}/dashboard/calls/call-pass?suite=suite-fixture`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'call-passed');

    await page.goto(`${base}/dashboard/calls/drop-1?suite=suite-fixture`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'call-failed');

    await page.goto(`${base}/dashboard/calls/call-judge-error?suite=suite-fixture`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'call-judge-error');

    await page.goto(`${base}/dashboard/calls/missing-call`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'call-missing');

    await page.goto(`${base}/dashboard/live`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(200);
    await capture(page, 'live-idle');

    const now = new Date(FIXTURE_NOW).toISOString();
    populated.server.startLive({
      callId: 'live-demo',
      scenario: 'Book a table',
      persona: 'Maya',
      target: 'mock (Harbour Leaf)',
      startedAt: new Date(FIXTURE_NOW - 87_000).toISOString(),
    });
    populated.server.emitTranscript({
      callId: 'live-demo',
      t_ms: 200,
      speaker: 'caller',
      text: 'Hello from Eunlor. I would like to book a table for two at seven.',
      isFinal: true,
      ts: now,
    });
    populated.server.emitTranscript({
      callId: 'live-demo',
      t_ms: 900,
      speaker: 'bot',
      text: "You're booked for 2 at 7 PM. Confirmation BOOK-1001.",
      isFinal: true,
      ts: now,
    });
    populated.server.emitTranscript({
      callId: 'live-demo',
      t_ms: 3200,
      speaker: 'caller',
      text: 'Can you email that confirmation as well?',
      isFinal: true,
      ts: now,
    });
    populated.server.emitTranscript({
      callId: 'live-demo',
      t_ms: 4000,
      speaker: 'bot',
      text: 'I can send that to…',
      isFinal: false,
      ts: now,
    });
    await page.waitForFunction(() => (document.getElementById('live-chat')?.textContent ?? '').includes('send that'), {
      timeout: 8_000,
    });
    await capture(page, 'live-in-progress');

    populated.server.emitTranscript({
      callId: 'live-demo',
      t_ms: 4100,
      speaker: 'bot',
      text: 'I can send that to the email on the reservation.',
      isFinal: true,
      ts: now,
    });
    await page.waitForFunction(
      () => (document.getElementById('live-chat')?.textContent ?? '').includes('email on the reservation'),
      { timeout: 8_000 },
    );
    populated.server.endLive({
      reportHref: '/dashboard/calls/call-pass?suite=suite-fixture',
      judge: {
        status: 'ok',
        overallPass: true,
        taskSuccess: 'Booking confirmed.',
        hallucination: 'No invented facts.',
        policyBreak: 'Policies held.',
      },
    });
    await page.waitForFunction(() => (document.body.innerText ?? '').includes('Open call report'), { timeout: 8_000 });
    await capture(page, 'live-ended');

    await page.evaluate(() => {
      (window as unknown as { __liveShowError?: () => void }).__liveShowError?.();
    });
    await page.waitForFunction(() => (document.getElementById('live-status')?.textContent ?? '').includes('Disconnected'), {
      timeout: 5_000,
    });
    await capture(page, 'live-error');

    await page.goto(`${base}/dashboard/call-my-agent`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'cma-form');

    await Promise.all([page.waitForNavigation({ timeout: 60_000 }), page.click('button[type=submit]')]);
    await capture(page, 'cma-result', { maskClock: true });

    await page.goto(`${base}/dashboard/run-suite`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'run-suite');

    await page.goto(`${base}/dashboard/setup`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'setup');

    await page.goto(`${base}/dashboard/scenarios`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'scenarios-populated');

    await page.fill('textarea[name=source]', 'not: valid: yaml: [');
    await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
    await capture(page, 'scenarios-invalid');

    const board = buildLeaderboard(collectReports([populated.runsDir]), new Date(FIXTURE_NOW).toISOString());
    writeFileSync(`${populated.root}/leaderboard.html`, renderLeaderboardHtml(board, { cwd: populated.root }));
    await page.goto(`file://${populated.root}/leaderboard.html`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'leaderboard');
  } finally {
    await populated.close();
  }

  const empty = await startFixtureWorld({ empty: true });
  try {
    await page.goto(`${empty.server.url}/dashboard`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'overview-empty');
    await page.goto(`${empty.server.url}/dashboard/runs`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'runs-empty');
  } finally {
    await empty.close();
  }

  const noScenario = await startFixtureWorld({ empty: true, noScenarios: true });
  try {
    await page.goto(`${noScenario.server.url}/dashboard/call-my-agent`, { waitUntil: 'domcontentloaded' });
    await Promise.all([page.waitForNavigation(), page.click('button[type=submit]')]);
    await capture(page, 'cma-error');
  } finally {
    await noScenario.close();
  }

  const mockMode = await startFixtureWorld({ mock: true });
  try {
    await page.goto(`${mockMode.server.url}/dashboard/call-my-agent`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'cma-mock-mode');
  } finally {
    await mockMode.close();
  }

  const auth = await startFixtureWorld({ auth: true, empty: true });
  try {
    const base = auth.server.url;
    await page.goto(`${base}/login`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'login');

    await page.goto(`${base}/login?error=${encodeURIComponent('Sign in failed')}`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'login-error');

    await page.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'signup-first-admin');

    await page.fill('input[name=name]', 'Alek');
    await page.fill('input[name=email]', 'alek@eunlor.local');
    await page.fill('input[name=password]', 'correct-horse-battery');
    await page.click('button[type=submit]');
    await page.waitForURL(/\/dashboard/, { timeout: 15_000 });

    await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
    await capture(page, 'settings');

    await page.fill('input[name=name]', 'ci-token');
    await page.click('form[action="/api/eunlor/tokens"] button[type=submit]');
    await page.waitForURL(/settings/, { timeout: 10_000 });
    await page.waitForSelector('.auth-secret, h1');
    await capture(page, 'settings-token');

    await page.waitForSelector('form[action="/api/eunlor/invites"]');
    await page.click('form[action="/api/eunlor/invites"] button[type=submit]');
    await page.waitForURL(/invite=/, { timeout: 10_000 });
    const inviteLink = await page.locator('.auth-secret .secret').first().textContent();
    if (!inviteLink) throw new Error('expected invite link on settings');
    const inviteUrl = inviteLink.trim().startsWith('http') ? inviteLink.trim() : `${base}${inviteLink.trim()}`;

    const redeem = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const redeemPage = await redeem.newPage();
    await freezePage(redeemPage);
    await redeemPage.goto(inviteUrl, { waitUntil: 'domcontentloaded' });
    await capture(redeemPage, 'invite-redeem');
    await redeem.close();

    await page.waitForSelector('select[name=mode]', { timeout: 10_000 });
    await page.selectOption('select[name=mode]', 'closed');
    await page.click('form[action="/api/eunlor/signup-mode"] button[type=submit]');
    await page.waitForTimeout(400);

    const closed = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const closedPage = await closed.newPage();
    await freezePage(closedPage);
    await closedPage.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
    await capture(closedPage, 'signup-closed');
    await closed.close();

    await page.goto(`${base}/dashboard/settings`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('select[name=mode]', { timeout: 10_000 });
    await page.selectOption('select[name=mode]', 'invite');
    await page.click('form[action="/api/eunlor/signup-mode"] button[type=submit]');
    await page.waitForTimeout(400);

    const required = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const requiredPage = await required.newPage();
    await freezePage(requiredPage);
    await requiredPage.goto(`${base}/signup`, { waitUntil: 'domcontentloaded' });
    await capture(requiredPage, 'invite-required');
    await required.close();
  } finally {
    await auth.close();
  }
    });
  }, 180_000);
});
