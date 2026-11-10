#!/usr/bin/env node
import 'dotenv/config';
import { Command } from 'commander';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { startServer } from '../server.js';
import { createMockProviders, createProvidersFromEnv } from '../providers/index.js';
import { runMockTwilioClient } from '../mock/twilio-client.js';
import { publicUrlToWs } from '../telephony/twilio.js';

const program = new Command();

program
  .name('eunlor')
  .description('Open-source test-and-eval harness for voice/chat AI agents')
  .version('0.1.0');

program
  .command('call')
  .description('Place an outbound call (or run mock e2e) and stream a live transcript')
  .argument('[to]', 'E.164 destination (required unless --mock)')
  .option('--mock', 'Run full local mock pipeline (no Twilio/Deepgram credentials)', false)
  .option('--port <port>', 'Server port', process.env.PORT ?? '8080')
  .option('--host <host>', 'Bind host', process.env.HOST ?? '0.0.0.0')
  .option('--duration <ms>', 'Mock stream duration cap in ms', '3000')
  .option('--local', 'Free local mode: Kokoro TTS + whisper.cpp STT + Ollama judge', false)
  .action(async (to: string | undefined, opts: {
    mock: boolean;
    port: string;
    host: string;
    duration: string;
    local?: boolean;
  }) => {
    if (opts.local) {
      const { runLocalE2e } = await import('../run/local-e2e.js');
      const result = await runLocalE2e({
        host: opts.host === '0.0.0.0' ? '127.0.0.1' : opts.host,
        port: 0,
      });
      console.log(`[eunlor] local e2e callId=${result.callId}`);
      console.log(`[eunlor] transcript: ${result.transcriptText}`);
      if (result.judge) {
        console.log(`[eunlor] judge pass=${result.judge.pass} ${result.judge.reason}`);
      }
      console.log(`[eunlor] artifacts: ${result.runDir}`);
      console.log('[eunlor] also copied to docs/examples/local-e2e/');
      return;
    }
    const mock = Boolean(opts.mock) || process.env.EUNLOR_MOCK === '1';
    const port = Number(opts.port);
    const host = opts.host;
    const callId = randomUUID();
    const runsDir = join(process.cwd(), 'runs');

    if (!mock && !to && !process.env.EUNLOR_DEFAULT_TO) {
      console.error('Usage: eunlor call --to +49...   or   eunlor call --mock');
      process.exitCode = 1;
      return;
    }

    const providers = mock ? createMockProviders({ agentAddress: to }) : createProvidersFromEnv();
    const dest = to ?? providers.agent.address;

    const server = await startServer({
      host,
      port,
      runsDir,
      sttProvider: providers.stt,
      publicBaseUrl: process.env.PUBLIC_BASE_URL ?? `http://127.0.0.1:${port}`,
    });

    const unsub = server.onTranscript(() => {
      /* already logged by sink */
    });

    try {
      if (mock) {
        const mediaWsUrl = `ws://127.0.0.1:${server.port}/media-stream?callId=${encodeURIComponent(callId)}`;
        console.log(`[eunlor] mock call callId=${callId} → ${dest}`);
        await providers.telephony.startCall({ to: dest, callId, mediaWsUrl });
        const result = await runMockTwilioClient({
          mediaWsUrl,
          callId,
          maxDurationMs: Number(opts.duration),
        });
        console.log(
          `[eunlor] mock done frames=${result.framesSent} bytes=${result.bytesSent} run=runs/${callId}/`,
        );
      } else {
        const publicBase = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
        if (!publicBase) {
          throw new Error('PUBLIC_BASE_URL required for real calls (ngrok/cloudflared HTTPS URL)');
        }
        const mediaWsUrl = publicUrlToWs(publicBase, `/media-stream?callId=${encodeURIComponent(callId)}`);
        console.log(`[eunlor] placing call callId=${callId} to=${dest}`);
        const placed = await providers.telephony.startCall({ to: dest, callId, mediaWsUrl });
        console.log(`[eunlor] call status=${placed.status} externalId=${placed.externalId}`);
        console.log('[eunlor] server stays up; Ctrl+C to stop. Live: GET /transcripts or WS /live');
        await new Promise(() => {
          /* run until signal */
        });
      }
    } finally {
      unsub();
      if (mock) {
        // allow finalize
        await new Promise((r) => setTimeout(r, 200));
        await server.close();
      }
    }
  });

