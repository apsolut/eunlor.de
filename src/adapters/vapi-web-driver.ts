/**
 * Headless Chrome (Playwright) driver for a VAPI web call. The page runs the
 * official @vapi-ai/web SDK (Daily WebRTC); persona audio goes in through a
 * WebAudio MediaStream standing in for the microphone, and the agent's audio
 * is tapped from the SDK's <audio> element and streamed back as 16 kHz PCM.
 */
import { createServer, type Server } from 'node:http';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { repoPath } from '../local/paths.js';
import { redactVapiSecrets } from './vapi-web-config.js';

export interface VapiPageEvent {
  type: string;
  at: number;
  data?: unknown;
}

export interface VapiDriver {
  launch(handlers: {
    onFrame(pcm: Int16Array, sampleRate: number, atMs: number): void;
    onEvent(event: VapiPageEvent): void;
  }): Promise<void>;
  start(opts: { publicKey: string; assistantId: string; maxSeconds: number }): Promise<{ callId?: string }>;
  /** Resolves with Date.now() when the last sample has played. */
  play(pcm: Int16Array, sampleRate: number): Promise<number>;
  stop(): Promise<void>;
  close(): Promise<void>;
}

const ENTRY = repoPath('tools', 'vapi-web', 'entry.js');
const HTML = repoPath('tools', 'vapi-web', 'index.html');
const BUNDLE = repoPath('tools', 'vapi-web', 'dist', 'bundle.js');

/** Build tools/vapi-web/dist/bundle.js when missing or older than the entry or the SDK. */
export async function ensureVapiBundle(): Promise<string> {
  const sdk = repoPath('node_modules', '@vapi-ai', 'web', 'package.json');
  const stale =
    !existsSync(BUNDLE) ||
    statSync(BUNDLE).mtimeMs < statSync(ENTRY).mtimeMs ||
    (existsSync(sdk) && statSync(BUNDLE).mtimeMs < statSync(sdk).mtimeMs);
  if (!stale) return BUNDLE;
  let esbuild: typeof import('esbuild');
  try {
    esbuild = await import('esbuild');
  } catch {
    throw new Error('esbuild is required to bundle the VAPI web driver. Run pnpm install (dev dependencies).');
  }
  mkdirSync(dirname(BUNDLE), { recursive: true });
  await esbuild.build({
    entryPoints: [ENTRY],
    bundle: true,
    format: 'iife',
    platform: 'browser',
    target: 'chrome120',
    outfile: BUNDLE,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"', global: 'globalThis' },
  });
  return BUNDLE;
}

export function findChrome(env: NodeJS.ProcessEnv = process.env): string | undefined {
  const candidates = [
    env.EUNLOR_CHROME_PATH,
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find((c) => c && existsSync(c));
}

export class PlaywrightVapiDriver implements VapiDriver {
  private server?: Server;
  private browser?: import('playwright-core').Browser;
  private page?: import('playwright-core').Page;
  private secrets: string[] = [];
  private onSignal?: () => void;

  async launch(handlers: {
    onFrame(pcm: Int16Array, sampleRate: number, atMs: number): void;
    onEvent(event: VapiPageEvent): void;
  }): Promise<void> {
    const bundle = await ensureVapiBundle();
    let pw: typeof import('playwright-core');
    try {
      pw = await import('playwright-core');
    } catch {
      throw new Error('playwright-core is required for the VAPI web target. Run pnpm install (dev dependencies).');
    }
    const executablePath = findChrome();
    if (!executablePath) throw new Error('Chrome or Chromium was not found. Set EUNLOR_CHROME_PATH.');

    const html = readFileSync(HTML);
    const js = readFileSync(bundle);
    this.server = createServer((req, res) => {
      if (req.url === '/bundle.js') {
        res.writeHead(200, { 'content-type': 'text/javascript' }).end(js);
      } else {
        res.writeHead(200, { 'content-type': 'text/html' }).end(html);
      }
    });
    await new Promise<void>((resolve) => this.server!.listen(0, '127.0.0.1', resolve));
    const addr = this.server.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    // A killed run must not leave a billed call open: close the browser on exit.
    this.onSignal = () => {
      void this.browser?.close().finally(() => process.exit(130));
    };
    process.once('SIGINT', this.onSignal);
    process.once('SIGTERM', this.onSignal);

    this.browser = await pw.chromium.launch({
      executablePath,
      headless: true,
      args: [
        '--autoplay-policy=no-user-gesture-required',
        '--use-fake-ui-for-media-stream',
        '--mute-audio',
        '--no-sandbox',
        '--disable-dev-shm-usage',
      ],
    });
    const context = await this.browser.newContext({ permissions: ['microphone'] });
    const page = await context.newPage();
    this.page = page;
    await page.exposeFunction('__eunlorFrame', (b64: string, atMs: number) => {
      const buf = Buffer.from(b64, 'base64');
      const pcm = new Int16Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
      handlers.onFrame(pcm, 16_000, atMs);
    });
    await page.exposeFunction('__eunlorEvent', (json: string) => {
      try {
        handlers.onEvent(JSON.parse(json) as VapiPageEvent);
      } catch {
        /* ignore malformed */
      }
    });
    page.on('pageerror', (err) => {
      handlers.onEvent({ type: 'error', at: Date.now(), data: { message: redactVapiSecrets(err.message, this.secrets) } });
    });
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'load' });
    await page.waitForFunction('typeof window.eunlor === "object"', undefined, { timeout: 10_000 });
  }

  async start(opts: { publicKey: string; assistantId: string; maxSeconds: number }): Promise<{ callId?: string }> {
    this.secrets = [opts.publicKey];
    const page = this.requirePage();
    try {
      return (await page.evaluate((o) => (globalThis as unknown as { eunlor: { start(o: unknown): Promise<{ callId?: string }> } }).eunlor.start(o), {
        publicKey: opts.publicKey,
        assistantId: opts.assistantId,
        maxSeconds: opts.maxSeconds,
      })) as { callId?: string };
    } catch (err) {
      throw new Error(redactVapiSecrets(err instanceof Error ? err.message : String(err), this.secrets));
    }
  }

  async play(pcm: Int16Array, sampleRate: number): Promise<number> {
    const b64 = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength).toString('base64');
    return this.requirePage().evaluate(
      ([data, sr]) => (globalThis as unknown as { eunlor: { play(d: string, s: number): Promise<number> } }).eunlor.play(data as string, sr as number),
      [b64, sampleRate] as const,
    );
  }

  async stop(): Promise<void> {
    await this.page?.evaluate(() => (globalThis as unknown as { eunlor: { stop(): Promise<void> } }).eunlor.stop()).catch(() => undefined);
  }

  async close(): Promise<void> {
    if (this.onSignal) {
      process.off('SIGINT', this.onSignal);
      process.off('SIGTERM', this.onSignal);
      this.onSignal = undefined;
    }
    await this.stop();
    await this.browser?.close().catch(() => undefined);
    this.browser = undefined;
    this.page = undefined;
    await new Promise<void>((resolve) => (this.server ? this.server.close(() => resolve()) : resolve()));
    this.server = undefined;
  }

  /** Page screenshot for debugging. Contains no secrets (the key never reaches the DOM). */
  async screenshot(path: string): Promise<void> {
    await this.page?.screenshot({ path });
  }

  private requirePage(): import('playwright-core').Page {
    if (!this.page) throw new Error('vapi: driver is not launched');
    return this.page;
  }
}

