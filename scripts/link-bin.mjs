#!/usr/bin/env node
import { chmodSync, existsSync, mkdirSync, symlinkSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const binSrc = join(pkgRoot, 'bin', 'eunlor.mjs');
if (!existsSync(binSrc)) process.exit(0);
const destDir = join(pkgRoot, 'node_modules', '.bin');
const dest = join(destDir, 'eunlor');
mkdirSync(destDir, { recursive: true });
try {
  unlinkSync(dest);
} catch {
  /* missing is fine */
}
symlinkSync(join('..', '..', 'bin', 'eunlor.mjs'), dest);
chmodSync(join(pkgRoot, 'bin', 'eunlor.mjs'), 0o755);
