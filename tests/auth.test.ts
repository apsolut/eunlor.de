import { describe, expect, it, afterEach } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.js';
import { createMockProviders } from '../src/providers/index.js';
import { assertAuthBind, authEnabled, defaultApiUrl, effectiveSignupMode, ensureForwardedFor, isLoopbackHost, listenErrorMessage, normalizeSocketIp, parseSignupMode, resolvePublicBaseUrl, trustedOrigins } from '../src/auth/policy.js';
import { signupPageTitle } from '../src/auth/pages.js';
import { twilioSignatureValid, signTwilioRequest } from '../src/auth/twilio-signature.js';

const prev = { ...process.env };

function restoreEnv() {
  for (const k of Object.keys(process.env)) {
    if (!(k in prev)) delete process.env[k];
  }
  Object.assign(process.env, prev);
}

afterEach(() => {
  restoreEnv();
});

describe('auth policy', () => {
  it('allows no-login only on loopback and refuses a public bind', () => {
    expect(isLoopbackHost('127.0.0.1')).toBe(true);
    expect(isLoopbackHost('localhost')).toBe(true);
    expect(isLoopbackHost('0.0.0.0')).toBe(false);
    expect(isLoopbackHost('10.0.0.4')).toBe(false);
    delete process.env.AUTH_SECRET;
    delete process.env.EUNLOR_AUTH;
    expect(authEnabled()).toBe(false);
    expect(() => assertAuthBind('127.0.0.1')).not.toThrow();
    expect(() => assertAuthBind('0.0.0.0')).toThrow(/loopback/i);
    expect(() => assertAuthBind('10.0.0.4')).toThrow(/Refusing to start/);
    process.env.EUNLOR_AUTH = 'on';
    expect(() => assertAuthBind('0.0.0.0')).toThrow(/AUTH_SECRET/);
    process.env.AUTH_SECRET = 'test-secret-at-least-32-chars-long!!';
    expect(() => assertAuthBind('0.0.0.0')).not.toThrow();
    expect(parseSignupMode('open')).toBe('open');
    expect(() => parseSignupMode('weird')).toThrow(/SIGNUP_MODE/);
  });
});

describe('Twilio signature', () => {
  it('accepts a valid HMAC and rejects a bad one', () => {
    const token = 'twilio-auth-token';
    const url = 'https://eunlor.example/twiml?callId=abc';
    const params = { CallSid: 'CA123', CallStatus: 'ringing' };
    const sig = signTwilioRequest(token, url, params);
    expect(twilioSignatureValid({ authToken: token, url, params, signature: sig })).toBe(true);
    expect(twilioSignatureValid({ authToken: token, url, params, signature: 'aaaa' })).toBe(false);
    expect(twilioSignatureValid({ authToken: token, url, params, signature: undefined })).toBe(false);
  });
});

