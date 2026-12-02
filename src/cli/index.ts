#!/usr/bin/env node
import 'dotenv/config';
import { Command } from 'commander';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { startServer } from '../server.js';
import { createMockProviders, createProvidersFromEnv } from '../providers/index.js';
import { runMockTwilioClient } from '../mock/twilio-client.js';
import { defaultApiUrl } from '../auth/policy.js';

const program = new Command();

program
  .name('eunlor')
  .description('Test-and-eval harness for voice and chat AI agents (MIT, self-hostable).')
  .version('0.1.0')
  .addHelpText('after', `
Examples:
  eunlor doctor
  eunlor init
  eunlor serve --mock
  eunlor run --suite scenarios/ --target mock --judge mock
  eunlor run --suite scenarios/01-book-table.yaml --target demo --local
  eunlor run --suite examples/livekit-harbour-leaf/suite --target livekit
  eunlor run --suite examples/vapi/suite --target vapi:<assistant-uuid> --runs 1   # real calls, billed by VAPI
  eunlor call --mock
  eunlor tunnel --port 8080
  eunlor seed --import seeds/local
  eunlor seed-demo
  eunlor report --leaderboard
`);

program
  .command('call')
  .description('Place an outbound call (or run mock e2e) and stream a live transcript')
  .argument('[to]', 'E.164 destination (required unless --mock)')
  .option('--mock', 'Run full local mock pipeline (no Twilio/Deepgram credentials)', false)
  .option('--port <port>', 'Server port', process.env.PORT ?? '8080')
  .option('--host <host>', 'Bind host', process.env.HOST ?? '0.0.0.0')
  .option('--duration <ms>', 'Mock stream duration cap in ms', '3000')
  .option('--timeout <ms>', 'Max live call duration in ms', '90000')
  .option('--time-limit <sec>', 'Twilio TimeLimit in seconds (hard cap on the live call)')
  .option('--scenario <path>', 'Scenario YAML for the live caller persona', 'scenarios/01-book-table.yaml')
  .option('--judge <judge>', 'mock | ollama | auto (live calls)', 'auto')
  .option('--brain <brain>', 'Inbound Harbour Leaf brain: rule | ollama', 'ollama')
  .option('--local', 'Free local mode: Kokoro TTS + whisper.cpp STT + Ollama judge', false)
  .action(async (to: string | undefined, opts: {
    mock: boolean;
    port: string;
    host: string;
    duration: string;
    timeout?: string;
    timeLimit?: string;
    scenario?: string;
    judge?: string;
    brain?: string;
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
      console.error('Usage: eunlor call +49...   or   eunlor call --mock');
      process.exitCode = 1;
      return;
    }

    if (!mock) {
      const publicBase = (process.env.PUBLIC_BASE_URL ?? '').replace(/\/$/, '');
      if (!publicBase) {
        throw new Error('PUBLIC_BASE_URL required for real calls (ngrok/cloudflared HTTPS URL)');
      }
      const dest = to ?? process.env.EUNLOR_DEFAULT_TO ?? '';
      const judge = opts.judge === 'ollama' || opts.judge === 'auto' || opts.judge === 'mock' ? opts.judge : 'auto';
      const brain = opts.brain === 'rule' ? 'rule' : 'ollama';
      const from = (process.env.TWILIO_FROM_NUMBER ?? '').replace(/\s/g, '');
      const selfTest = Boolean(from) && dest.replace(/\s/g, '') === from;
      const timeoutMs = Number(opts.timeout ?? 90_000);
      const timeLimitSec = opts.timeLimit ? Number(opts.timeLimit) : Math.ceil(timeoutMs / 1000);
      const { runTwilioLiveCall } = await import('../run/twilio-live.js');
      const result = await runTwilioLiveCall({
        to: dest,
        publicBaseUrl: publicBase,
        scenarioPath: opts.scenario,
        host: opts.host === '0.0.0.0' ? '127.0.0.1' : opts.host,
        port,
        timeoutMs,
        timeLimitSec,
        harbourLeafBrain: brain,
        spawnHarbourLeaf: selfTest,
        inboundBot: selfTest,
        phoneNumberSid: selfTest ? process.env.TWILIO_PHONE_NUMBER_SID : undefined,
        judge,
      });
      console.log(`[eunlor] live call connected=${result.connected} status=${result.status} callId=${result.callId}`);
      if (result.selfCallRefused) {
        console.error(`[eunlor] Twilio refused calling the same number: ${result.refusalMessage}`);
        process.exitCode = 1;
        return;
      }
      if (result.transcriptExcerpt) {
        console.log('[eunlor] transcript excerpt:');
        console.log(result.transcriptExcerpt);
      }
      if (result.latency?.timeToFirstWordMs != null) {
        console.log(`[eunlor] time-to-first-word=${result.latency.timeToFirstWordMs}ms stt=${result.latency.sttProcessingMs ?? 'n/a'}ms`);
      }
      if (result.overallPass != null) console.log(`[eunlor] judge pass=${result.overallPass}`);
      if (result.spend) {
        console.log(`[eunlor] twilio spend=${result.spend.delta} ${result.spend.after.currency}`);
      }
      console.log(`[eunlor] artifacts: ${result.runDir}`);
      if (!result.connected) process.exitCode = 1;
      return;
    }

    const providers = createMockProviders({ agentAddress: to });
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
  .description('Start the dashboard and Media Streams server. Without --mock it can call real agents.')
  .option('--mock', 'Mock mode: no real calls, mock STT (try the dashboard in a minute)', false)
  .option('--port <port>', 'Server port', process.env.PORT ?? '8080')
  .option('--host <host>', 'Bind host', process.env.HOST ?? '0.0.0.0')
  .action(async (opts: { mock: boolean; port: string; host: string }) => {
    const mock = Boolean(opts.mock) || process.env.EUNLOR_MOCK === '1';
    // Live mode uses whisper.cpp when it is installed, so phone calls from the dashboard are transcribed.
    const { whisperCppAvailable, WhisperCppSttProvider } = await import('../stt/whisper-cpp.js');
    const providers = mock ? createMockProviders() : createProvidersFromEnv();
    const sttProvider = !mock && whisperCppAvailable()
      ? new WhisperCppSttProvider({ endpointMs: 900, minUtteranceMs: 400 })
      : providers.stt;
    const { resolvePublicBaseUrl, listenErrorMessage } = await import('../auth/policy.js');
    let server;
    try {
      server = await startServer({
        host: opts.host,
        port: Number(opts.port),
        sttProvider,
        mock,
        silenceMs: mock ? undefined : 30_000,
        publicBaseUrl: resolvePublicBaseUrl(process.env),
      });
    } catch (err) {
      console.error(`[eunlor] ${listenErrorMessage(err, Number(opts.port))}`);
      process.exitCode = 1;
      return;
    }
    console.log(`[eunlor] serving ${server.url} (stt=${sttProvider.name}, mode=${mock ? 'mock' : 'live'})`);
    if (mock) {
      console.log('[eunlor] mock mode: real agents are off. Restart without --mock to call a real agent.');
    } else {
      const { detectProbes, evaluateReadiness } = await import('../run/readiness.js');
      for (const t of evaluateReadiness(process.env, await detectProbes())) {
        console.log(`[eunlor] target ${t.ready ? 'ready  ' : 'not ready'}  ${t.label}${t.ready ? '' : ` — ${t.missing[0]}`}`);
      }
      console.log(`[eunlor] open ${server.url}/dashboard/setup to see what is missing`);
    }
    await new Promise(() => {
      /* until signal */
    });
  });


program
  .command('run')
  .description('Run a YAML scenario suite against a target and write scorecards')
  .requiredOption('--suite <path>', 'Scenario file or directory', 'scenarios/')
  .option('--target <target>', 'mock, mock:<variant>, demo, demo:<variant>, pipecat, livekit, vapi:<assistant-uuid>, or ws:// URL', 'mock')
  .option('--judge <judge>', 'mock | ollama | auto', 'mock')
  .option('--fast', 'Use the small llama3.2:1b judge (only with --judge ollama or auto)', false)
  .option('--judge-model <model>', 'Ollama tag for the LLM judge (overrides --fast and EUNLOR_OLLAMA_JUDGE_MODEL)')
  .option('--label <label>', 'Suite label written into the report')
  .option('--target-name <name>', 'Target name shown on the leaderboard')
  .option('--runs-dir <dir>', 'Where to write reports', 'runs')
  .option('--runs <n>', 'Runs per scenario (VAPI default is 1; other targets clamp to 3-5)', (v) => Number(v))
  .option('--max-calls <n>', 'Hard cap on real VAPI calls in this run (default 8)', (v) => Number(v))
  .option('--max-call-seconds <n>', 'Per-call cap for VAPI web calls (default and max 60)', (v) => Number(v))
  .option('--upload', 'Upload the suite report to a running Eunlor server', false)
  .option('--api-url <url>', 'Base URL for --upload (defaults to PUBLIC_BASE_URL, EUNLOR_API_URL, or 127.0.0.1:EUNLOR_PORT)', defaultApiUrl())
  .option('--token <token>', 'Personal access token for --upload', process.env.EUNLOR_API_TOKEN)
  .option('--local', 'Use Kokoro + whisper.cpp + Ollama against the Harbour Leaf demo WebSocket', false)
  .action(async (opts: { suite: string; target: string; judge: string; fast?: boolean; judgeModel?: string; label?: string; targetName?: string; runsDir: string; runs?: number; maxCalls?: number; maxCallSeconds?: number; upload?: boolean; apiUrl?: string; token?: string; local?: boolean }) => {
    if (opts.local) {
      const { runDemoLocal } = await import('../run/demo-local.js');
      const result = await runDemoLocal({
        scenarioPath: opts.suite && !opts.suite.endsWith('/') ? opts.suite : undefined,
        runsDir: opts.runsDir,
        judge: opts.judge === 'mock' ? 'mock' : 'auto',
      });
      const s = result.report.summary;
      const rate = s.passRate === null ? 'n/a' : `${Math.round(s.passRate * 1000) / 10}%`;
      console.log(`[eunlor] demo-local done passRate=${rate} passed=${s.passed} failed=${s.failed} out=${result.outDir}`);
      console.log('[eunlor] open the dashboard (eunlor serve --mock) and look under Runs.');
      return;
    }
    const { runSuite } = await import('../run/suite.js');
    const judge = opts.judge === 'ollama' || opts.judge === 'auto' || opts.judge === 'mock' ? opts.judge : 'mock';
    const result = await runSuite({
      suitePath: opts.suite,
      target: opts.target,
      judge,
      fast: opts.fast,
      judgeModel: opts.judgeModel,
      label: opts.label,
      targetName: opts.targetName,
      runsDir: opts.runsDir,
      runs: opts.runs,
      maxCalls: opts.maxCalls,
      maxCallSeconds: opts.maxCallSeconds,
    });
    const s = result.report.summary;
    const rate = s.passRate === null ? 'n/a' : `${Math.round(s.passRate * 1000) / 10}%`;
    console.log(`[eunlor] suite done passRate=${rate} passed=${s.passed} failed=${s.failed} setup=${s.setupErrors} harness=${s.harnessErrors} out=${result.outDir}`);
    if (s.harnessErrors > 0 || (s.passRate !== null && s.passRate < 0 && false)) {
      process.exitCode = 1;
    }
    if (opts.upload) {
      // A local server with sign-in off accepts uploads without a token; a signed-in one answers 401.
      const token = opts.token ?? process.env.EUNLOR_API_TOKEN;
      const url = `${(opts.apiUrl ?? 'http://127.0.0.1:8080').replace(/\/$/, '')}/api/runs`;
      const { readFileSync } = await import('node:fs');
      const { join } = await import('node:path');
      const report = JSON.parse(readFileSync(join(result.outDir, 'report.json'), 'utf8'));
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ ...report, id: result.outDir.split(/[\\\/]/).pop() }),
      });
      if (!res.ok) {
        console.error(`[eunlor] upload failed ${res.status} ${await res.text()}${res.status === 401 ? ' (this server needs --token or EUNLOR_API_TOKEN)' : ''}`);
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
  .command('seed')
  .description('Import local run history from a seed directory into runs/')
  .option('--import <dir>', 'Seed directory to copy run folders from', 'seeds/local')
  .option('--out <dir>', 'Destination runs directory', 'runs')
  .option('--force', 'Overwrite run folders that already exist in the destination', false)
  .action(async (opts: { import: string; out: string; force?: boolean }) => {
    const { importLocalSeed } = await import('../run/local-seed.js');
    const result = importLocalSeed({
      seedDir: opts.import,
      runsDir: opts.out,
      overwrite: Boolean(opts.force),
    });
    if (result.missing) {
      console.error(`[eunlor] seed directory not found: ${opts.import}`);
      console.error('[eunlor] create seeds/local and copy run folders into it, or pass --import <dir>.');
      process.exitCode = 1;
      return;
    }
    if (result.imported.length) {
      console.log(`[eunlor] imported ${result.imported.length} run(s) into ${opts.out}: ${result.imported.join(', ')}`);
    }
    if (result.skipped.length) {
      console.log(`[eunlor] skipped ${result.skipped.length} existing run(s) (pass --force to overwrite)`);
    }
    if (!result.imported.length && !result.skipped.length) {
      console.log(`[eunlor] no run folders found in ${opts.import}`);
    }
  });

program
  .command('seed-demo')
  .description('Write a realistic week of suite reports under the runs directory for local demos and screenshots')
  .option('--out <dir>', 'Runs directory', 'runs')
  .action(async (opts: { out: string }) => {
    const { runSeedDemo } = await import('./seed-demo.js');
    await runSeedDemo(opts.out);
  });

program
  .command('report')
  .description('Write a static HTML leaderboard from suite report.json files (GitHub Pages ready)')
  .option('--leaderboard', 'Build the target comparison page', false)
  .option('--runs-dir <dir>', 'Root(s) to scan, comma-separated', 'runs,docs/examples')
  .option('--out <file>', 'Output HTML path', 'docs/leaderboard/index.html')
  .option('--no-reference', 'Omit mock / reference rows from the board')
  .action(async (opts: { leaderboard?: boolean; runsDir: string; out: string; reference?: boolean }) => {
    if (!opts.leaderboard) {
      console.error('[eunlor] report currently supports --leaderboard');
      process.exitCode = 1;
      return;
    }
    const { writeLeaderboard } = await import('../report/leaderboard.js');
    const roots = opts.runsDir.split(',').map((s) => s.trim()).filter(Boolean);
    const board = writeLeaderboard({ roots, outFile: opts.out, cwd: process.cwd(), includeReference: opts.reference });
    console.log(`[eunlor] leaderboard ${board.targets.length} target(s) from ${board.targets.reduce((n, t) => n + t.runs.length, 0)} report(s) → ${opts.out}`);
  });

program
  .command('tunnel')
  .description('Start an ngrok HTTPS tunnel and print PUBLIC_BASE_URL (for live Twilio calls)')
  .option('--port <port>', 'Local port to expose', process.env.PORT ?? '8080')
  .action(async (opts: { port: string }) => {
    const { runTunnel } = await import('./tunnel.js');
    await runTunnel({ port: Number(opts.port) });
  });

program
  .command('init')
  .description('Scaffold eunlor.config.json, .env.example, and a sample scenario')
  .argument('[dir]', 'Directory to initialise', '.')
  .action(async (dir: string) => {
    const { initProject, initNextSteps } = await import('./init.js');
    const target = dir || '.';
    const written = initProject(target);
    if (!written.length) {
      console.log('[eunlor] already initialised (existing files left untouched).');
      console.log(`[eunlor] ${initNextSteps(target).split('\n')[0]}`);
      return;
    }
    for (const file of written) console.log(`[eunlor] wrote ${file}`);
    for (const line of initNextSteps(target).split('\n')) console.log(`[eunlor] ${line}`);
  });

program
  .command('doctor')
  .description('Check ffmpeg, whisper.cpp, Kokoro, Ollama, and key env vars')
  .option('--local', 'Treat missing whisper.cpp / Kokoro / Ollama as failures (required for --local audio)', false)
  .action(async (opts: { local?: boolean }) => {
    const { runDoctor, printDoctor, doctorSucceeded } = await import('./doctor.js');
    const result = await runDoctor();
    printDoctor(result.rows, Boolean(opts.local));
    if (!doctorSucceeded(result.rows, Boolean(opts.local))) {
      console.error('[eunlor] doctor found problems. Fixes are printed above.');
      process.exitCode = 1;
    } else {
      const warned = result.rows.filter((r) => !r.ok && r.optional);
      if (warned.length) {
        console.log('[eunlor] doctor ok for mock mode. Local-stack warnings are above; run scripts/setup-local.sh then `eunlor doctor --local` before --local runs.');
      } else {
        console.log('[eunlor] doctor ok');
      }
    }
  });

program.parseAsync(process.argv).catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[eunlor] ${message}`);
  if (process.env.DEBUG || process.env.EUNLOR_DEBUG) {
    console.error(err);
  } else {
    console.error('[eunlor] re-run with EUNLOR_DEBUG=1 to see the stack.');
  }
  process.exitCode = 1;
});
