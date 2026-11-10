import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, readFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.js';
import { createMockProviders } from '../src/providers/index.js';
import { renderCallBody } from '../src/dashboard/views.js';
import type { CallView } from '../src/dashboard/data.js';
import { twilioSignatureValid, twilioSignatureValidAny, twilioWebhookUrlCandidates, signTwilioRequest } from '../src/auth/twilio-signature.js';
import { isSafeSegment, safeResolve, rateLimit, resetRateLimits, originAllowed, isLoginPath } from '../src/security/http.js';

const prev = { ...process.env };

function restoreEnv() {
  for (const k of Object.keys(process.env)) {
    if (!(k in prev)) delete process.env[k];
  }
  Object.assign(process.env, prev);
}

afterEach(() => {
  restoreEnv();
  resetRateLimits();
});

describe('path safety', () => {
  it('rejects traversal segments and prefix escapes', () => {
    expect(isSafeSegment('inbound.wav')).toBe(true);
    expect(isSafeSegment('01-book-table.yaml')).toBe(true);
    expect(isSafeSegment('../etc/passwd')).toBe(false);
    expect(isSafeSegment('foo/bar')).toBe(false);
    expect(isSafeSegment('..')).toBe(false);
    const root = mkdtempSync(join(tmpdir(), 'eunlor-safe-'));
    expect(safeResolve(root, '..', 'secret')).toBeUndefined();
    expect(safeResolve(root, 'ok.wav')?.startsWith(root)).toBe(true);
    rmSync(root, { recursive: true, force: true });
  });
});

describe('CSRF origin check', () => {
  it('allows only trusted origins', () => {
    expect(originAllowed({ origin: 'http://127.0.0.1:8080', allowed: ['http://127.0.0.1:8080'] })).toBe(true);
    expect(originAllowed({ origin: 'https://evil.example', allowed: ['http://127.0.0.1:8080'] })).toBe(false);
    expect(isLoginPath('/api/auth/sign-in/email')).toBe(true);
    expect(isLoginPath('/dashboard/runs')).toBe(false);
  });
});

describe('login rate limit', () => {
  it('trips after the window max', () => {
    resetRateLimits();
    for (let i = 0; i < 10; i++) {
      expect(rateLimit('login:test', { windowMs: 60_000, max: 10 }).ok).toBe(true);
    }
    expect(rateLimit('login:test', { windowMs: 60_000, max: 10 }).ok).toBe(false);
  });
});

describe('Twilio signatures', () => {
  it('rejects a missing or forged header', () => {
    const token = 'twilio-auth-token';
    const url = 'https://eunlor.example/twiml';
    const params = { CallSid: 'CA1' };
    const sig = signTwilioRequest(token, url, params);
    expect(twilioSignatureValid({ authToken: token, url, params, signature: sig })).toBe(true);
    expect(twilioSignatureValid({ authToken: token, url, params, signature: 'forged' })).toBe(false);
    expect(twilioSignatureValid({ authToken: token, url, params, signature: undefined })).toBe(false);
  });
});