describe('auth HTTP', () => {
  it('returns 401 for unauthenticated API and dashboard JSON, serves login, then allows a session and a PAT upload', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-auth-'));
    const runsDir = join(dir, 'runs');
    const dbPath = join(dir, 'auth.sqlite');
    process.env.AUTH_SECRET = 'test-secret-at-least-32-chars-long!!';
    process.env.EUNLOR_AUTH = 'on';
    process.env.EUNLOR_AUTH_DB = dbPath;
    process.env.SIGNUP_MODE = 'invite';
    delete process.env.DATABASE_URL;
    delete process.env.TWILIO_AUTH_TOKEN;

    const providers = createMockProviders();
    const server = await startServer({
      host: '127.0.0.1',
      port: 0,
      runsDir,
      sttProvider: providers.stt,
      publicBaseUrl: 'http://127.0.0.1',
    });
    const base = server.url;
    try {
      const unauth = await fetch(`${base}/api/runs`, {
        method: 'POST',
        redirect: 'manual',
        headers: { accept: 'application/json', 'content-type': 'application/json' },
        body: '{}',
      });
      expect(unauth.status).toBe(401);

      const unauthHtml = await fetch(`${base}/dashboard`, { redirect: 'manual' });
      expect([302, 303]).toContain(unauthHtml.status);
      expect(unauthHtml.headers.get('location') ?? '').toMatch(/\/login/);

      const loginPage = await fetch(`${base}/login`);
      expect(loginPage.status).toBe(200);
      const loginHtml = await loginPage.text();
      expect(loginHtml).toMatch(/Sign in/);
      expect(loginHtml).toMatch(/Create the first admin|No account yet/i);

      const signupPage = await fetch(`${base}/signup`);
      expect(await signupPage.text()).toMatch(/Create admin|first account/i);

      const signup = await fetch(`${base}/api/eunlor/signup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Alek',
          email: 'alek@eunlor.local',
          password: 'correct-horse-battery',
        }),
      });
      const signupText = await signup.text();
      expect(signup.status, signupText).toBeLessThan(400);
      const cookies = signup.headers.getSetCookie?.() ?? [];
      const cookieHeader = cookies.map((c) => c.split(';')[0]).join('; ');

      // If signup did not set a cookie, sign in explicitly.
      let cookie = cookieHeader;
      if (!cookie) {
        const signin = await fetch(`${base}/api/auth/sign-in/email`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ email: 'alek@eunlor.local', password: 'correct-horse-battery' }),
        });
        const signinText = await signin.text();
        expect(signin.ok, signinText).toBe(true);
        cookie = (signin.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).join('; ');
      }
      expect(cookie.length).toBeGreaterThan(0);

      const dash = await fetch(`${base}/dashboard`, { headers: { cookie }, redirect: 'manual' });
      expect(dash.status).toBe(200);
      expect(await dash.text()).toMatch(/Runs/);

      const closed = await fetch(`${base}/api/eunlor/signup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          name: 'Second',
          email: 'second@eunlor.local',
          password: 'another-password-1',
        }),
      });
      expect(closed.status).toBe(403);

      const tokenRes = await fetch(`${base}/api/eunlor/tokens`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify({ name: 'ci-upload' }),
      });
      const tokenBody = (await tokenRes.json()) as { token?: string; error?: string; id?: string };
      expect(tokenRes.ok, JSON.stringify(tokenBody)).toBe(true);
      expect(tokenBody.token).toMatch(/eunlor|./);

      const report = {
        id: 'upload-demo',
        summary: { passed: 1, failed: 0, passRate: 1 },
        scenarios: [],
      };
      writeFileSync(join(dir, 'report.json'), JSON.stringify(report));
      const unauthUpload = await fetch(`${base}/api/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(report),
      });
      expect(unauthUpload.status).toBe(401);

      const upload = await fetch(`${base}/api/runs`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${tokenBody.token}` },
        body: JSON.stringify(report),
      });
      const uploaded = (await upload.json()) as { path?: string; error?: string };
      expect(upload.ok, JSON.stringify(uploaded)).toBe(true);
      expect(uploaded.path).toMatch(/report\.json/);
      expect(existsSync(join(runsDir, 'upload-demo', 'report.json'))).toBe(true);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});


describe('public origin and signup-mode helpers', () => {
  it('derives PUBLIC_BASE_URL and trusted origins from EUNLOR_PORT', () => {
    const env = { EUNLOR_PORT: '18110' } as NodeJS.ProcessEnv;
    expect(resolvePublicBaseUrl(env)).toBe('http://127.0.0.1:18110');
    expect(trustedOrigins(resolvePublicBaseUrl(env), env)).toEqual(
      expect.arrayContaining(['http://127.0.0.1:18110', 'http://localhost:18110', 'http://127.0.0.1:8080']),
    );
    expect(resolvePublicBaseUrl({ PUBLIC_BASE_URL: 'https://eval.example' })).toBe('https://eval.example');
    expect(defaultApiUrl({ EUNLOR_PORT: '18080' })).toBe('http://127.0.0.1:18080');
    expect(defaultApiUrl({ PUBLIC_BASE_URL: 'https://eval.example/' })).toBe('https://eval.example');
  });

  it('lets SIGNUP_MODE env override a persisted database value', () => {
    expect(effectiveSignupMode('open', undefined)).toBe('open');
    expect(effectiveSignupMode('open', 'invite')).toBe('invite');
    expect(effectiveSignupMode('open', '')).toBe('open');
    expect(effectiveSignupMode(undefined, undefined)).toBe('invite');
  });

  it('explains EADDRINUSE with a --port hint', () => {
    expect(listenErrorMessage({ code: 'EADDRINUSE', message: 'listen EADDRINUSE 127.0.0.1:8080' }, 8080)).toMatch(/--port 8081/);
  });
});

