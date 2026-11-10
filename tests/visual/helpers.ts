import type { Page } from 'playwright-core';
import { FIXTURE_NOW } from '../e2e/harness.js';

const STABLE_CSS = `
:root {
  --font: Arial, Helvetica, sans-serif !important;
  --mono: "Courier New", Courier, monospace !important;
}
html, body, button, input, textarea, select {
  caret-color: transparent !important;
}
*, *::before, *::after {
  animation: none !important;
  transition: none !important;
  caret-color: transparent !important;
}
`;

export async function freezePage(page: Page): Promise<void> {
  await page.addInitScript((now: number) => {
    const RealDate = Date;
    const FakeDate = function (this: unknown, ...args: never[]) {
      if (args.length === 0) return new RealDate(now);
      return new (RealDate as unknown as new (...a: never[]) => Date)(...args);
    } as unknown as DateConstructor;
    FakeDate.now = () => now;
    FakeDate.parse = RealDate.parse;
    FakeDate.UTC = RealDate.UTC;
    FakeDate.prototype = RealDate.prototype;
    Date = FakeDate;
  }, FIXTURE_NOW);
  await page.route('https://fonts.googleapis.com/**', (route) => route.abort());
  await page.route('https://fonts.gstatic.com/**', (route) => route.abort());
}

export async function stabilizePage(page: Page, opts: { maskClock?: boolean } = {}): Promise<void> {
  await page.addStyleTag({ content: STABLE_CSS });
  await page.evaluate(() => document.fonts?.ready ?? Promise.resolve());
  const maskClock = Boolean(opts.maskClock);
  await page.evaluate((clock) => {
    const mask = 'eunlor_pat_visual_fixture';
    for (const el of Array.from(document.querySelectorAll<HTMLElement>('.secret, .auth-secret .secret, code.secret'))) {
      el.textContent = mask;
    }
    const walk = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE && node.textContent) {
        let next = node.textContent
          .replace(/suite-[0-9A-Za-z._:-]+/g, 'suite-visual-fixture')
          .replace(/\beunlor_[A-Za-z0-9_-]{8,}/g, mask);
        if (clock) next = next.replace(/\b\d{1,2} [A-Z][a-z]{2}, \d{2}:\d{2}\b/g, '10 Nov, 03:00');
        node.textContent = next;
      }
      for (const child of Array.from(node.childNodes)) walk(child);
    };
    walk(document.body);
  }, maskClock);
}

export const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
] as const;
