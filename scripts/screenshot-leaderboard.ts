import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { chromium } from 'playwright-core';

const file = join(process.cwd(), 'docs/leaderboard/index.html');
const outDir = join(process.cwd(), 'docs/screenshots/matrix');
mkdirSync(outDir, { recursive: true });

const server = createServer((req, res) => {
  const html = readFileSync(file);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end(html);
});
await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as { port: number }).port;
const chrome = process.env.EUNLOR_CHROME || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/box-chrome');
const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
for (const [width, height, name] of [[1440, 900, 'leaderboard-1440'], [390, 844, 'leaderboard-390']] as const) {
  await page.setViewportSize({ width, height });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(300);
  const dest = join(outDir, `${name}.png`);
  await page.screenshot({ path: dest, fullPage: true });
  console.log('wrote', dest);
}
await browser.close();
server.close();