program
  .command('serve')
  .description('Start the Media Streams + transcript server only')
  .option('--mock', 'Use mock STT', false)
  .option('--port <port>', 'Server port', process.env.PORT ?? '8080')
  .option('--host <host>', 'Bind host', process.env.HOST ?? '0.0.0.0')
  .action(async (opts: { mock: boolean; port: string; host: string }) => {
    const mock = Boolean(opts.mock) || process.env.EUNLOR_MOCK === '1';
    const providers = mock ? createMockProviders() : createProvidersFromEnv();
    const server = await startServer({
      host: opts.host,
      port: Number(opts.port),
      sttProvider: providers.stt,
      publicBaseUrl: process.env.PUBLIC_BASE_URL,
    });
    console.log(`[eunlor] serving ${server.url} (stt=${providers.stt.name})`);
    await new Promise(() => {
      /* until signal */
    });
  });


program
  .command('run')
  .description('Run a YAML scenario suite against a target and write scorecards')
  .requiredOption('--suite <path>', 'Scenario file or directory', 'scenarios/')
  .option('--target <target>', 'mock, mock:<variant>, demo, demo:<variant>, or ws:// URL', 'mock')
  .option('--judge <judge>', 'mock | ollama | auto', 'mock')
  .option('--runs-dir <dir>', 'Where to write reports', 'runs')
  .option('--upload', 'Upload the suite report to a running Eunlor server', false)
  .option('--api-url <url>', 'Base URL for --upload', process.env.EUNLOR_API_URL ?? 'http://127.0.0.1:8080')
  .option('--token <token>', 'Personal access token for --upload', process.env.EUNLOR_API_TOKEN)
  .action(async (opts: { suite: string; target: string; judge: string; runsDir: string; upload?: boolean; apiUrl?: string; token?: string }) => {
    const { runSuite } = await import('../run/suite.js');
    const judge = opts.judge === 'ollama' || opts.judge === 'auto' || opts.judge === 'mock' ? opts.judge : 'mock';
    const result = await runSuite({
      suitePath: opts.suite,
      target: opts.target,
      judge,
      runsDir: opts.runsDir,
    });
    const s = result.report.summary;
    const rate = s.passRate === null ? 'n/a' : `${Math.round(s.passRate * 1000) / 10}%`;
    console.log(`[eunlor] suite done passRate=${rate} passed=${s.passed} failed=${s.failed} setup=${s.setupErrors} harness=${s.harnessErrors} out=${result.outDir}`);
    if (s.harnessErrors > 0 || (s.passRate !== null && s.passRate < 0 && false)) {
      process.exitCode = 1;
    }
    if (opts.upload) {
      const token = opts.token ?? process.env.EUNLOR_API_TOKEN;
      if (!token) {
        console.error('[eunlor] --upload requires --token or EUNLOR_API_TOKEN');
        process.exitCode = 1;
        return;
      }
      const url = `${(opts.apiUrl ?? 'http://127.0.0.1:8080').replace(/\/$/, '')}/api/runs`;
      const { readFileSync } = await import('node:fs');
      const { join } = await import('node:path');
      const report = JSON.parse(readFileSync(join(result.outDir, 'report.json'), 'utf8'));
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ ...report, id: result.outDir.split(/[\\\/]/).pop() }),
      });
      if (!res.ok) {
        console.error(`[eunlor] upload failed ${res.status} ${await res.text()}`);
        process.exitCode = 1;
        return;
      }
      const body = await res.json() as { id?: string; path?: string };
      console.log(`[eunlor] uploaded ${body.path ?? body.id}`);
    }
  });

program
  .command('gate')
  .description('Compare a suite report.json to a committed baseline')
  .requiredOption('--report <path>', 'Path to report.json')
  .option('--baseline <path>', 'Committed baseline JSON', 'baselines/mock-suite.json')
  .action(async (opts: { report: string; baseline: string }) => {
    const { readFileSync, existsSync } = await import('node:fs');
    const { gateAgainstBaseline } = await import('../report/gate.js');
    if (!existsSync(opts.baseline)) {
      console.log(`[eunlor] no baseline at ${opts.baseline}; skipping gate`);
      return;
    }
    const report = JSON.parse(readFileSync(opts.report, 'utf8'));
    const baseline = JSON.parse(readFileSync(opts.baseline, 'utf8'));
    const result = gateAgainstBaseline(report, baseline);
    if (!result.passed) {
      for (const f of result.failures) console.error(`[gate] ${f.scenarioId}: ${f.reason}`);
      process.exitCode = 1;
      return;
    }
    console.log('[eunlor] gate passed');
  });

program
  .command('seed-demo')
  .description('Write a realistic week of suite reports under the runs directory for local demos and screenshots')
  .option('--out <dir>', 'Runs directory', 'runs')
  .action(async (opts: { out: string }) => {
    const { runSeedDemo } = await import('./seed-demo.js');
    await runSeedDemo(opts.out);
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
