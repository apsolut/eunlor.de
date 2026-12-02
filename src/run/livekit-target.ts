/**
 * Spawn a local livekit-server --dev and the Harbour Leaf LiveKit agent.
 */
import { spawn, execFileSync, type ChildProcess } from 'node:child_process';
import { networkInterfaces } from 'node:os';
import { createConnection } from 'node:net';
import { existsSync } from 'node:fs';
import { repoPath } from '../local/paths.js';
import { findExecutable } from '../local/detect.js';
import { isLoopbackLiveKitUrl, type LiveKitConfig } from '../adapters/livekit-config.js';

export async function portOpen(host: string, port: number, timeoutMs = 400): Promise<boolean> {
  return new Promise((resolve) => {
    const sock = createConnection({ host, port, timeout: timeoutMs });
    sock.once('connect', () => {
      sock.destroy();
      resolve(true);
    });
    sock.once('error', () => resolve(false));
    sock.once('timeout', () => {
      sock.destroy();
      resolve(false);
    });
  });
}

export function livekitHttpHostPort(url: string): { host: string; port: number } {
  const u = new URL(url);
  const port = Number(u.port || (u.protocol === 'wss:' || u.protocol === 'https:' ? 443 : 7880));
  return { host: u.hostname, port };
}

export async function spawnLiveKitServer(url: string): Promise<ChildProcess | undefined> {
  const { host, port } = livekitHttpHostPort(url);
  if (await portOpen(host, port)) return undefined;
  if (!isLoopbackLiveKitUrl(url)) {
    throw new Error(`LiveKit server is not reachable at ${host}:${port}. Start livekit-server or pass LIVEKIT_URL.`);
  }
  const bin = existingBinary();
  if (!bin) {
    throw new Error(
      'livekit-server is not on PATH. Download the official binary or run: docker run --rm --network host livekit/livekit-server --dev',
    );
  }
  const nodeIp = detectLiveKitNodeIp();
  const args = ['--dev'];
  if (nodeIp) args.push('--node-ip', nodeIp);
  const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  const ready = await waitForPort(host, port, 10_000, child);
  if (!ready) {
    child.kill('SIGTERM');
    throw new Error('livekit-server --dev did not open its HTTP port in time');
  }
  console.log('[livekit] livekit-server --dev is listening');
  return child;
}

export async function spawnLiveKitAgent(opts: {
  config: LiveKitConfig;
  room: string;
  brain?: 'rule' | 'ollama';
  model?: string;
}): Promise<ChildProcess> {
  const python = repoPath('tools', 'livekitvenv', 'bin', 'python');
  const agent = repoPath('examples', 'livekit-harbour-leaf', 'agent.py');
  if (!existsSync(python) || !existsSync(agent)) {
    throw new Error('LiveKit agent venv or agent.py is missing. See examples/livekit-harbour-leaf/README.md.');
  }
  const args = ['-u', agent, '--room', opts.room, '--brain', opts.brain ?? 'rule'];
  if (opts.model) args.push('--model', opts.model);
  const child = spawn(python, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      LIVEKIT_URL: opts.config.url,
      LIVEKIT_API_KEY: opts.config.apiKey,
      LIVEKIT_API_SECRET: opts.config.apiSecret,
      LIVEKIT_ROOM: opts.room,
    },
  });
  const ready = await waitForOutput(child, /agent ready/i, 30_000);
  if (!ready) {
    child.kill('SIGTERM');
    throw new Error('Harbour Leaf LiveKit agent did not become ready in time');
  }
  console.log(`[livekit] agent ready room=${opts.room} brain=${opts.brain ?? 'rule'}`);
  return child;
}

export function stopChild(child?: ChildProcess): void {
  if (!child || child.killed) return;
  child.kill('SIGTERM');
}


/** Address advertised in ICE candidates. Loopback often has no UDP bind on hosts with Docker NICs. */
export function detectLiveKitNodeIp(): string | undefined {
  const explicit = process.env.EUNLOR_LIVEKIT_NODE_IP?.trim();
  if (explicit) return explicit;
  try {
    const out = execFileSync('ip', ['-4', 'route', 'get', '1.1.1.1'], { encoding: 'utf8', timeout: 2000 });
    const m = out.match(/\bsrc\s+(\d+\.\d+\.\d+\.\d+)/);
    if (m?.[1]) return m[1];
  } catch {
    /* fall through */
  }
  for (const addrs of Object.values(networkInterfaces())) {
    for (const a of addrs ?? []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      if (a.address.startsWith('172.17.') || a.address.startsWith('172.18.')) continue;
      return a.address;
    }
  }
  return undefined;
}

export function existingBinary(): string | undefined {
  return findExecutable([
    process.env.EUNLOR_LIVEKIT_BIN,
    repoPath('tools', 'bin', 'livekit-server'),
    'livekit-server',
  ]);
}

async function waitForPort(host: string, port: number, timeoutMs: number, child: ChildProcess): Promise<boolean> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (child.exitCode !== null) return false;
    if (await portOpen(host, port)) return true;
    await new Promise((r) => setTimeout(r, 100));
  }
  return false;
}

function waitForOutput(child: ChildProcess, pattern: RegExp, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let buf = '';
    const timer = setTimeout(() => resolve(false), timeoutMs);
    const onData = (chunk: Buffer) => {
      buf += chunk.toString('utf8');
      if (pattern.test(buf)) {
        cleanup();
        resolve(true);
      }
    };
    const onExit = () => {
      cleanup();
      resolve(false);
    };
    const cleanup = () => {
      clearTimeout(timer);
      child.stdout?.off('data', onData);
      child.stderr?.off('data', onData);
      child.off('exit', onExit);
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('exit', onExit);
  });
}
