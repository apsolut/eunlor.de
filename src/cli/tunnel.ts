import { spawn, type ChildProcess } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

export const NGROK_AGENT_API_DEFAULT = 'http://127.0.0.1:4040';

export function httpsPublicUrlFromNgrokTunnels(data: {
  tunnels?: Array<{ public_url?: string }>;
}): string | undefined {
  const https = (data.tunnels ?? [])
    .map((t) => t.public_url)
    .find((u) => typeof u === 'string' && u.startsWith('https://'));
  return https?.replace(/\/$/, '');
}

export async function fetchNgrokPublicUrl(
  apiBase = NGROK_AGENT_API_DEFAULT,
  timeoutMs = 20_000,
): Promise<string> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: string | undefined;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${apiBase.replace(/\/$/, '')}/api/tunnels`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (res.ok) {
        const url = httpsPublicUrlFromNgrokTunnels(
          (await res.json()) as { tunnels?: Array<{ public_url?: string }> },
        );
        if (url) return url;
        lastErr = 'ngrok agent API is up but has no https tunnel yet';
      } else {
        lastErr = `ngrok agent API HTTP ${res.status}`;
      }
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await sleep(400);
  }
  throw new Error(
    `ngrok did not publish an https URL in time (${lastErr ?? 'no response'}). If the agent failed to authenticate, confirm NGROK_AUTHTOKEN is the authtoken itself (not a shell command) and see docs/targets.md.`,
  );
}

function attachNgrokLogs(child: ChildProcess): void {
  const onChunk = (chunk: Buffer): void => {
    const text = chunk.toString('utf8');
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      if (/authtoken|authorization/i.test(trimmed)) continue;
      if (/\b(err|error|crit|failed)\b/i.test(trimmed)) {
        console.error(`[ngrok] ${trimmed}`);
      }
    }
  };
  child.stdout?.on('data', onChunk);
  child.stderr?.on('data', onChunk);
}

export async function runTunnel(opts: { port: number; bin?: string }): Promise<void> {
  const bin = opts.bin ?? process.env.NGROK_BIN ?? 'ngrok';
  const existing = await fetchNgrokPublicUrl(NGROK_AGENT_API_DEFAULT, 1_200).catch(() => undefined);
  let child: ChildProcess | undefined;
  if (existing) {
    console.log(`[eunlor] reusing an already-running ngrok agent on port 4040`);
    printTunnelReady(opts.port, existing);
    return;
  }

  child = spawn(bin, ['http', String(opts.port), '--log=stdout', '--log-format=logfmt'], {
    stdio: ['ignore', 'pipe', 'pipe'],
    env: process.env,
  });
  attachNgrokLogs(child);

  const earlyExit = new Promise<never>((_, reject) => {
    child!.once('error', (err) => {
      reject(
        new Error(
          `failed to start ${bin}: ${err.message}. Install the ngrok agent and put the authtoken in the config file outside the repo (see docs/targets.md).`,
        ),
      );
    });
    child!.once('exit', (code, signal) => {
      reject(new Error(`ngrok exited before the tunnel was ready (code=${code ?? 'null'} signal=${signal ?? 'null'})`));
    });
  });

  const url = await Promise.race([fetchNgrokPublicUrl(), earlyExit]);
  printTunnelReady(opts.port, url);
  console.log('[eunlor] leave this process running; Ctrl+C stops the tunnel.');

  await new Promise<void>((resolve, reject) => {
    const stop = (): void => {
      if (child && child.exitCode == null) child.kill('SIGTERM');
    };
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    child!.once('exit', (code) => {
      if (code && code !== 0) reject(new Error(`ngrok exited ${code}`));
      else resolve();
    });
  });
}

function printTunnelReady(port: number, url: string): void {
  console.log(`[eunlor] ngrok tunnel ready for localhost:${port}`);
  console.log(`[eunlor] export PUBLIC_BASE_URL=${url}`);
  console.log(
    `[eunlor] verify before any Twilio call: curl -sS -o /dev/null -w '%{http_code}\\n' -H 'ngrok-skip-browser-warning: 1' "$PUBLIC_BASE_URL/health"`,
  );
}
