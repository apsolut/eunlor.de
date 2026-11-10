#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const pkgRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const dist = join(pkgRoot, 'dist/cli/index.js');
const src = join(pkgRoot, 'src', 'cli', 'index.ts');
const tsx = join(pkgRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
const args = process.argv.slice(2);

if (existsSync(src) && existsSync(tsx)) {
  const child = spawn(process.execPath, [tsx, src, ...args], { stdio: 'inherit' });
  child.on('exit', (code, signal) => {
    if (signal) process.kill(process.pid, signal);
    process.exit(code ?? 1);
  });
} else if (existsSync(dist)) {
  process.argv = [process.argv[0] ?? 'node', dist, ...args];
  await import(pathToFileURL(dist).href);
} else {
  console.error('[eunlor] cannot find src/cli or dist/cli. Run `pnpm install` and `pnpm build`, or use `pnpm eunlor`.');
  process.exit(1);
}
