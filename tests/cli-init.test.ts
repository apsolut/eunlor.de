import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initProject } from '../src/cli/init.js';
import { isSafeSegment, safeResolve } from '../src/security/http.js';

describe('eunlor init', () => {
  it('scaffolds config, env example, and a sample scenario', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-init-'));
    const written = initProject(dir);
    expect(written.some((p) => p.endsWith('eunlor.config.json'))).toBe(true);
    expect(existsSync(join(dir, 'scenarios', '01-sample.yaml'))).toBe(true);
    expect(readFileSync(join(dir, 'scenarios', '01-sample.yaml'), 'utf8')).toMatch(/Sample booking/);
    expect(initProject(dir)).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('safeResolve', () => {
  it('is used as a public security helper', () => {
    expect(isSafeSegment('01-sample.yaml')).toBe(true);
    expect(safeResolve('/tmp', '..')).toBeUndefined();
  });
});
