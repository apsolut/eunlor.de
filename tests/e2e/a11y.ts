import type { Page } from 'playwright-core';
import axe from 'axe-core';

export interface AxeViolation {
  id: string;
  impact: string | null;
  description: string;
  nodes: number;
}

export async function runAxe(page: Page): Promise<AxeViolation[]> {
  await page.addScriptTag({ content: axe.source });
  const violations = await page.evaluate(async () => {
    const result = await (
      window as unknown as {
        axe: { run: (opts: unknown) => Promise<{ violations: { id: string; impact: string | null; description: string; nodes: unknown[] }[] }> };
      }
    ).axe.run({
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa'] },
    });
    return result.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      description: v.description,
      nodes: v.nodes.length,
    }));
  });
  return violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
}

export async function expectNoSeriousAxe(page: Page, label: string): Promise<void> {
  const serious = await runAxe(page);
  if (serious.length) {
    const detail = serious.map((v) => `${v.id} (${v.impact}) x${v.nodes}: ${v.description}`).join('\n');
    throw new Error(`axe serious/critical on ${label}:\n${detail}`);
  }
}

export async function assertTapTargets(page: Page): Promise<void> {
  const small = await page.evaluate(() => {
    const sel = 'a, button, .pill, .nav a, summary, select, input, textarea';
    const bad: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>(sel))) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.height < 44 - 0.5 || (el.tagName !== 'TEXTAREA' && r.width < 24)) {
        bad.push(`${el.tagName.toLowerCase()}.${el.className} ${Math.round(r.width)}x${Math.round(r.height)} "${(el.textContent ?? '').trim().slice(0, 40)}"`);
      }
    }
    return bad;
  });
  if (small.length) throw new Error(`tap targets under 44px:\n${small.join('\n')}`);
}

export async function assertNoHorizontalPageScroll(page: Page, label: string): Promise<void> {
  const result = await page.evaluate(() => {
    const viewport = window.innerWidth;
    const html = document.documentElement.scrollWidth;
    const body = document.body.scrollWidth;
    const nav = document.querySelector<HTMLElement>('.nav');
    return {
      viewport,
      html,
      body,
      navScrollWidth: nav?.scrollWidth ?? 0,
      navClientWidth: nav?.clientWidth ?? 0,
    };
  });
  const pageWidth = Math.max(result.html, result.body);
  if (pageWidth > result.viewport + 1) {
    throw new Error(
      `horizontal page scroll on ${label}: document.scrollWidth=${pageWidth} viewport=${result.viewport}` +
        (result.navScrollWidth ? ` (nav scrollWidth=${result.navScrollWidth} clientWidth=${result.navClientWidth})` : ''),
    );
  }
}
