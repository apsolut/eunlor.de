import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Repo root from this file (works in both src/local and dist/local). */
export function repoRoot(): string {
  return join(dirname(fileURLToPath(import.meta.url)), '../..');
}

export function repoPath(...parts: string[]): string {
  return join(repoRoot(), ...parts);
}

export function existingRepoPath(...parts: string[]): string | undefined {
  const path = repoPath(...parts);
  return existsSync(path) ? path : undefined;
}
