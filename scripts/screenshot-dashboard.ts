#!/usr/bin/env -S pnpm exec tsx
/**
 * Playwright visual QA for the dashboard. Screenshots every page at 1440 and 390.
 * Usage: pnpm exec tsx scripts/screenshot-dashboard.ts [baseUrl] [outDir]
 */
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const base = process.argv[2] ?? 'http://127.0.0.1:8080';
const outDir = process.argv[3] ?? join(process.cwd(), 'docs/screenshots');
mkdirSync(outDir, { recursive: true });

const chrome = process.env.EUNLOR_CHROME ?? (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/box-chrome');

const routes = [
  { name: 'runs', path: '/dashboard' },
  { name: 'suite', path: '/dashboard' }, // overwritten once we discover a suite href
  { name: 'call', path: '/dashboard' },
  { name: 'live', path: '/dashboard/live' },
  { name: 'scenarios', path: '/dashboard/scenarios' },
  { name: 'call-my-agent', path: '/dashboard/call-my-agent' },
];

const notes: string[] = [];

async function main() {
  const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox'], headless: true });
  const page = await browser.newPage();
  await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
  const hrefs = await page.$$eval('table.grid a', (as) => as.map((a) => (a as HTMLAnchorElement).getAttribute('href') || ''));
  const suite = hrefs.find((h) => h.includes('/dashboard/runs/'));
  const richCall =
    hrefs.find((h) => /\/calls\/local-e2e$/.test(h)) ??
    hrefs.find((h) => /local-e2e/.test(h)) ??
    hrefs.find((h) => h.includes('/dashboard/calls/'));
  if (suite) routes[1] = { name: 'suite', path: suite };
  if (richCall) routes[2] = { name: 'call', path: richCall };


  for (const width of [1440, 390] as const) {
    const height = width === 1440 ? 900 : 800;
    await page.setViewportSize({ width, height });
    for (const route of routes) {
      await page.goto(`${base}${route.path}`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(250);
      const file = join(outDir, `${route.name}-${width}.png`);
      await page.screenshot({ path: file, fullPage: true });
      const issues = await inspect(page, width);
      notes.push(`## ${route.name} @ ${width}\nfile: ${file}\n${issues.join('\n') || '- no automated issues'}\n`);
    }
  }
  await browser.close();
  writeFileSync(join(outDir, 'qa-notes.md'), notes.join('\n'));
  console.log(`wrote ${routes.length * 2} screenshots to ${outDir}`);
}

async function inspect(page: import('playwright-core').Page, width: number): Promise<string[]> {
  return page.evaluate((w) => {
    const out: string[] = [];
    const canvas = getComputedStyle(document.body).backgroundColor;
    if (canvas === 'rgb(255, 255, 255)') out.push('- FAIL: white canvas (expected midnight)');
    const h1 = document.querySelector('h1');
    if (h1) {
      const r = h1.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) out.push('- FAIL: h1 has no box');
      if (r.right > w + 2) out.push(`- FAIL: h1 overflows viewport (${r.right} > ${w})`);
    }
    const stage = document.querySelector('.stage') as HTMLElement | null;
    if (stage && stage.scrollWidth > w + 24) out.push(`- FAIL: stage scrollWidth ${stage.scrollWidth} > ${w}`);
    const pills = [...document.querySelectorAll('.pill')];
    for (const p of pills) {
      const c = getComputedStyle(p).backgroundColor;
      // Primary pills should be pale, not acid lime or indigo.
      if (c === 'rgb(228, 242, 34)') out.push('- WARN: acid lime used as a button fill');
      if (c === 'rgb(99, 102, 241)' || c === 'rgb(94, 106, 210)') out.push('- FAIL: indigo button');
    }
    return out;
  }, width);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
