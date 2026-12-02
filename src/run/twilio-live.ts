/**
 * Live Twilio self-test: outbound call + inbound Harbour Leaf phone bot,
 * persona TTS, whisper.cpp transcript, and a local judge scorecard.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { startServer, type EunlorServer } from '../server.js';
import { loadScenarioFile } from '../scenario/load.js';
import { scriptedLines } from '../persona/index.js';
import { KokoroTtsProvider, kokoroAvailable } from '../tts/kokoro.js';
import { WhisperCppSttProvider, whisperCppAvailable } from '../stt/whisper-cpp.js';
import { createJudge } from '../judge/index.js';
import { repoPath } from '../local/paths.js';
import type { TranscriptEvent } from '../stt/types.js';
import type { TranscriptLine } from './outcome.js';
import {
  fetchTwilioBalance,
  hangupCall,
  loadTwilioConfig,
  startOutboundCall,
  updateIncomingNumberVoiceUrl,
  type TwilioBalance,
  type TwilioConfig,
} from '../telephony/twilio.js';
import type { CallSession } from '../telephony/media-stream.js';

export interface TwilioLiveOptions {
  to: string;
  publicBaseUrl: string;
  scenarioPath?: string;
  host?: string;
  port?: number;
  runsDir?: string;
  timeoutMs?: number;
  /** Twilio TimeLimit in seconds. Defaults to ceil(timeoutMs/1000). */
  timeLimitSec?: number;
  /** Attach the inbound Harbour Leaf phone bot (self-test only). */
  inboundBot?: boolean;
  harbourLeafUrl?: string;
  harbourLeafBrain?: 'rule' | 'ollama';
  harbourLeafModel?: string;
  /** When set, the number's Voice URL is pointed at /inbound/twiml for the call, then cleared. */
  phoneNumberSid?: string;
  judge?: 'mock' | 'ollama' | 'auto';
  spawnHarbourLeaf?: boolean;
  /**
   * Reuse an already-running Eunlor server (the dashboard) instead of starting
   * one. Its public URL must be the tunnel Twilio calls back on, and its STT
   * provider must be whisper.cpp. The server is left running afterwards.
   */
  server?: EunlorServer;
  onReady?: (info: { server: EunlorServer; callId: string; publicBaseUrl: string }) => void | Promise<void>;
  /** Called after scoring, while the dashboard server is still listening. */
  onBeforeClose?: (info: {
    server: EunlorServer;
    callId: string;
    runDir: string;
    connected: boolean;
  }) => void | Promise<void>;
}

export interface TwilioLiveResult {
  callId: string;
  callSid?: string;
  status: string;
  runDir: string;
  transcript: TranscriptLine[];
  transcriptExcerpt: string;
  latency?: { timeToFirstWordMs?: number; sttProcessingMs?: number };
  judge?: Record<string, unknown>;
  overallPass?: boolean;
  connected: boolean;
  selfCallRefused?: boolean;
  refusalMessage?: string;
  spend?: { before: TwilioBalance; after: TwilioBalance; delta: number };
  webhook?: string;
}

