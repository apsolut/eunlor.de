import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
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

  it('does not add a sample scenario when the shipped library is already present', () => {
    const dir = mkdtempSync(join(tmpdir(), 'eunlor-init-lib-'));
    const scenarios = join(dir, 'scenarios');
    mkdirSync(scenarios);
    writeFileSync(join(scenarios, '01-book-table.yaml'), 'id: book-table\nname: Book\n');
    const written = initProject(dir);
    expect(existsSync(join(scenarios, '01-sample.yaml'))).toBe(false);
    expect(written.some((p) => p.endsWith('01-sample.yaml'))).toBe(false);
    rmSync(dir, { recursive: true, force: true });
  });
});

describe('safeResolve', () => {
  it('is used as a public security helper', () => {
    expect(isSafeSegment('01-sample.yaml')).toBe(true);
    expect(safeResolve('/tmp', '..')).toBeUndefined();
  });
});