describe('signup mode env override across restarts', () => {
  it('blocks a second signup after restarting with SIGNUP_MODE=invite', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-signup-env-'));
    const dbPath = join(dir, 'auth.sqlite');
    process.env.AUTH_SECRET = 'test-secret-at-least-32-chars-long!!';
    process.env.EUNLOR_AUTH = 'on';
    process.env.EUNLOR_AUTH_DB = dbPath;
    process.env.SIGNUP_MODE = 'open';
    delete process.env.DATABASE_URL;

    const providers = createMockProviders();
    const start = () =>
      startServer({
        host: '127.0.0.1',
        port: 0,
        runsDir: join(dir, 'runs'),
        sttProvider: providers.stt,
        publicBaseUrl: 'http://127.0.0.1',
      });

    const first = await start();
    try {
      const signup = await fetch(`${first.url}/api/eunlor/signup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Alek', email: 'alek@eunlor.local', password: 'correct-horse-battery' }),
      });
      expect(signup.status, await signup.clone().text()).toBeLessThan(400);
      const login = await fetch(`${first.url}/login`);
      expect(await login.text()).toMatch(/Create an account/);
    } finally {
      await first.close();
    }

    process.env.SIGNUP_MODE = 'invite';
    const second = await start();
    try {
      const blocked = await fetch(`${second.url}/api/eunlor/signup`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Bob', email: 'bob@eunlor.local', password: 'another-password-1' }),
      });
      expect(blocked.status).toBe(403);
      const login = await fetch(`${second.url}/login`);
      const html = await login.text();
      expect(html).toMatch(/invite-only/i);
      expect(html).not.toMatch(/Create the first admin/);
      const signupHtml = await (await fetch(`${second.url}/signup`)).text();
      expect(signupHtml).toMatch(/<title>Invite required · Eunlor<\/title>/);
      expect(signupHtml).toMatch(/<h1>Invite required<\/h1>/);
      expect(signupHtml).not.toMatch(/<h1>Create an account<\/h1>/);
    } finally {
      await second.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 30_000);
});

describe('signup page title', () => {
  it('says Invite required when invite mode has no token', () => {
    expect(signupPageTitle({ firstUser: false, mode: 'invite' })).toBe('Invite required');
    expect(signupPageTitle({ firstUser: false, mode: 'invite', invite: 'tok' })).toBe('Create an account');
    expect(signupPageTitle({ firstUser: true, mode: 'invite' })).toBe('Create the admin account');
    expect(signupPageTitle({ firstUser: false, mode: 'closed' })).toBe('Signup is closed');
    expect(signupPageTitle({ firstUser: false, mode: 'open' })).toBe('Create an account');
  });
});

describe('ensureForwardedFor', () => {
  it('fills x-forwarded-for from the socket when the header is missing', () => {
    const headers: Record<string, string | string[] | undefined> = {};
    ensureForwardedFor(headers, '::ffff:172.18.0.1');
    expect(headers['x-forwarded-for']).toBe('172.18.0.1');
    expect(normalizeSocketIp('::ffff:10.0.0.2')).toBe('10.0.0.2');
  });

  it('leaves an existing forwarded chain alone', () => {
    const headers: Record<string, string | string[] | undefined> = { 'x-forwarded-for': '203.0.113.9, 172.18.0.1' };
    ensureForwardedFor(headers, '127.0.0.1');
    expect(headers['x-forwarded-for']).toBe('203.0.113.9, 172.18.0.1');
  });
});