export async function runTwilioLiveCall(opts: TwilioLiveOptions): Promise<TwilioLiveResult> {
  if (!(await kokoroAvailable())) {
    throw new Error('Kokoro TTS is required for a live Twilio call. Run scripts/setup-local.sh.');
  }
  if (!whisperCppAvailable()) {
    throw new Error('whisper.cpp is required for a live Twilio call. Run scripts/setup-local.sh.');
  }

  const publicBaseUrl = opts.publicBaseUrl.replace(/\/$/, '');
  const runsDir = opts.runsDir ?? join(process.cwd(), 'runs');
  const scenarioPath = opts.scenarioPath ?? repoPath('scenarios', '01-book-table.yaml');
  const scenario = loadScenarioFile(scenarioPath);
  const lines = scriptedLines(scenario.persona, scenario.goal).slice(0, 3);
  const callId = randomUUID();
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const harbourLeafUrl = opts.harbourLeafUrl ?? 'ws://127.0.0.1:8765';
  const host = opts.host ?? '127.0.0.1';
  const port = opts.port ?? Number(process.env.PORT ?? 8080);

  const envForTwilio = { ...process.env, PUBLIC_BASE_URL: publicBaseUrl };
  const config = loadTwilioConfig(envForTwilio);

  let leaf: ChildProcess | undefined;
  const selfTest = Boolean(opts.inboundBot ?? opts.phoneNumberSid ?? opts.spawnHarbourLeaf);
  if (selfTest) {
    leaf = await spawnHarbourLeaf({
      url: harbourLeafUrl,
      brain: opts.harbourLeafBrain ?? 'ollama',
      model: opts.harbourLeafModel ?? process.env.EUNLOR_OLLAMA_MODEL ?? 'llama3.2:1b',
    });
  }

  const before = await fetchTwilioBalance(config).catch((err: Error) => {
    console.warn(`[twilio-live] could not read opening balance: ${err.message}`);
    return undefined;
  });

  const webhook = `${publicBaseUrl}/inbound/twiml`;
  let server: EunlorServer | undefined;
  const clearWebhook = async () => {
    if (!opts.phoneNumberSid) return;
    try {
      await updateIncomingNumberVoiceUrl(config, { phoneNumberSid: opts.phoneNumberSid, voiceUrl: '' });
      console.log('[twilio-live] inbound Voice URL cleared');
    } catch (err) {
      console.warn(`[twilio-live] could not clear Voice URL: ${err instanceof Error ? err.message : err}`);
    }
  };

  if (opts.phoneNumberSid) {
    await updateIncomingNumberVoiceUrl(config, { phoneNumberSid: opts.phoneNumberSid, voiceUrl: webhook });
    console.log(`[twilio-live] inbound Voice URL set to /inbound/twiml`);
  }

  const tts = new KokoroTtsProvider({ voice: scenario.persona.voice ?? 'af_heart' });
  const language = scenario.persona.language;
  const stt = new WhisperCppSttProvider({ endpointMs: 900, minUtteranceMs: 400, language });
  if (language) console.log(`[twilio-live] stt language=${language}`);


  let placed: { sid: string; status: string } | undefined;
  let selfCallRefused = false;
  let refusalMessage: string | undefined;
  try {
    const wantInbound = Boolean(opts.inboundBot ?? opts.phoneNumberSid);
    server = opts.server
      ? { ...opts.server, close: async () => undefined }
      : await startServer({
          host,
          port,
          runsDir,
          sttProvider: stt,
          publicBaseUrl,
          silenceMs: 30_000,
          inboundBot: wantInbound ? { harbourLeafUrl } : undefined,
        });

    opts.onReady?.({ server, callId, publicBaseUrl });

    const timeLimitSec = opts.timeLimitSec ?? Math.max(1, Math.ceil(timeoutMs / 1000));
    try {
      placed = await startOutboundCall(config, { to: opts.to, callId, timeLimitSec });
      console.log(`[twilio-live] placed call status=${placed.status} sid-set=${Boolean(placed.sid)}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isPlusOneBlocked(message)) {
        refusalMessage = `${message} Outbound calls to +1 numbers require an approved Business Primary Customer Profile when the account was created outside the US or Canada (see https://www.twilio.com/docs/errors/21216).`;
        console.error(`[twilio-live] Twilio blocked the +1 call: ${message}`);
        return await finalize({
          callId,
          runsDir,
          server,
          leaf,
          config,
          phoneNumberSid: opts.phoneNumberSid,
          webhook,
          before,
          connected: false,
          selfCallRefused: false,
          refusalMessage,
          status: 'blocked',
          callSid: undefined,
        });
      }
      if (isSelfCallRefusal(message, opts.to, config.fromNumber)) {
        selfCallRefused = true;
        refusalMessage = message;
        console.error(`[twilio-live] Twilio refused the self-call: ${message}`);
        return await finalize({
          callId,
          runsDir,
          server,
          leaf,
          config,
          phoneNumberSid: opts.phoneNumberSid,
          webhook,
          before,
          connected: false,
          selfCallRefused,
          refusalMessage,
          status: 'refused',
        });
      }
      throw err;
    }

    const session = await waitForSession(server, callId, 25_000);
    if (!session) {
      if (placed.sid) await hangupCall(config, placed.sid).catch(() => undefined);
      return await finalize({
        callId,
        runsDir,
        server,
        leaf,
        config,
        phoneNumberSid: opts.phoneNumberSid,
        webhook,
        before,
        connected: false,
        status: placed.status,
        callSid: placed.sid,
        refusalMessage: 'Media Stream never connected (call may have failed to answer).',
      });
    }

    if (opts.server) {
      // The dashboard server only knows a generic "Live call"; name it for the viewer.
      server.startLive({
        callId,
        scenario: scenario.name,
        persona: scenario.persona.name,
        target: 'Phone via Twilio',
        goals: (scenario.success ?? []).map((text, i) => ({ id: `s${i}`, text, status: 'pending' as const })),
      });
    }
    const deadline = Date.now() + timeoutMs;
    try {
      await playPersona({
        server,
        session,
        tts,
        lines,
        deadline,
      });
    } finally {
      if (placed.sid) {
        await hangupCall(config, placed.sid).catch((err: Error) => {
          console.warn(`[twilio-live] hangup: ${err.message}`);
        });
      }
    }

    await waitForFinalized(session, 20_000);
    const transcript = toLines(session.sink.events);
    const latency = session.latency.getSample() ?? undefined;
    const judgeKind = opts.judge ?? 'auto';
    const judge = await createJudge(judgeKind);
    const judged = await judge.score({
      scenario,
      transcript,
      latency: {
        ttfwMs: latency?.timeToFirstWordMs,
        sttProcessingMs: latency?.sttProcessingMs,
        durationMs: Date.now() - session.callStartMs,
        turnCount: transcript.length,
      },
    });

    const runDir = session.sink.getRunDir();
    writeFileSync(join(runDir, 'judge.json'), JSON.stringify(judged, null, 2));
    writeFileSync(
      join(runDir, 'report.json'),
      JSON.stringify(
        {
          callId,
          scenario: { id: scenario.id, name: scenario.name },
          target: 'Harbour Leaf (Twilio live)',
          transcript,
          latency,
          judge: judged,
          overallPass: judged.overallPass,
        },
        null,
        2,
      ),
    );
    writeFileSync(
      join(runDir, 'summary.txt'),
      [
        `callId=${callId}`,
        `connected=true`,
        `ttfwMs=${latency?.timeToFirstWordMs ?? 'n/a'}`,
        `overallPass=${judged.overallPass}`,
        `turns=${transcript.length}`,
      ].join('\n') + '\n',
    );

    await opts.onBeforeClose?.({ server, callId, runDir, connected: true });

    return await finalize({
      callId,
      runsDir,
      server,
      leaf,
      config,
      phoneNumberSid: opts.phoneNumberSid,
      webhook,
      before,
      connected: true,
      status: 'completed',
      callSid: placed.sid,
      runDir,
      transcript,
      latency,
      judge: judged as unknown as Record<string, unknown>,
      overallPass: judged.overallPass,
    });
  } catch (err) {
    if (placed?.sid) await hangupCall(config, placed.sid).catch(() => undefined);
    await clearWebhook();
    if (server) await closeServerSoon(server);
    if (leaf && leaf.pid) leaf.kill('SIGTERM');
    throw err;
  }
}

async function playPersona(opts: {
  server: EunlorServer;
  session: CallSession;
  tts: KokoroTtsProvider;
  lines: string[];
  deadline: number;
}): Promise<void> {
  const { server, session, tts, lines, deadline } = opts;
  // Give the inbound bot a moment to greet, then continue even if STT is late.
  await waitForBotTranscript(server, session, 0, Math.min(15_000, remaining(deadline)));
  for (const line of lines) {
    if (Date.now() >= deadline) break;
    const ev: TranscriptEvent = {
      callId: session.callId,
      speaker: 'caller',
      text: line,
      isFinal: true,
      t_ms: Date.now() - session.callStartMs,
      ts: new Date().toISOString(),
    };
    session.sink.push(ev);
    server.emitTranscript(ev);
    const afterMs = ev.t_ms;
    const mulaw = await tts.synthesize(line);
    server.mediaHandler.sendMulawFrames(session.ws, mulaw);
    console.log(`[twilio-live] persona: ${line}`);
    await waitForBotTranscript(server, session, afterMs, Math.min(25_000, remaining(deadline)));
  }
  await sleep(Math.min(1_500, remaining(deadline)));
}

function remaining(deadline: number): number {
  return Math.max(0, deadline - Date.now());
}

function waitForBotTranscript(
  server: EunlorServer,
  session: CallSession,
  afterMs: number,
  timeoutMs: number,
): Promise<boolean> {
  if (timeoutMs <= 0) return Promise.resolve(false);
  const already = session.sink.events.some((e) => e.speaker !== 'caller' && e.isFinal && e.t_ms >= afterMs && e.text.trim());
  if (already) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      unsub();
      resolve(false);
    }, timeoutMs);
    const unsub = server.onTranscript((ev) => {
      if (ev.callId !== session.callId) return;
      if (ev.speaker === 'caller' || !ev.isFinal || !ev.text.trim()) return;
      if (ev.t_ms < afterMs) return;
      clearTimeout(timer);
      unsub();
      resolve(true);
    });
  });
}

