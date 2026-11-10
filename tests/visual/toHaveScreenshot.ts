import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from 'playwright-core';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const dir = join(process.cwd(), 'tests/visual/__screenshots__');
const maxDiffPixelRatio = 0.02;

function updating(): boolean {
  return process.env.EUNLOR_UPDATE_SNAPSHOTS === '1' || process.argv.includes('--update-snapshots');
}

/**
 * Playwright-style `toHaveScreenshot` for the Vitest + playwright-core runner.
 * Baselines live in tests/visual/__screenshots__/. Update with `pnpm test:visual:update`.
 */
export async function toHaveScreenshot(page: Page, name: string): Promise<void> {
  const buf = Buffer.from(await page.screenshot({ fullPage: true, animations: 'disabled' }));
  mkdirSync(dir, { recursive: true });
  const dest = join(dir, name);
  if (updating()) {
    writeFileSync(dest, buf);
    return;
  }
  if (!existsSync(dest)) {
    writeFileSync(join(dir, name.replace(/\.png$/, '.actual.png')), buf);
    throw new Error(`missing baseline ${name}; run pnpm test:visual:update to write tests/visual/__screenshots__`);
  }
  const got = PNG.sync.read(buf);
  const want = PNG.sync.read(readFileSync(dest));
  if (want.width !== got.width || want.height !== got.height) {
    writeFileSync(join(dir, name.replace(/\.png$/, '.actual.png')), buf);
    throw new Error(
      `screenshot ${name} size ${got.width}x${got.height} != baseline ${want.width}x${want.height}. Re-run pnpm test:visual:update if this is intentional.`,
    );
  }
  const diff = new PNG({ width: got.width, height: got.height });
  const pixels = pixelmatch(got.data, want.data, diff.data, got.width, got.height, { threshold: 0.1 });
  const ratio = pixels / (got.width * got.height);
  if (ratio > maxDiffPixelRatio) {
    writeFileSync(join(dir, name.replace(/\.png$/, '.diff.png')), PNG.sync.write(diff));
    writeFileSync(join(dir, name.replace(/\.png$/, '.actual.png')), buf);
    throw new Error(
      `toHaveScreenshot(${name}) differed by ${(ratio * 100).toFixed(2)}% of pixels (limit ${maxDiffPixelRatio * 100}%)`,
    );
  }
}
