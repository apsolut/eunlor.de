import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { isSuiteReport } from '../dashboard/data.js';
import { readFileSync } from 'node:fs';

export const DEFAULT_LOCAL_SEED_DIR = join('seeds', 'local');

export interface ImportLocalSeedOptions {
  seedDir: string;
  runsDir: string;
  overwrite?: boolean;
}

export interface ImportLocalSeedResult {
  imported: string[];
  skipped: string[];
  /** Seed directory was missing (not an error — nothing to import). */
  missing: boolean;
}

/** A run id is a single path segment: no slashes, no `..`. */
export function safeSeedRunId(name: string): string | undefined {
  const trimmed = name.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return undefined;
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) return undefined;
  if (trimmed !== trimmed.replace(/[.]{2,}/g, '.')) return undefined;
  return trimmed;
}

export function looksLikeRunDir(dir: string): boolean {
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return false;
  for (const name of ['transcript.jsonl', 'transcript.txt', 'meta.json', 'inbound.wav', 'judge.json']) {
    if (existsSync(join(dir, name))) return true;
  }
  const report = join(dir, 'report.json');
  if (!existsSync(report)) return false;
  try {
    const data = JSON.parse(readFileSync(report, 'utf8')) as unknown;
    return isSuiteReport(data) || (Boolean(data) && typeof data === 'object');
  } catch {
    return false;
  }
}

export function listSeedRunIds(seedDir: string): string[] {
  if (!existsSync(seedDir) || !statSync(seedDir).isDirectory()) return [];
  const ids: string[] = [];
  for (const name of readdirSync(seedDir)) {
    const id = safeSeedRunId(name);
    if (!id) continue;
    if (looksLikeRunDir(join(seedDir, name))) ids.push(id);
  }
  return ids.sort();
}

function assertInside(parent: string, child: string): void {
  const root = resolve(parent) + sep;
  const path = resolve(child);
  if (path !== resolve(parent) && !path.startsWith(root)) {
    throw new Error('refusing to write a seed run outside the runs directory');
  }
}

/**
 * Copy run folders from a local seed directory into `runsDir`.
 * Existing destination ids are skipped unless `overwrite` is set.
 * The seed directory is optional; a missing path is a no-op.
 */
export function importLocalSeed(opts: ImportLocalSeedOptions): ImportLocalSeedResult {
  const seedDir = resolve(opts.seedDir);
  const runsDir = resolve(opts.runsDir);
  if (!existsSync(seedDir) || !statSync(seedDir).isDirectory()) {
    return { imported: [], skipped: [], missing: true };
  }
  mkdirSync(runsDir, { recursive: true });
  const imported: string[] = [];
  const skipped: string[] = [];
  for (const id of listSeedRunIds(seedDir)) {
    const src = join(seedDir, id);
    const dest = join(runsDir, id);
    assertInside(runsDir, dest);
    if (existsSync(dest) && !opts.overwrite) {
      skipped.push(id);
      continue;
    }
    mkdirSync(dest, { recursive: true });
    cpSync(src, dest, { recursive: true, force: true });
    imported.push(id);
  }
  return { imported, skipped, missing: false };
}
