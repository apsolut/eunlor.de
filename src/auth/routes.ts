import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { fromNodeHeaders, toNodeHandler } from 'better-auth/node';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import type { AuthRuntime } from './instance.js';
import { authPage, loginBody, signupBody, signupPageTitle, settingsBody } from './pages.js';
import { twilioSignatureValidAny, twilioWebhookUrlCandidates } from './twilio-signature.js';
import { isLoginPath, rateLimit, requestOrigin, originAllowed } from '../security/http.js';
import { isLoopbackHost, signupStore } from './policy.js';
import { rememberPrefix, touchKey, keyMeta } from './key-meta.js';
import { fmtBerlin } from '../dashboard/format.js';

const tokenFlash = new Map<string, { token: string; exp: number }>();

function takeTokenFlash(userId: string): string | undefined {
  const row = tokenFlash.get(userId);
  if (!row) return undefined;
  tokenFlash.delete(userId);
  if (row.exp < Date.now()) return undefined;
  return row.token;
}

export interface SessionUser {
  id: string;
  email?: string;
  name?: string;
  role?: string;
}

export async function resolveUser(
  runtime: AuthRuntime,
  req: FastifyRequest,
): Promise<SessionUser | undefined> {
  const headers = fromNodeHeaders(req.headers);
  const bearer = bearerToken(req);
  if (bearer && !headers.get('authorization')) {
    headers.set('authorization', `Bearer ${bearer}`);
  }
  try {
    const session = await runtime.auth.api.getSession({ headers });
    const user = session?.user as { id: string; email?: string; name?: string; role?: string } | undefined;
    if (user?.id) return user;
  } catch {
    /* try API key verify next */
  }
  if (bearer) {
    try {
      const verified = await runtime.auth.api.verifyApiKey({ body: { key: bearer } });
      const key = verified?.key ?? verified?.data?.key;
      const userId = key?.userId ?? key?.referenceId;
      if (verified?.valid && userId) {
        if (key?.id) touchKey(String(key.id));
        return { id: String(userId), email: undefined, role: 'member', name: key?.name };
      }
    } catch {
      /* invalid key */
    }
  }
  return undefined;
}

export function bearerToken(req: FastifyRequest): string | undefined {
  const header = req.headers.authorization;
  if (header?.toLowerCase().startsWith('bearer ')) return header.slice(7).trim();
  const path = req.url.split('?')[0] ?? '';
  // Never treat ?token= on HTML pages as an API key (settings reveals a new PAT via query).
  if (path.startsWith('/dashboard') || path === '/login' || path === '/signup' || path === '/invite') return undefined;
  const q = req.query as Record<string, string | undefined>;
  return q.token || q.access_token;
}

function wantsHtml(req: FastifyRequest): boolean {
  const accept = String(req.headers.accept ?? '*/*');
  if (accept.includes('application/json') && !accept.includes('text/html')) return false;
  const path = req.url.split('?')[0] ?? '';
  if (path.startsWith('/api') || path === '/transcripts' || path === '/live') return false;
  return accept.includes('text/html') || accept.includes('*/*');
}

function isPublicPath(url: string): boolean {
  const path = url.split('?')[0] ?? '';
  return (
    path === '/health' ||
    path === '/login' ||
    path === '/signup' ||
    path.startsWith('/invite') ||
    path.startsWith('/api/auth') ||
    path === '/api/eunlor/login' ||
    path === '/api/eunlor/signup' ||
    path.startsWith('/dashboard/assets/') ||
    path === '/twiml' ||
    path === '/twilio/status' ||
    path === '/media-stream' ||
    path === '/inbound/twiml' ||
    path === '/inbound/media-stream' ||
    path === '/favicon.ico'
  );
}

function formatShortDate(value: string | Date): string {
  return fmtBerlin(value) || 'Unknown date';
}

export function twilioPath(url: string): boolean {
  const path = url.split('?')[0] ?? '';
  return (
    path === '/twiml' ||
    path === '/twilio/status' ||
    path === '/media-stream' ||
    path === '/inbound/twiml' ||
    path === '/inbound/media-stream'
  );
}

export function isTwilioMediaPath(url: string): boolean {
  const path = url.split('?')[0] ?? '';
  return path === '/media-stream' || path === '/inbound/media-stream';
}

/**
 * Verify Twilio signatures after the body is parsed for POSTs, and on the
 * upgrade request for Media Streams WebSockets.
 * Safe to register even when dashboard auth is off.
 */
