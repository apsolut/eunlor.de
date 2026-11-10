import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server.js';
import { createMockProviders } from '../src/providers/index.js';
import { applyHermeticEnv } from './setup-hermetic.js';

describe('hermetic test env', () => {
  it('serves the dashboard without a login wall even if AUTH_SECRET is set', async () => {
    process.env.AUTH_SECRET = 'operator-secret-from-the-shell-at-least-32ch';
    delete process.env.EUNLOR_AUTH;
    applyHermeticEnv();
    expect(process.env.EUNLOR_AUTH).toBe('off');
    process.env.AUTH_SECRET = 'operator-secret-from-the-shell-at-least-32ch';
    // EUNLOR_AUTH=off must still win over a leftover operator secret.
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-hermetic-'));
    const providers = createMockProviders();
    const server = await startServer({
      host: '127.0.0.1',
      port: 0,
      runsDir: join(dir, 'runs'),
      scenariosDir: join(dir, 'scenarios'),
      sttProvider: providers.stt,
    });
    try {
      const res = await fetch(`${server.url}/dashboard`, { redirect: 'manual' });
      expect(res.status).toBe(200);
      expect(await res.text()).toMatch(/Overview|Runs/);
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