async function waitForSession(server: EunlorServer, callId: string, timeoutMs: number): Promise<CallSession | undefined> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const hit = server.mediaHandler.getSessions().find((s) => s.callId === callId);
    if (hit) return hit;
    await sleep(100);
  }
  return undefined;
}

async function waitForFinalized(session: CallSession, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (session.endedBy && !session.finalizing) return;
    if (session.finalizing) {
      const leftover = Math.max(0, timeoutMs - (Date.now() - start));
      await Promise.race([session.finalizing, sleep(leftover)]);
      return;
    }
    await sleep(100);
  }
}

async function closeServerSoon(server: { close: () => Promise<void> }, ms = 5_000): Promise<void> {
  await Promise.race([server.close().catch(() => undefined), sleep(ms)]);
}

function toLines(events: TranscriptEvent[]): TranscriptLine[] {
  return events
    .filter((e) => e.isFinal && e.text.trim())
    .map((e) => ({ t_ms: e.t_ms, speaker: e.speaker, text: e.text, isFinal: e.isFinal }));
}

export function isPlusOneBlocked(message: string): boolean {
  return /\(21216\)|Account not allowed to call|Call blocked by Twilio/i.test(message);
}

export function isSelfCallRefusal(message: string, to: string, fromNumber: string): boolean {
  if (to.replace(/\s/g, '') !== fromNumber.replace(/\s/g, '')) return false;
  return /cannot be (created|completed)|same.*number|from and to|loop|is not a valid|forbidden|21604|21215|21210/i.test(
    message,
  );
}