export function registerTwilioVerification(
  app: FastifyInstance,
  opts: { publicBaseUrl: string | (() => string); bindHost: string },
): void {
  const base = (): string =>
    (typeof opts.publicBaseUrl === 'function' ? opts.publicBaseUrl() : opts.publicBaseUrl).replace(/\/$/, '');

  const check = (req: FastifyRequest, reply: FastifyReply): boolean =>
    verifyTwilioOrReject(req, reply, { publicBaseUrl: base(), bindHost: opts.bindHost });

  // WebSocket upgrades and GETs sign the URL only — body is not available.
  app.addHook('onRequest', async (req, reply) => {
    if (!twilioPath(req.url)) return;
    if (req.method === 'POST' && !isTwilioMediaPath(req.url)) return;
    if (!check(req, reply)) return reply;
  });

  // POST /twiml and /twilio/status include form params in the signature.
  app.addHook('preHandler', async (req, reply) => {
    if (!twilioPath(req.url)) return;
    if (req.method !== 'POST' || isTwilioMediaPath(req.url)) return;
    if (!check(req, reply)) return reply;
  });
}

export function verifyTwilioOrReject(
  req: FastifyRequest,
  reply: FastifyReply,
  opts: { publicBaseUrl: string; bindHost: string },
): boolean {
  const token = process.env.TWILIO_AUTH_TOKEN?.trim();
  if (!token) {
    // Mock / local: only accept unsigned Twilio hooks from loopback.
    const remote = req.ip || req.socket?.remoteAddress || '';
    if (isLoopbackHost(opts.bindHost) && (!remote || isLoopbackHost(remote))) return true;
    void reply.code(401).send({ error: 'Twilio signature required' });
    return false;
  }
  const proto = String(req.headers['x-forwarded-proto'] ?? (opts.publicBaseUrl.startsWith('https') ? 'https' : 'http'));
  const host = String(req.headers['x-forwarded-host'] ?? req.headers.host ?? '');
  const fallbackBase = `${proto}://${host}`;
  const urls = twilioWebhookUrlCandidates(opts.publicBaseUrl || fallbackBase, req.url);
  const params =
    req.method === 'POST' && req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)
      ? (req.body as Record<string, string>)
      : undefined;
  const header = req.headers['x-twilio-signature'];
  if (twilioSignatureValidAny({ authToken: token, urls, params, signature: header })) return true;
  const path = (req.url.split('?')[0] ?? '') || '/';
  console.warn(`[twilio] invalid signature method=${req.method} path=${path}`);
  void reply.code(401).send({ error: 'Invalid Twilio signature' });
  return false;
}