describe('XSS in transcript rendering', () => {
  it('escapes HTML in transcript text and judge reasons', () => {
    const call: CallView = {
      callId: 'xss',
      verdict: 'passed',
      transcript: [
        { t_ms: 200, speaker: 'caller', text: '<script>alert(1)</script>', isFinal: true },
        { t_ms: 400, speaker: 'bot', text: 'Hello <img src=x onerror=alert(1)>', isFinal: true },
      ],
      timeline: [],
      judge: { status: 'ok', pass: true, reason: '<b>safe?</b>', raw: '<script>x</script>' },
    };
    const html = renderCallBody('xss', call);
    expect(html).not.toMatch(/<script>alert/);
    expect(html).not.toMatch(/<img src=x/);
    expect(html).toMatch(/&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    expect(html).toMatch(/&lt;b&gt;safe\?&lt;\/b&gt;/);
  });
});

describe('HTTP security', () => {
  it('blocks path traversal, cross-origin POSTs, and stores only hashed tokens', async () => {
    resetRateLimits();
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-sec-'));
    const runsDir = join(dir, 'runs');
    const scenariosDir = join(dir, 'scenarios');
    const dbPath = join(dir, 'auth.sqlite');
    mkdirSync(runsDir);
    mkdirSync(scenariosDir);
    writeFileSync(join(scenariosDir, '01-book-table.yaml'), 'id: booking\nname: booking\npersona:\n  kind: scripted\n  name: Maya\n  lines: ["Hi"]\ngoal: book\nsuccess: [ok]\npolicies: []\n');
    process.env.AUTH_SECRET = 'test-secret-at-least-32-chars-long!!';
    process.env.EUNLOR_AUTH = 'on';
    process.env.EUNLOR_AUTH_DB = dbPath;
    process.env.SIGNUP_MODE = 'open';
    process.env.TWILIO_AUTH_TOKEN = 'twilio-test-token';
    delete process.env.DATABASE_URL;

    const providers = createMockProviders();
    const server = await startServer({
      host: '127.0.0.1',
      port: 0,
      runsDir,
      scenariosDir,
      sttProvider: providers.stt,
      publicBaseUrl: 'http://127.0.0.1',
    });
    const base = server.url;
    try {
      const twilio = await fetch(`${base}/twiml`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'CallSid=CA1' });
      expect(twilio.status).toBe(401);

      const signup = await fetch(`${base}/api/eunlor/signup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', origin: new URL(base).origin },
        body: JSON.stringify({ name: 'Alek', email: 'sec@eunlor.local', password: 'correct-horse-battery' }),
      });
      expect(signup.status, await signup.clone().text()).toBeLessThan(400);
      let setCookies = signup.headers.getSetCookie?.() ?? [];
      if (!setCookies.length) {
        const signin = await fetch(`${base}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'sec@eunlor.local', password: 'correct-horse-battery' }),
        });
        expect(signin.ok, await signin.clone().text()).toBe(true);
        setCookies = signin.headers.getSetCookie?.() ?? [];
      }
      const cookieHeader = setCookies.map((c) => c.split(';')[0]).join('; ');
      expect(cookieHeader.length).toBeGreaterThan(0);
      expect(setCookies.join('\n')).toMatch(/HttpOnly/i);
      expect(setCookies.join('\n')).toMatch(/SameSite=Lax/i);

      const traversal = await fetch(`${base}/dashboard/media/%2e%2e/inbound.wav`, {
        headers: { cookie: cookieHeader },
        redirect: 'manual',
      });
      expect([400, 404]).toContain(traversal.status);

      const csrf = await fetch(`${base}/dashboard/scenarios`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: 'https://evil.example',
          cookie: cookieHeader,
        },
        body: 'id=01-book-table.yaml&source=id:%20x',
        redirect: 'manual',
      });
      expect(csrf.status).toBe(403);

      const badId = await fetch(`${base}/dashboard/scenarios`, {
        method: 'POST',
        headers: {
          'content-type': 'application/x-www-form-urlencoded',
          origin: new URL(base).origin,
          cookie: cookieHeader,
        },
        body: 'id=../../evil.yaml&source=id:%20x',
        redirect: 'manual',
      });
      expect(badId.status).toBe(400);
      expect(existsSync(join(dir, 'evil.yaml'))).toBe(false);

      const tokenRes = await fetch(`${base}/api/eunlor/tokens`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie: cookieHeader, origin: new URL(base).origin },
        body: JSON.stringify({ name: 'ci' }),
      });
      const tokenBody = (await tokenRes.json()) as { token?: string };
      expect(tokenBody.token).toBeTruthy();
      const raw = tokenBody.token!;
      const dump = walkText(dir);
      expect(dump.includes(raw)).toBe(false);

      resetRateLimits();
      let last = 0;
      for (let i = 0; i < 12; i++) {
        const res = await fetch(`${base}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'nobody@eunlor.local', password: 'wrong-password-value' }),
        });
        last = res.status;
      }
      expect(last).toBe(429);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

function walkText(root: string): string {
  const chunks: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, name.name);
      if (name.isDirectory()) walk(p);
      else {
        try {
          chunks.push(readFileSync(p, 'utf8'));
        } catch {
          /* binary */
        }
      }
    }
  };
  walk(root);
  return chunks.join('\n');
}

describe('twilioWebhookUrlCandidates', () => {
  it('includes https and wss forms, with and without a trailing slash', () => {
    const urls = twilioWebhookUrlCandidates('https://example.test', '/media-stream');
    expect(urls).toContain('https://example.test/media-stream');
    expect(urls).toContain('wss://example.test/media-stream');
    expect(urls).toContain('https://example.test/media-stream/');
    expect(urls).toContain('wss://example.test/media-stream/');
  });

  it('accepts a signature computed over the wss Stream URL', () => {
    const token = 'twilio-test-token';
    const urls = twilioWebhookUrlCandidates('https://example.test', '/media-stream');
    const sig = signTwilioRequest(token, 'wss://example.test/media-stream');
    expect(twilioSignatureValid({ authToken: token, url: 'https://example.test/media-stream', signature: sig })).toBe(false);
    expect(twilioSignatureValidAny({ authToken: token, urls, signature: sig })).toBe(true);
  });
});
