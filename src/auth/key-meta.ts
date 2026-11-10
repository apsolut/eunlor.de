import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export interface KeyMeta {
  displayPrefix?: string;
  lastUsedAt?: string;
}

let file = '';
let cache: Record<string, KeyMeta> = {};

export function initKeyMeta(dbPath?: string): void {
  const dir = dbPath ? dirname(dbPath) : join(process.cwd(), 'data');
  mkdirSync(dir, { recursive: true });
  file = join(dir, 'key-meta.json');
  if (existsSync(file)) {
    try {
      cache = JSON.parse(readFileSync(file, 'utf8')) as Record<string, KeyMeta>;
    } catch {
      cache = {};
    }
  }
}

function save(): void {
  if (!file) return;
  writeFileSync(file, JSON.stringify(cache, null, 2));
}

export function rememberPrefix(id: string, token: string): string {
  const displayPrefix = token.length > 12 ? `${token.slice(0, 12)}…` : token;
  cache[id] = { ...cache[id], displayPrefix };
  save();
  return displayPrefix;
}

export function touchKey(id: string): void {
  cache[id] = { ...cache[id], lastUsedAt: new Date().toISOString() };
  save();
}

export function keyMeta(id: string): KeyMeta {
  return cache[id] ?? {};
}
