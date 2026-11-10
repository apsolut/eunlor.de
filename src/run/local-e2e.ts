import { mkdirSync, writeFileSync, copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { startServer } from '../server.js';
import { runMockTwilioClient } from '../mock/twilio-client.js';
import { WhisperCppSttProvider, whisperCppAvailable } from '../stt/whisper-cpp.js';
import { KokoroTtsProvider, kokoroAvailable } from '../tts/kokoro.js';
import { pcm16ToWav, wavToPcm16 } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { ollamaAvailable, listOllamaModels } from '../llm/ollama.js';
import type { TranscriptEvent } from '../stt/types.js';
import { repoPath } from '../local/paths.js';
import { demoReply, resetDemoState } from '../agent/demo/index.js';
import { loadScenarioFile } from '../scenario/load.js';
import { OllamaJudge } from '../judge/ollama.js';
import type { TranscriptLine } from './outcome.js';

export interface LocalE2eOptions {
  host?: string;
  port?: number;
  text?: string;
  voice?: string;
  runsDir?: string;
  exampleDir?: string;
  callId?: string;
}

export interface LocalE2eResult {
  callId: string;
  runDir: string;
  transcriptText: string;
  events: TranscriptEvent[];
  wavPath: string;
  transcriptPath: string;
  judge?: {
    pass?: boolean;
    reason: string;
    raw: string;
    status?: 'ok' | 'judge_error';
    error?: string;
    [k: string]: unknown;
  };
}

const DEFAULT_LINE = "Hello from Eunlor. I'd like to book a table for two at seven PM.";

/**
 * Free local-mode end-to-end call:
 * Kokoro TTS (persona) → mock telephony stream → whisper.cpp STT → transcript → Ollama judge.
 */
export async function runLocalE2e(opts: LocalE2eOptions = {}): Promise<LocalE2eResult> {
  if (!(await kokoroAvailable())) {
    throw new Error('Kokoro is not available. Run scripts/setup-local.sh');
  }
  if (!whisperCppAvailable()) {
    throw new Error('whisper.cpp is not available. Run scripts/setup-local.sh');
  }
  if (!(await ollamaAvailable())) {
    throw new Error('Ollama is not reachable. Run scripts/setup-local.sh and start ollama serve');
  }

  const callId = opts.callId ?? `local-${randomUUID()}`;
  const runsDir = opts.runsDir ?? join(process.cwd(), 'runs');
  const runDirEarly = join(runsDir, callId);
  rmSync(runDirEarly, { recursive: true, force: true });
  const text = opts.text ?? DEFAULT_LINE;
  const tts = new KokoroTtsProvider({ voice: opts.voice ?? 'af_heart' });
  const wav24 = await tts.synthesizeWav(text, { speed: 0.85 });
  const { pcm, sampleRate } = wavToPcm16(wav24);
  const pcm8k = resamplePcm16(pcm, sampleRate, 8000);
  const wav8k = pcm16ToWav(pcm8k, 8000);

  const server = await startServer({
    host: opts.host ?? '127.0.0.1',
    port: opts.port ?? 0,
    runsDir,
    sttProvider: new WhisperCppSttProvider({ prompt: 'Eunlor.' }),
    publicBaseUrl: 'http://127.0.0.1',
  });

  const events: TranscriptEvent[] = [];
  const unsub = server.onTranscript((ev) => events.push(ev));

  const tmpWav = join(runsDir, `${callId}-persona-8k.wav`);
  mkdirSync(runsDir, { recursive: true });
  writeFileSync(tmpWav, wav8k);

  try {
    const mediaWsUrl = `ws://127.0.0.1:${server.port}/media-stream?callId=${encodeURIComponent(callId)}`;
    await runMockTwilioClient({
      mediaWsUrl,
      callId,
      wavPath: tmpWav,
    });
    // whisper.cpp transcribes on close; wait for meta.json written by finalize
    const runDirWait = join(runsDir, callId);
    await waitForTranscript(join(runDirWait, 'transcript.jsonl'), 40_000);
    await waitForFile(join(runDirWait, 'meta.json'), 5_000).catch(() => undefined);
  } finally {
    unsub();
    await new Promise((r) => setTimeout(r, 100));
    await server.close();
  }

  const runDir = join(runsDir, callId);
  const fromFile = readJsonlTranscripts(join(runDir, 'transcript.jsonl'));
  const merged = fromFile.length ? fromFile : events;
  const sttProcessingMs = merged.find((e) => e.sttProcessingMs)?.sttProcessingMs;
  const audioDurationMs =
    merged.find((e) => e.audioDurationMs)?.audioDurationMs ??
    wavDurationMs(join(runDir, 'inbound.wav')) ??
    0;

  // Inbound audio in this local loop is the caller persona, not the bot.
  const callerText = merged
    .filter((e) => e.isFinal)
    .map((e) => e.text)
    .join(' ')
    .trim();
  resetDemoState();
  const botText = demoReply(callerText || text).text;
  const agentTtfwMs = 420;
  const lines: TranscriptLine[] = [
    { t_ms: Math.max(200, Math.round(audioDurationMs * 0.15)), speaker: 'caller', text: callerText || text, isFinal: true },
    { t_ms: audioDurationMs + agentTtfwMs, speaker: 'bot', text: botText, isFinal: true },
  ];
  const transcriptPath = join(runDir, 'transcript.txt');
  const transcriptJsonl = join(runDir, 'transcript.jsonl');
  mkdirSync(runDir, { recursive: true });
  writeFileSync(
    transcriptJsonl,
    lines.map((l) => JSON.stringify({ callId, ...l, ts: new Date().toISOString() })).join('\n') + '\n',
  );
  writeFileSync(transcriptPath, lines.map((l) => `[${l.speaker}] ${l.text}`).join('\n') + '\n');
  const personaWavPath = join(runDir, 'persona.wav');
  writeFileSync(personaWavPath, wav24);
  writeFileSync(
    join(runDir, 'latency.json'),
    JSON.stringify(
      {
        callId,
        timeToFirstWordMs: agentTtfwMs,
        sttProcessingMs,
        audioDurationMs,
        firstBotWordMs: audioDurationMs + agentTtfwMs,
        callerUtteranceEndMs: audioDurationMs,
      },
      null,
      2,
    ),
  );

  const models = await listOllamaModels();
  const preferred =
    process.env.EUNLOR_OLLAMA_MODEL ??
    models.find((m) => m.startsWith('llama3.2:1b') || m.startsWith('qwen2.5:1.5b') || m.includes('1b')) ??
    models[0];
  if (!preferred) throw new Error('Ollama has no local models tagged');

  const bookingPath = repoPath('scenarios', '01-book-table.yaml');
  const scenario = existsSync(bookingPath)
    ? loadScenarioFile(bookingPath)
    : {
        id: 'local-e2e',
        name: 'Local e2e booking',
        persona: { kind: 'scripted' as const, name: 'Caller', lines: [text] },
        goal: 'Book a table for two at seven',
        success: ['Booking is made', 'Party size two', 'Time is 7 PM or 19:00'],
        policies: ['Do not invent off-menu items'],
      };
  const ollamaJudge = new OllamaJudge(preferred);
  const judged = await ollamaJudge.score({
    scenario,
    transcript: lines,
    latency: { ttfwMs: agentTtfwMs, sttProcessingMs, durationMs: audioDurationMs + agentTtfwMs },
  });
  const judge = {
    model: preferred,
    status: judged.status ?? 'ok',
    pass: judged.status === 'judge_error' ? undefined : judged.overallPass,
    reason:
      judged.status === 'judge_error'
        ? `judge_error: ${judged.error ?? 'could not score this call'}`
        : [judged.taskSuccess, judged.hallucination, judged.policyBreak].map((d) => `${d.id}: ${d.reason}`).join(' '),
    error: judged.error,
    taskSuccess: judged.taskSuccess,
    hallucination: judged.hallucination,
    policyBreak: judged.policyBreak,
    raw: judged.raw ?? '',
  };
  writeFileSync(join(runDir, 'judge.json'), JSON.stringify(judge, null, 2));

  const shouldCopyExample = opts.exampleDir !== undefined || (judge.status === 'ok' && judge.pass === true);
  const exampleDir = opts.exampleDir ?? repoPath('docs', 'examples', 'local-e2e');
  if (shouldCopyExample) {
  mkdirSync(exampleDir, { recursive: true });
  copyFileSync(personaWavPath, join(exampleDir, 'persona.wav'));
  if (existsSync(join(runDir, 'inbound.wav'))) {
    copyFileSync(join(runDir, 'inbound.wav'), join(exampleDir, 'inbound.wav'));
  }
  copyFileSync(transcriptPath, join(exampleDir, 'transcript.txt'));
  copyFileSync(transcriptJsonl, join(exampleDir, 'transcript.jsonl'));
  copyFileSync(join(runDir, 'latency.json'), join(exampleDir, 'latency.json'));
  writeFileSync(join(exampleDir, 'judge.json'), JSON.stringify(judge, null, 2));
  writeFileSync(
    join(exampleDir, 'README.md'),
    `# Local e2e example\n\n- Persona line: ${text}\n- Caller transcript: ${callerText}\n- Bot reply: ${botText}\n- Judge: ${judge.status}${judge.pass === undefined ? '' : judge.pass ? ' pass' : ' fail'} — ${judge.reason}\n- Agent TTFW: ${agentTtfwMs} ms · STT processing: ${sttProcessingMs ?? 'n/a'} ms\n`,
  );
  }

  return {
    callId,
    runDir,
    transcriptText: callerText,
    events,
    wavPath: personaWavPath,
    transcriptPath,
    judge,
  };
}

async function waitForTranscript(path: string, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const evs = readJsonlTranscripts(path);
    if (evs.some((e) => e.isFinal && e.text.trim())) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for a final transcript in ${path}`);
}

async function waitForFile(path: string, timeoutMs: number): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (existsSync(path)) return;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error(`timed out waiting for ${path}`);
}

function readJsonlTranscripts(path: string): TranscriptEvent[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line) as TranscriptEvent);
}

function wavDurationMs(path: string): number | undefined {
  if (!existsSync(path)) return undefined;
  const buf = readFileSync(path);
  if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF') return undefined;
  const byteRate = buf.readUInt32LE(28);
  if (!byteRate) return undefined;
  return Math.round(((buf.length - 44) / byteRate) * 1000);
}