export async function registerAuth(app: FastifyInstance, runtime: AuthRuntime, opts: { publicBaseUrl: string; bindHost: string; runsDir: string }): Promise<void> {
  const github = Boolean(process.env.GITHUB_CLIENT_ID?.trim() && process.env.GITHUB_CLIENT_SECRET?.trim());

  const allowedOrigins = Array.from(
    new Set(
      [
        opts.publicBaseUrl.replace(/\/$/, ''),
        'http://127.0.0.1:8080',
        'http://localhost:8080',
      ].filter(Boolean),
    ),
  );

  app.addHook('onRequest', async (req, reply) => {
    if (req.method === 'POST' && isLoginPath(req.url)) {
      const hit = rateLimit(`login:${req.ip || 'unknown'}`, { windowMs: 15 * 60_000, max: 10 });
      if (!hit.ok) {
        reply.header('Retry-After', String(hit.retryAfterSec));
        return reply.code(429).send({ error: 'Too many sign-in attempts. Try again later.' });
      }
    }
    const mutating = req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
    const path = req.url.split('?')[0] ?? '';
    if (mutating && (path.startsWith('/dashboard') || path.startsWith('/api/eunlor'))) {
      const origin = requestOrigin(req.headers);
      if (origin) {
        const hostOrigin = req.headers.host ? `${opts.publicBaseUrl.startsWith('https') ? 'https' : 'http'}://${String(req.headers.host).split(',')[0]}` : '';
        if (!originAllowed({ origin, allowed: [...allowedOrigins, hostOrigin] })) {
          return reply.code(403).send({ error: 'Cross-origin request blocked' });
        }
      } else {
        const remote = req.ip || req.socket?.remoteAddress || '';
        if (!(isLoopbackHost(opts.bindHost) && (!remote || isLoopbackHost(remote)))) {
          return reply.code(403).send({ error: 'Cross-origin request blocked' });
        }
      }
    }
    if (isPublicPath(req.url)) return;
    const user = await resolveUser(runtime, req);
    if (user) {
      (req as FastifyRequest & { user?: SessionUser }).user = user;
      return;
    }
    if (wantsHtml(req)) {
      const next = encodeURIComponent(req.url);
      return reply.redirect(`/login?next=${next}`);
    }
    return reply.code(401).send({ error: 'Unauthorized' });
  });

  app.route({
    method: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    url: '/api/auth/*',
    async handler(request, reply) {
      try {
        const url = new URL(request.url, opts.publicBaseUrl || `http://${request.headers.host}`);
        const headers = fromNodeHeaders(request.headers);
        const hasBody = request.method !== 'GET' && request.method !== 'HEAD' && request.body != null;
        const req = new Request(url.toString(), {
          method: request.method,
          headers,
          ...(hasBody
            ? {
                body: typeof request.body === 'string' ? request.body : JSON.stringify(request.body),
              }
            : {}),
        });
        const response = await runtime.auth.handler(req);
        reply.status(response.status);
        response.headers.forEach((value: string, key: string) => {
          reply.header(key, value);
        });
        const text = await response.text();
        return reply.send(text || null);
      } catch (error) {
        request.log?.error?.(error);
        return reply.code(500).send({ error: 'Internal authentication error' });
      }
    },
  });

  app.get('/api/eunlor/logout', async (req, reply) => {
    try {
      await runtime.auth.api.signOut({ headers: fromNodeHeaders(req.headers) });
    } catch { /* already signed out */ }
    return reply.redirect('/login');
  });

  app.get('/login', async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const first = runtime.userCount() === 0;
    const mode = runtime.getSignupMode();
    const signupAllowed = first || mode === 'open' || Boolean(q.invite);
    reply.type('text/html').send(
      authPage({
        title: 'Sign in',
        kicker: 'Eunlor access',
        body: loginBody({
          error: q.error,
          github,
          signupAllowed,
          firstUser: first,
          mode,
          signupHint: mode === 'invite' ? 'Signup is invite-only. Ask an admin for a link.' : undefined,
          next: q.next,
        }),
      }),
    );
  });

  app.get('/signup', async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const firstUser = runtime.userCount() === 0;
    const mode = runtime.getSignupMode();
    reply.type('text/html').send(
      authPage({
        title: signupPageTitle({ firstUser, mode, invite: q.invite }),
        kicker: 'Sign up',
        body: signupBody({
          error: q.error,
          mode,
          firstUser,
          invite: q.invite,
          github,
        }),
      }),
    );
  });

  app.get('/invite', async (req, reply) => {
    const q = req.query as Record<string, string | undefined>;
    const token = q.token ?? q.invite ?? '';
    return reply.redirect(`/signup?invite=${encodeURIComponent(token)}`);
  });

  app.post('/api/eunlor/signup', async (req, reply) => {
    const body = (req.body ?? {}) as { name?: string; email?: string; password?: string; invite?: string };
    const email = String(body.email ?? '').trim();
    const password = String(body.password ?? '');
    const name = String(body.name ?? email.split('@')[0] ?? 'User');
    if (!email || !password) return reply.code(400).send({ error: 'Email and password are required' });
    const first = runtime.userCount() === 0;
    const mode = runtime.getSignupMode();
    if (!first && mode === 'closed') return reply.code(403).send({ error: 'Signup is closed on this instance.' });
    if (!first && mode === 'invite') {
      if (!body.invite || !runtime.consumeInvite(body.invite, email)) {
        return reply.code(403).send({ error: 'A valid invite is required to sign up.' });
      }
    }
    try {
      await signupStore.run({ inviteOk: true }, async () => {
        await runtime.auth.api.signUpEmail({
          body: { email, password, name },
          headers: fromNodeHeaders(req.headers),
        });
      });
      return reply.send({ ok: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Sign up failed';
      return reply.code(400).send({ error: message });
    }
  });

  app.get('/dashboard/settings', async (req, reply) => {
    const user = (req as FastifyRequest & { user?: SessionUser }).user;
    if (!user) return reply.redirect('/login');
    const q = req.query as Record<string, string | undefined>;
    let keys: { id: string; name: string; start?: string; createdAt?: string }[] = [];
    try {
      const listed = await runtime.auth.api.listApiKeys({
        headers: fromNodeHeaders(req.headers),
        query: { limit: 50 },
      });
      const list = Array.isArray(listed) ? listed : (listed as { apiKeys?: unknown[] })?.apiKeys ?? [];
      keys = (list as { id: string; name?: string; start?: string; prefix?: string; createdAt?: string | Date }[]).map((k) => {
        const meta = keyMeta(k.id);
        return {
          id: k.id,
          name: k.name ?? 'unnamed',
          start: meta.displayPrefix ?? k.start ?? k.prefix,
          createdAt: k.createdAt ? formatShortDate(k.createdAt) : undefined,
          lastUsedAt: meta.lastUsedAt ? formatShortDate(meta.lastUsedAt) : 'Never',
        };
      });
    } catch {
      keys = [];
    }
    const { page } = await import('../dashboard/html.js');
    const isAdmin = user.role === 'admin';
    reply.type('text/html').send(
      page({
        title: 'Settings',
        nav: 'settings',
        authOn: true,
        userEmail: user.email ?? user.id,
        body: settingsBody({
          email: user.email ?? user.id,
          role: user.role ?? 'member',
          mode: runtime.getSignupMode(),
          admin: isAdmin,
          keys,
          invites: isAdmin ? runtime.listInvites() : [],
          newToken: user ? takeTokenFlash(user.id) : undefined,
          newInvite: q.invite,
          error: q.error,
          github,
          signupPinned: Boolean(process.env.SIGNUP_MODE?.trim()),
        }),
      }),
    );
  });

  app.post('/api/eunlor/tokens', async (req, reply) => {
    const user = (req as FastifyRequest & { user?: SessionUser }).user;
    if (!user) return reply.code(401).send({ error: 'Unauthorized' });
    const body = (req.body ?? {}) as { name?: string };
    const name = String(body.name ?? (req.headers['content-type']?.includes('form') ? '' : '')).trim() || 'token';
    // also accept urlencoded from settings form
    const formName = name || String((req.body as { name?: string })?.name ?? 'ci');
    try {
      const created = await runtime.auth.api.createApiKey({
        body: { name: formName, userId: user.id, expiresIn: 60 * 60 * 24 * 365, rateLimitEnabled: false },
      });
      const token = (created as { key?: string }).key;
      const id = (created as { id?: string }).id;
      if (token && id) rememberPrefix(id, token);
      if (wantsHtml(req) || String(req.headers['content-type'] ?? '').includes('form')) {
        if (token) tokenFlash.set(user.id, { token, exp: Date.now() + 60_000 });
        return reply.redirect('/dashboard/settings?created=token');
      }
      return reply.send({ token, id: (created as { id?: string }).id, name: formName });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not create token';
      if (wantsHtml(req)) return reply.redirect(`/dashboard/settings?error=${encodeURIComponent(message)}`);
      return reply.code(400).send({ error: message });
    }
  });

  app.post('/api/eunlor/tokens/revoke', async (req, reply) => {
    const user = (req as FastifyRequest & { user?: SessionUser }).user;
    if (!user) return reply.code(401).send({ error: 'Unauthorized' });
    const id = String((req.body as { id?: string })?.id ?? '');
    try {
      await runtime.auth.api.deleteApiKey({
        body: { keyId: id },
        headers: fromNodeHeaders(req.headers),
      });
    } catch {
      /* ignore */
    }
    if (wantsHtml(req) || String(req.headers['content-type'] ?? '').includes('form')) {
      return reply.redirect('/dashboard/settings');
    }
    return reply.send({ ok: true });
  });

  app.post('/api/eunlor/signup-mode', async (req, reply) => {
    const user = (req as FastifyRequest & { user?: SessionUser }).user;
    if (user?.role !== 'admin') return reply.code(403).send({ error: 'Admin only' });
    const mode = String((req.body as { mode?: string })?.mode ?? '');
    if (mode !== 'open' && mode !== 'invite' && mode !== 'closed') {
      return reply.code(400).send({ error: 'Invalid mode' });
    }
    runtime.setSignupMode(mode);
    return reply.redirect('/dashboard/settings');
  });

  app.post('/api/eunlor/invites', async (req, reply) => {
    const user = (req as FastifyRequest & { user?: SessionUser }).user;
    if (user?.role !== 'admin') return reply.code(403).send({ error: 'Admin only' });
    const email = String((req.body as { email?: string })?.email ?? '').trim() || undefined;
    const invite = runtime.createInvite({ email, createdBy: user.id });
    const base = opts.publicBaseUrl.replace(/\/$/, '');
    const link = `${base}/signup?invite=${encodeURIComponent(invite.token)}`;
    if (wantsHtml(req) || String(req.headers['content-type'] ?? '').includes('form')) {
      return reply.redirect(`/dashboard/settings?invite=${encodeURIComponent(link)}`);
    }
    return reply.send({ ...invite, link });
  });

  app.post('/api/runs', async (req, reply) => {
    const user = (req as FastifyRequest & { user?: SessionUser }).user;
    if (!user) return reply.code(401).send({ error: 'Unauthorized' });
    const body = req.body as { id?: string; report?: unknown; summary?: unknown } | undefined;
    if (!body || typeof body !== 'object') return reply.code(400).send({ error: 'Expected a suite report JSON body' });
    const id =
      String(body.id ?? '').trim() ||
      `upload-${new Date().toISOString().replace(/[:.]/g, '-')}`;
    const safe = id.replace(/[^a-zA-Z0-9._-]/g, '_');
    const dir = join(opts.runsDir, safe);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'report.json'), JSON.stringify(body, null, 2));
    return reply.send({ ok: true, id: safe, path: `runs/${safe}/report.json` });
  });

  // Keep unused import honest if the handler helper is present in some versions.
  void existsSync;
  void toNodeHandler;
}

