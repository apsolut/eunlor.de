import { describe, expect, it } from 'vitest';
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { discoverWidget, clearCache, remember, recall, cacheKey } from '../src/web/discover.js';
import { vendorFromHtml } from '../src/web/fingerprints.js';

describe('website adapter', () => {
  it('fingerprints known vendors from HTML', () => {
    expect(vendorFromHtml('<script src="https://cdn.vapi.ai/widget.js"></script>')).toBe('vapi');
    expect(vendorFromHtml('<script src="https://cdn.retellai.com/client.js"></script>')).toBe('retell');
    expect(vendorFromHtml('<elevenlabs-convai agent-id="x"></elevenlabs-convai>')).toBe('elevenlabs');
    expect(vendorFromHtml('<div id="intercom-launcher"></div>')).toBe('intercom');
    expect(vendorFromHtml('<script src="https://js.driftt.com/include.js"></script>')).toBe('drift');
    expect(vendorFromHtml('<html></html>')).toBe('unknown');
  });

  it('falls back to a11y names, including iframe nodes, then a vision stub', () => {
    const a11y = discoverWidget('<html></html>', [
      { name: 'Home' },
      { name: 'Start voice call', selector: '#start-voice', frame: 'iframe[name="widget"]' },
    ]);
    expect(a11y.method).toBe('a11y');
    expect(a11y.selector).toBe('#start-voice');
    expect(a11y.frame).toBe('iframe[name="widget"]');
    const none = discoverWidget('<html></html>', [{ name: 'Settings' }], { allowVision: true });
    expect(none.method).toBe('vision-stub');
  });

  it('caches hints per origin and path', () => {
    clearCache();
    const hint = remember('http://127.0.0.1:9/voice.html?x=1', { vendor: 'vapi', method: 'fingerprint' });
    expect(recall('http://127.0.0.1:9/voice.html#hash')?.vendor).toBe('vapi');
    expect(cacheKey('http://127.0.0.1:9/voice.html?x=1')).toBe('http://127.0.0.1:9/voice.html');
    expect(hint.method).toBe('fingerprint');
    clearCache();
  });

  it('opens the local voice fixture, requests the mic, and opens a peer connection', async () => {
    let playwright: typeof import('playwright-core');
    try {
      playwright = await import('playwright-core');
    } catch {
      return;
    }
    const chrome = process.env.EUNLOR_CHROME ?? (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '');
    if (!chrome) return;

    const root = join(process.cwd(), 'fixtures/widgets');
    const server = createServer((req, res) => {
      const file = req.url === '/' ? '/voice.html' : req.url!.split('?')[0]!;
      const path = join(root, file.replace(/^\//, ''));
      if (!path.startsWith(root) || !existsSync(path)) {
        res.statusCode = 404;
        res.end('missing');
        return;
      }
      const types: Record<string, string> = { '.html': 'text/html', '.wav': 'audio/wav' };
      res.setHeader('content-type', types[extname(path)] ?? 'application/octet-stream');
      res.end(readFileSync(path));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    const url = `http://127.0.0.1:${port}/voice.html`;
    const browser = await playwright.chromium.launch({
      executablePath: chrome,
      args: ['--no-sandbox', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'],
      headless: true,
    });
    try {
      const page = await browser.newPage();
      const { openWebsiteSession, typeIntoChat } = await import('../src/web/session.js');
      const session = await openWebsiteSession({ page, url });
      expect(session.hint.vendor).toBe('vapi');
      expect(session.micRequested).toBe(true);
      expect(session.peerConnections).toBeGreaterThan(0);

      await page.goto(`http://127.0.0.1:${port}/chat.html`);
      const replies = await typeIntoChat(page, 'Book a table for two');
      expect(replies.some((t) => /17:00/.test(t))).toBe(true);
    } finally {
      await browser.close();
      server.close();
    }
  });
});
