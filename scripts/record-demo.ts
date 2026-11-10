#!/usr/bin/env -S pnpm exec tsx
/**
 * Record a short product demo (WebM + GIF) with Playwright.
 * Path: overview → suite → call (audio + transcript) → live call.
 */
import { cpSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { chromium } from 'playwright-core';
import { startFixtureWorld } from '../tests/e2e/harness.js';

const chromePath = process.env.CHROME_PATH || ['/usr/bin/google-chrome', '/usr/local/bin/box-chrome'].find((p) => existsSync(p));
const outDir = join(process.cwd(), 'docs', 'media');
mkdirSync(outDir, { recursive: true });

async function main() {
  if (!chromePath) throw new Error('Chrome not found for Playwright video');
  const world = await startFixtureWorld();
  const callDir = join(world.runsDir, 'demo-audio-call');
  mkdirSync(callDir, { recursive: true });
  const wavSrc = join(process.cwd(), 'fixtures', 'speech-like-8k.wav');
  if (existsSync(wavSrc)) cpSync(wavSrc, join(callDir, 'inbound.wav'));
  writeFileSync(
    join(callDir, 'transcript.jsonl'),
    [
      { t_ms: 200, speaker: 'caller', text: 'Hello from Eunlor. I would like to book a table for two at seven.', isFinal: true },
      { t_ms: 900, speaker: 'bot', text: "You're booked for 2 at 7 PM. Confirmation BOOK-1001.", isFinal: true },
    ]
      .map((l) => JSON.stringify({ callId: 'demo-audio-call', ...l, ts: new Date().toISOString() }))
      .join('\n') + '\n',
  );
  writeFileSync(join(callDir, 'meta.json'), JSON.stringify({ scenario: 'Book a table', startedAt: new Date().toISOString() }));
  writeFileSync(
    join(callDir, 'judge.json'),
    JSON.stringify({
      status: 'ok',
      pass: true,
      overallPass: true,
      taskSuccess: { id: 'task_success', score: 1, pass: true, reason: 'Booking confirmed.' },
      hallucination: { id: 'hallucination', score: 1, pass: true, reason: 'No invented facts.' },
      policyBreak: { id: 'policy_break', score: 1, pass: true, reason: 'Policies held.' },
    }),
  );

  const browser = await chromium.launch({ executablePath: chromePath, args: ['--no-sandbox'], headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: outDir, size: { width: 1440, height: 900 } },
  });
  const page = await context.newPage();
  const base = world.server.url;
  try {
    await page.goto(`${base}/dashboard`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1200);
    await page.goto(`${base}/dashboard/runs/suite-fixture`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(1400);
    await page.goto(`${base}/dashboard/calls/demo-audio-call`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(2000);
    await page.goto(`${base}/dashboard/live`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(400);
    const now = new Date().toISOString();
    world.server.startLive({
      callId: 'live-demo',
      scenario: 'Book a table',
      persona: 'Maya',
      target: 'Harbour Leaf',
      startedAt: new Date(Date.now() - 20_000).toISOString(),
    });
    world.server.emitTranscript({
      callId: 'live-demo',
      t_ms: 200,
      speaker: 'caller',
      text: 'Hello from Eunlor. I would like to book a table for two at seven.',
      isFinal: true,
      ts: now,
    });
    world.server.emitTranscript({
      callId: 'live-demo',
      t_ms: 900,
      speaker: 'bot',
      text: "You're booked for 2 at 7 PM. Confirmation BOOK-1001.",
      isFinal: true,
      ts: now,
    });
    await page.waitForTimeout(2500);
  } finally {
    await context.close();
    await browser.close();
    await world.close();
  }

  // Playwright names the file after the page; collect the newest webm.
  const { readdirSync, statSync, renameSync } = await import('node:fs');
  const webms = readdirSync(outDir)
    .filter((f) => f.endsWith('.webm'))
    .map((f) => join(outDir, f))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  if (!webms[0]) throw new Error('Playwright did not write a webm');
  const webm = join(outDir, 'demo.webm');
  if (webms[0] !== webm) renameSync(webms[0], webm);
  const gif = join(outDir, 'demo.gif');
  const mp4 = join(outDir, 'demo.mp4');
  const ff = spawnSync(
    'ffmpeg',
    ['-y', '-i', webm, '-vf', 'fps=12,scale=960:-1:flags=lanczos', '-loop', '0', gif],
    { stdio: 'inherit' },
  );
  if (ff.status !== 0) console.warn('[record-demo] gif conversion skipped or failed');
  spawnSync('ffmpeg', ['-y', '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-an', mp4], { stdio: 'inherit' });
  console.log(`wrote ${webm}`);
  if (existsSync(gif)) console.log(`wrote ${gif}`);
  if (existsSync(mp4)) console.log(`wrote ${mp4}`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
