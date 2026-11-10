/** Structural Playwright page — keeps playwright-core a dev-only test/QA dependency. */
export interface WebsitePage {
  goto(url: string, opts?: { waitUntil?: string }): Promise<unknown>;
  content(): Promise<string>;
  addInitScript(script: string | ((...args: never[]) => unknown) | { content: string }, arg?: unknown): Promise<void>;
  evaluate<T>(fn: ((...args: never[]) => T | Promise<T>) | string): Promise<T>;
  locator(selector: string): LocatorLike;
  getByRole(role: string, opts?: { name?: string | RegExp }): LocatorLike;
  frames(): FrameLike[];
  mainFrame(): FrameLike;
  frameLocator(selector: string): { locator(selector: string): LocatorLike };
  waitForTimeout(ms: number): Promise<void>;
}

export interface LocatorLike {
  first(): LocatorLike;
  count(): Promise<number>;
  click(opts?: { timeout?: number }): Promise<void>;
  fill(text: string): Promise<void>;
  press(key: string): Promise<void>;
  allTextContents(): Promise<string[]>;
}

export interface FrameLike {
  name(): string;
  evaluate<T>(fn: ((...args: never[]) => T | Promise<T>) | string): Promise<T>;
}

import { discoverWidget, recall, remember, type WidgetHint, type DomNodeHint } from './discover.js';

export interface WebsiteSessionOptions {
  page: WebsitePage;
  url: string;
  /** 16 kHz PCM16 WAV fed into getUserMedia. */
  micWavUrl?: string;
}

/**
 * Drive a voice/chat widget on a page the operator already hosts or that we
 * fixture locally. Never used against third-party production sites in tests.
 */
export async function openWebsiteSession(opts: WebsiteSessionOptions): Promise<{
  hint: WidgetHint;
  micRequested: boolean;
  peerConnections: number;
}> {
  const cached = recall(opts.url);
  await installHooks(opts.page, opts.micWavUrl);
  await opts.page.goto(opts.url, { waitUntil: 'domcontentloaded' });
  const html = await opts.page.content();
  const nodes = await collectNodes(opts.page);
  const hint = cached ?? remember(opts.url, discoverWidget(html, nodes));
  if (hint.selector) {
    const loc = hint.frame
      ? opts.page.frameLocator(hint.frame).locator(hint.selector).first()
      : opts.page.locator(hint.selector).first();
    if (await loc.count()) await loc.click({ timeout: 5_000 }).catch(() => undefined);
  } else if (hint.name) {
    await opts.page.getByRole('button', { name: hint.name }).first().click({ timeout: 5_000 }).catch(() => undefined);
  }
  const started = Date.now();
  let state = { micRequested: false, peerConnections: 0 };
  while (Date.now() - started < 2000) {
    state = (await opts.page.evaluate(
      `({ micRequested: Boolean(window.__eunlorMic), peerConnections: window.__eunlorPc || 0 })` as unknown as () => {
        micRequested: boolean;
        peerConnections: number;
      },
    )) as unknown as { micRequested: boolean; peerConnections: number };
    if (state.micRequested && state.peerConnections > 0) break;
    await opts.page.waitForTimeout(50);
  }
  return { hint, ...state };
}

const COLLECT_NODES = `(() => [...document.querySelectorAll('button, [role="button"], a')].map((el, i) => ({
  name: (el.getAttribute('aria-label') || el.textContent || '').trim(),
  selector: el.id ? ('#' + el.id) : (el.tagName.toLowerCase() + ':nth-of-type(' + (i + 1) + ')'),
})))()`;

async function collectNodes(page: WebsitePage): Promise<DomNodeHint[]> {
  const top = (await page.evaluate(COLLECT_NODES as unknown as () => DomNodeHint[])) as unknown as DomNodeHint[];
  const framed: DomNodeHint[] = [];
  for (const frame of page.frames()) {
    if (frame === page.mainFrame()) continue;
    const nodes = await frame
      .evaluate(COLLECT_NODES as unknown as () => DomNodeHint[])
      .then((n) => n as unknown as DomNodeHint[])
      .catch(() => [] as DomNodeHint[]);
    const name = frame.name();
    for (const n of nodes) framed.push({ ...n, frame: name ? `iframe[name="${name}"]` : 'iframe' });
  }
  return [...top, ...framed];
}

async function installHooks(page: WebsitePage, micWavUrl?: string): Promise<void> {
  const wav = micWavUrl ?? '';
  const script = `(() => {
    window.__eunlorMic = false;
    window.__eunlorPc = 0;
    const NativePC = window.RTCPeerConnection;
    if (NativePC) {
      const Wrapped = function () {
        window.__eunlorPc = (window.__eunlorPc || 0) + 1;
        return new NativePC(...arguments);
      };
      Wrapped.prototype = NativePC.prototype;
      Object.defineProperty(window, 'RTCPeerConnection', { configurable: true, writable: true, value: Wrapped });
    }
    const media = navigator.mediaDevices;
    if (!media) return;
    const original = media.getUserMedia.bind(media);
    const wavUrl = ${JSON.stringify(wav)};
    media.getUserMedia = async (constraints) => {
      window.__eunlorMic = true;
      if (wavUrl && constraints && constraints.audio) {
        const ctx = new AudioContext();
        const res = await fetch(wavUrl);
        const buf = await ctx.decodeAudioData(await res.arrayBuffer());
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const dest = ctx.createMediaStreamDestination();
        src.connect(dest);
        src.loop = true;
        src.start();
        return dest.stream;
      }
      return original(constraints);
    };
  })()`;
  await page.addInitScript({ content: script });
}

export async function typeIntoChat(page: WebsitePage, text: string): Promise<string[]> {
  const input = page.locator('textarea, input[type="text"], [contenteditable="true"]').first();
  await input.fill(text);
  const send = page.getByRole('button', { name: /send|submit/i }).first();
  if (await send.count()) await send.click();
  else await input.press('Enter');
  await page.waitForTimeout(50);
  return page.locator('[data-role="bot"], .bot, [data-speaker="bot"]').allTextContents();
}

export async function tapAudioElements(page: WebsitePage): Promise<string[]> {
  return page.evaluate(
    `([...document.querySelectorAll('audio')].map((a) => a.src).filter(Boolean))` as unknown as () => string[],
  ) as unknown as Promise<string[]>;
}
