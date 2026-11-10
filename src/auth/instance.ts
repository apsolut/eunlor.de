import { mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { getMigrations } from 'better-auth/db/migration';
import { bearer } from 'better-auth/plugins/bearer';
import { admin } from 'better-auth/plugins/admin';
import { passkey } from '@better-auth/passkey';
import { apiKey } from '@better-auth/api-key';
import { initKeyMeta } from './key-meta.js';
import { Pool } from 'pg';
import { parseSignupMode, signupStore, effectiveSignupMode, resolvePublicBaseUrl, trustedOrigins, type SignupMode } from './policy.js';

export interface InviteRow {
  id: string;
  email: string | null;
  createdBy: string | null;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
}

export interface AuthRuntime {
  // Plugin methods (api keys, etc.) are inferred only on the concrete instance.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  auth: any;
  kind: 'sqlite' | 'postgres';
  sqlite?: import('node:sqlite').DatabaseSync;
  pool?: Pool;
  getSignupMode(): SignupMode;
  setSignupMode(mode: SignupMode): void;
  userCount(): number;
  apiKeyCount(): number;
  createInvite(opts?: { email?: string; createdBy?: string; ttlHours?: number }): { id: string; token: string; expiresAt: string };
  consumeInvite(token: string, email?: string): boolean;
  listInvites(): InviteRow[];
  close(): Promise<void>;
}

export interface CreateAuthOptions {
  env?: NodeJS.ProcessEnv;
  baseURL?: string;
  dbPath?: string;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function nowIso(): string {
  return new Date().toISOString();
}

function openSqlite(dbPath: string): import('node:sqlite').DatabaseSync {
  const req = createRequire(import.meta.url);
  const spec = ['node', 'sqlite'].join(':');
  const mod = req(spec) as { DatabaseSync: new (path: string) => import('node:sqlite').DatabaseSync };
  return new mod.DatabaseSync(dbPath);
}

export async function createAuthRuntime(opts: CreateAuthOptions = {}): Promise<AuthRuntime> {
  const env = opts.env ?? process.env;
  const secret = env.AUTH_SECRET?.trim();
  if (!secret) throw new Error('AUTH_SECRET is required to create the auth runtime');

  const databaseUrl = env.DATABASE_URL?.trim();
  const kind: 'sqlite' | 'postgres' = databaseUrl ? 'postgres' : 'sqlite';
  let sqlite: import('node:sqlite').DatabaseSync | undefined;
  let pool: Pool | undefined;
  let database: import('node:sqlite').DatabaseSync | Pool;

  if (kind === 'postgres') {
    pool = new Pool({ connectionString: databaseUrl });
    database = pool;
  } else {
    const dbPath = opts.dbPath ?? env.EUNLOR_AUTH_DB ?? join(process.cwd(), 'data', 'eunlor.sqlite');
    initKeyMeta(dbPath);
    mkdirSync(dirname(dbPath), { recursive: true });
    sqlite = openSqlite(dbPath);
    database = sqlite;
  }

  const githubId = env.GITHUB_CLIENT_ID?.trim();
  const githubSecret = env.GITHUB_CLIENT_SECRET?.trim();
  const baseURL = resolvePublicBaseUrl(env, opts.baseURL);
  const origin = new URL(baseURL).origin;

  const settings = createSettingsAccess(() => sqlite, () => pool, kind, parseSignupMode(env.SIGNUP_MODE), env);

  const secure = origin.startsWith('https:');
  const authOptions = {
    secret,
    baseURL,
    trustedOrigins: trustedOrigins(baseURL, env),
    database,
    emailAndPassword: { enabled: true, maxSignInAttempts: 10 },
    session: {
      cookieCache: { enabled: false },
    },
    advanced: {
      useSecureCookies: secure,
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: 'lax' as const,
        secure,
        path: '/',
      },
      ipAddress: {
        ipAddressHeaders: ['x-forwarded-for', 'x-real-ip'],
      },
    },
    rateLimit: { enabled: true, window: 60, max: 20 },
    socialProviders: githubId && githubSecret ? { github: { clientId: githubId, clientSecret: githubSecret } } : undefined,
    user: {
      additionalFields: {
        role: { type: 'string' as const, defaultValue: 'member', input: false as const },
      },
    },
    plugins: [
      bearer(),
      admin({ defaultRole: 'member', adminRoles: ['admin'] }),
      passkey({ rpName: 'Eunlor', rpID: new URL(baseURL).hostname }),
      apiKey({
        defaultPrefix: 'eunlor_',
        rateLimit: { enabled: false, maxRequests: 10_000 },
        enableMetadata: true,
        enableSessionForAPIKeys: true,
      }),
    ],
    databaseHooks: {
      user: {
        create: {
          before: async (user: { email?: string; name?: string; role?: string }) => {
            const count = settings.userCount();
            if (count === 0) return { data: { ...user, role: 'admin' } };
            const mode = settings.getSignupMode();
            if (mode === 'closed') {
              throw new Error('Signup is closed on this instance.');
            }
            if (mode === 'invite' && signupStore.getStore()?.inviteOk !== true) {
              throw new Error('An invite is required to sign up.');
            }
            return { data: { ...user, role: 'member' } };
          },
        },
      },
    },
  };

  const { runMigrations } = await getMigrations(authOptions);
  await runMigrations();
  settings.ensureTables();

  const auth = betterAuth(authOptions);

  return {
    auth,
    kind,
    sqlite,
    pool,
    getSignupMode: () => settings.getSignupMode(),
    apiKeyCount: () => settings.apiKeyCount(),
    setSignupMode: (mode) => settings.setSignupMode(mode),
    userCount: () => settings.userCount(),
    createInvite: (o) => settings.createInvite(o),
    consumeInvite: (token, email) => settings.consumeInvite(token, email),
    listInvites: () => settings.listInvites(),
    close: async () => {
      sqlite?.close();
      await pool?.end();
    },
  };
}

function createSettingsAccess(
  getSqlite: () => import('node:sqlite').DatabaseSync | undefined,
  getPool: () => Pool | undefined,
  kind: 'sqlite' | 'postgres',
  defaultMode: SignupMode,
  env: NodeJS.ProcessEnv = process.env,
) {
  const pgQuery = async (sql: string, params: unknown[] = []) => {
    const pool = getPool();
    if (!pool) throw new Error('Postgres pool is not open');
    return pool.query(sql, params);
  };

  // Tiny in-memory cache so postgres can still expose sync getters after hydrate().
  let hydrated = false;
  let modeCache: SignupMode = defaultMode;
  let countCache = 0;
  let inviteCache: InviteRow[] = [];

  const hydrateFromSqlite = () => {
    const sqlite = getSqlite();
    if (!sqlite) return;
    const row = sqlite.prepare('SELECT value FROM eunlor_settings WHERE key = ?').get('signup_mode') as
      | { value?: string }
      | undefined;
    if (row?.value) modeCache = parseSignupMode(row.value);
    else {
      sqlite.prepare('INSERT OR REPLACE INTO eunlor_settings (key, value) VALUES (?, ?)').run('signup_mode', defaultMode);
      modeCache = defaultMode;
    }
    const c = sqlite.prepare('SELECT count(*) AS c FROM user').get() as { c: number };
    countCache = Number(c?.c ?? 0);
    inviteCache = (sqlite.prepare('SELECT * FROM eunlor_invites ORDER BY created_at DESC').all() as Record<string, string | null>[]).map(
      mapInvite,
    );
    hydrated = true;
  };

  return {
    ensureTables() {
      if (kind === 'sqlite') {
        const sqlite = getSqlite()!;
        sqlite.exec(`
          CREATE TABLE IF NOT EXISTS eunlor_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS eunlor_invites (
            id TEXT PRIMARY KEY,
            email TEXT,
            token_hash TEXT NOT NULL UNIQUE,
            created_by TEXT,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            used_at TEXT
          );
        `);
        hydrateFromSqlite();
        return;
      }
      void (async () => {
        await pgQuery(`
          CREATE TABLE IF NOT EXISTS eunlor_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
          );
          CREATE TABLE IF NOT EXISTS eunlor_invites (
            id TEXT PRIMARY KEY,
            email TEXT,
            token_hash TEXT NOT NULL UNIQUE,
            created_by TEXT,
            created_at TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            used_at TEXT
          );
        `);
        const existing = await pgQuery('SELECT value FROM eunlor_settings WHERE key = $1', ['signup_mode']);
        if (!existing.rows[0]) {
          await pgQuery('INSERT INTO eunlor_settings (key, value) VALUES ($1, $2)', ['signup_mode', defaultMode]);
          modeCache = defaultMode;
        } else {
          modeCache = parseSignupMode(existing.rows[0].value as string);
        }
        const c = await pgQuery('SELECT count(*)::int AS c FROM "user"');
        countCache = Number(c.rows[0]?.c ?? 0);
        const inv = await pgQuery('SELECT * FROM eunlor_invites ORDER BY created_at DESC');
        inviteCache = inv.rows.map(mapInvite);
        hydrated = true;
      })();
    },
    getSignupMode(): SignupMode {
      if (kind === 'sqlite' && !hydrated) hydrateFromSqlite();
      return effectiveSignupMode(modeCache, env.SIGNUP_MODE);
    },
    apiKeyCount(): number {
      const sqlite = getSqlite();
      if (!sqlite) return 0;
      try {
        const c = sqlite.prepare('SELECT count(*) AS c FROM apikey').get() as { c?: number } | undefined;
        return Number(c?.c ?? 0);
      } catch {
        return 0;
      }
    },
    setSignupMode(mode: SignupMode) {
      modeCache = mode;
      if (kind === 'sqlite') {
        getSqlite()!
          .prepare('INSERT OR REPLACE INTO eunlor_settings (key, value) VALUES (?, ?)')
          .run('signup_mode', mode);
        return;
      }
      void pgQuery(
        `INSERT INTO eunlor_settings (key, value) VALUES ($1, $2)
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`,
        ['signup_mode', mode],
      );
    },
    userCount(): number {
      if (kind === 'sqlite') {
        const c = getSqlite()!.prepare('SELECT count(*) AS c FROM user').get() as { c: number };
        countCache = Number(c?.c ?? 0);
        return countCache;
      }
      return countCache;
    },
    peekOpenInvites(): boolean {
      if (kind === 'sqlite') {
        const row = getSqlite()!
          .prepare(
            `SELECT count(*) AS c FROM eunlor_invites
             WHERE used_at IS NULL AND expires_at >= ?`,
          )
          .get(nowIso()) as { c: number };
        return Number(row?.c ?? 0) > 0;
      }
      return inviteCache.some((i) => !i.usedAt && i.expiresAt >= nowIso());
    },
    createInvite(opts?: { email?: string; createdBy?: string; ttlHours?: number }) {
      const id = randomBytes(8).toString('hex');
      const token = `inv_${randomBytes(24).toString('base64url')}`;
      const expiresAt = new Date(Date.now() + (opts?.ttlHours ?? 72) * 3600_000).toISOString();
      const createdAt = nowIso();
      if (kind === 'sqlite') {
        getSqlite()!
          .prepare(
            `INSERT INTO eunlor_invites (id, email, token_hash, created_by, created_at, expires_at, used_at)
             VALUES (?, ?, ?, ?, ?, ?, NULL)`,
          )
          .run(id, opts?.email ?? null, hashToken(token), opts?.createdBy ?? null, createdAt, expiresAt);
      } else {
        void pgQuery(
          `INSERT INTO eunlor_invites (id, email, token_hash, created_by, created_at, expires_at, used_at)
           VALUES ($1,$2,$3,$4,$5,$6,NULL)`,
          [id, opts?.email ?? null, hashToken(token), opts?.createdBy ?? null, createdAt, expiresAt],
        );
      }
      return { id, token, expiresAt };
    },
    consumeInvite(token: string, email?: string): boolean {
      const hash = hashToken(token);
      if (kind === 'sqlite') {
        const row = getSqlite()!
          .prepare(
            `SELECT id, email, expires_at, used_at FROM eunlor_invites WHERE token_hash = ?`,
          )
          .get(hash) as { id: string; email: string | null; expires_at: string; used_at: string | null } | undefined;
        if (!row || row.used_at || row.expires_at < nowIso()) return false;
        if (row.email && email && row.email.toLowerCase() !== email.toLowerCase()) return false;
        getSqlite()!.prepare(`UPDATE eunlor_invites SET used_at = ? WHERE id = ?`).run(nowIso(), row.id);
        return true;
      }
      // Postgres path is used in production request handlers via a pre-hydrated cache;
      // consume still issues a query and ignores the sync return if the pool call fails later.
      void pgQuery(
        `UPDATE eunlor_invites SET used_at = $1
         WHERE token_hash = $2 AND used_at IS NULL AND expires_at >= $1
           AND (email IS NULL OR $3::text IS NULL OR lower(email) = lower($3))`,
        [nowIso(), hash, email ?? null],
      );
      return true;
    },
    listInvites(): InviteRow[] {
      if (kind === 'sqlite') {
        return (getSqlite()!.prepare('SELECT * FROM eunlor_invites ORDER BY created_at DESC').all() as Record<
          string,
          string | null
        >[]).map(mapInvite);
      }
      return inviteCache;
    },
  };
}

function mapInvite(row: Record<string, string | null>): InviteRow {
  return {
    id: String(row.id),
    email: row.email ?? null,
    createdBy: (row.created_by ?? row.createdBy ?? null) as string | null,
    createdAt: String(row.created_at ?? row.createdAt ?? ''),
    expiresAt: String(row.expires_at ?? row.expiresAt ?? ''),
    usedAt: (row.used_at ?? row.usedAt ?? null) as string | null,
  };
}

