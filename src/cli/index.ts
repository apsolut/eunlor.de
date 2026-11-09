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
  .name('voiceguard')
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
  .action(async (to: string | undefined, opts: {
    mock: boolean;
    port: string;
    host: string;
    duration: string;
  }) => {
    const mock = Boolean(opts.mock) || process.env.VOICEGUARD_MOCK === '1';
    const port = Number(opts.port);
    const host = opts.host;
    const callId = randomUUID();
    const runsDir = join(process.cwd(), 'runs');

    if (!mock && !to && !process.env.VOICEGUARD_DEFAULT_TO) {
      console.error('Usage: voiceguard call --to +49...   or   voiceguard call --mock');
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
        console.log(`[voiceguard] mock call callId=${callId} → ${dest}`);
        await providers.telephony.startCall({ to: dest, callId, mediaWsUrl });
        const result = await runMockTwilioClient({
          mediaWsUrl,
          callId,
          maxDurationMs: Number(opts.duration),
        });
        console.log(
          `[voiceguard] mock done frames=${result.framesSent} bytes=${result.bytesSent} run=runs/${callId}/`,
        );
      } else {
        const publicBase = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
        if (!publicBase) {
          throw new Error('PUBLIC_BASE_URL required for real calls (ngrok/cloudflared HTTPS URL)');
        }
        const mediaWsUrl = publicUrlToWs(publicBase, `/media-stream?callId=${encodeURIComponent(callId)}`);
        console.log(`[voiceguard] placing call callId=${callId} to=${dest}`);
        const placed = await providers.telephony.startCall({ to: dest, callId, mediaWsUrl });
        console.log(`[voiceguard] call status=${placed.status} externalId=${placed.externalId}`);
        console.log('[voiceguard] server stays up; Ctrl+C to stop. Live: GET /transcripts or WS /live');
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
    const mock = Boolean(opts.mock) || process.env.VOICEGUARD_MOCK === '1';
    const providers = mock ? createMockProviders() : createProvidersFromEnv();
    const server = await startServer({
      host: opts.host,
      port: Number(opts.port),
      sttProvider: providers.stt,
      publicBaseUrl: process.env.PUBLIC_BASE_URL,
    });
    console.log(`[voiceguard] serving ${server.url} (stt=${providers.stt.name})`);
    await new Promise(() => {
      /* until signal */
    });
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