async function finalize(opts: {
  callId: string;
  runsDir: string;
  server: EunlorServer;
  leaf?: ChildProcess;
  config: TwilioConfig;
  phoneNumberSid?: string;
  webhook: string;
  before?: TwilioBalance;
  connected: boolean;
  status: string;
  callSid?: string;
  runDir?: string;
  transcript?: TranscriptLine[];
  latency?: { timeToFirstWordMs?: number; sttProcessingMs?: number };
  judge?: Record<string, unknown>;
  overallPass?: boolean;
  selfCallRefused?: boolean;
  refusalMessage?: string;
}): Promise<TwilioLiveResult> {
  if (opts.phoneNumberSid) {
    try {
      await updateIncomingNumberVoiceUrl(opts.config, { phoneNumberSid: opts.phoneNumberSid, voiceUrl: '' });
      console.log('[twilio-live] inbound Voice URL cleared');
    } catch (err) {
      console.warn(`[twilio-live] could not clear Voice URL: ${err instanceof Error ? err.message : err}`);
    }
  }

  await closeServerSoon(opts.server);
  if (opts.leaf && opts.leaf.pid) {
    opts.leaf.kill('SIGTERM');
  }

  const after = await fetchTwilioBalance(opts.config).catch(() => undefined);
  let spend: TwilioLiveResult['spend'];
  if (opts.before && after) {
    spend = { before: opts.before, after, delta: Number((opts.before.balance - after.balance).toFixed(4)) };
    console.log(`[twilio-live] spend=${spend.delta} ${after.currency} (cap 1.50)`);
  }

  const runDir = opts.runDir ?? join(opts.runsDir, opts.callId);
  mkdirSync(runDir, { recursive: true });
  const transcript = opts.transcript ?? [];
  return {
    callId: opts.callId,
    callSid: opts.callSid,
    status: opts.status,
    runDir,
    transcript,
    transcriptExcerpt: transcript
      .slice(0, 6)
      .map((l) => `${l.speaker}: ${l.text}`)
      .join('\n'),
    latency: opts.latency,
    judge: opts.judge,
    overallPass: opts.overallPass,
    connected: opts.connected,
    selfCallRefused: opts.selfCallRefused,
    refusalMessage: opts.refusalMessage,
    spend,
    webhook: opts.webhook,
  };
}

export async function spawnHarbourLeaf(opts: {
  url: string;
  brain: 'rule' | 'ollama';
  model: string;
}): Promise<ChildProcess | undefined> {
  const parsed = new URL(opts.url);
  const host = parsed.hostname;
  const port = Number(parsed.port || 8765);
  if (await portOpen(host, port)) {
    console.log(`[twilio-live] Harbour Leaf already listening on ${host}:${port}`);
    return undefined;
  }
  const python = repoPath('tools', 'pipecatvenv', 'bin', 'python');
  const bot = repoPath('examples', 'pipecat-harbour-leaf', 'bot.py');
  if (!existsSync(python) || !existsSync(bot)) {
    throw new Error('Harbour Leaf venv or bot.py is missing. See examples/pipecat-harbour-leaf/README.md.');
  }
  const child = spawn(python, ['-u', bot, '--host', host, '--port', String(port), '--brain', opts.brain, '--model', opts.model], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const ready = await waitForOutput(child, /listening on/i, 15_000);
  if (!ready) {
    child.kill('SIGTERM');
    throw new Error('Harbour Leaf bot did not start listening in time');
  }
  console.log(`[twilio-live] Harbour Leaf started brain=${opts.brain} model=${opts.model}`);
  return child;
}

function portOpen(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    import('node:net')
      .then(({ createConnection }) => {
        const sock = createConnection({ host, port, timeout: 500 });
        sock.once('connect', () => {
          sock.destroy();
          resolve(true);
        });
        sock.once('error', () => resolve(false));
        sock.once('timeout', () => {
          sock.destroy();
          resolve(false);
        });
      })
      .catch(() => resolve(false));
  });
}

function waitForOutput(child: ChildProcess, pattern: RegExp, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeoutMs);
    const onData = (buf: Buffer) => {
      const text = buf.toString('utf8');
      process.stdout.write(text);
      if (pattern.test(text)) {
        clearTimeout(timer);
        child.stdout?.off('data', onData);
        child.stderr?.off('data', onData);
        resolve(true);
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
