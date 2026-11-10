import { mkdirSync, writeFileSync, copyFileSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { startServer } from '../server.js';
import { runMockTwilioClient } from '../mock/twilio-client.js';
import { WhisperCppSttProvider, whisperCppAvailable } from '../stt/whisper-cpp.js';
import { KokoroTtsProvider, kokoroAvailable } from '../tts/kokoro.js';
import { pcm16ToWav, wavToPcm16 } from '../audio/mulaw.js';
import { resamplePcm16 } from '../audio/resample.js';
import { ollamaAvailable, listOllamaModels, OllamaLlmProvider } from '../llm/ollama.js';
import type { TranscriptEvent } from '../stt/types.js';
import { repoPath } from '../local/paths.js';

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
  judge?: { pass: boolean; reason: string; raw: string };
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
  const wav24 = await tts.synthesizeWav(text);
  const { pcm, sampleRate } = wavToPcm16(wav24);
  const pcm8k = resamplePcm16(pcm, sampleRate, 8000);
  const wav8k = pcm16ToWav(pcm8k, 8000);

  const server = await startServer({
    host: opts.host ?? '127.0.0.1',
    port: opts.port ?? 0,
    runsDir,
    sttProvider: new WhisperCppSttProvider(),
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
  const transcriptText = merged
    .filter((e) => e.isFinal)
    .map((e) => e.text)
    .join(' ')
    .trim();
  const transcriptPath = join(runDir, 'transcript.txt');
  mkdirSync(runDir, { recursive: true });
  writeFileSync(transcriptPath, transcriptText + '\n');
  const personaWavPath = join(runDir, 'persona.wav');
  writeFileSync(personaWavPath, wav24);

  const models = await listOllamaModels();
  const preferred =
    process.env.EUNLOR_OLLAMA_MODEL ??
    models.find((m) => m.startsWith('llama3.2:1b') || m.startsWith('qwen2.5:1.5b') || m.includes('1b')) ??
    models[0];
  if (!preferred) throw new Error('Ollama has no local models tagged');
  const llm = new OllamaLlmProvider({ model: preferred });
  const raw = await llm.complete(
    `You are a strict evaluation judge. Read the transcript of a phone call.\nTranscript:\n"""${transcriptText}"""\n\nThe caller intended to say: "${text}"\n\nReply with ONLY compact JSON: {"pass":true|false,"reason":"one short sentence"}. pass=true if the transcript is recognizable English about booking or asking for help (minor misspellings are ok).`,
    {
      system: 'You output only valid JSON. No markdown.',
    },
  );
  const judge = parseJudge(raw);
  writeFileSync(join(runDir, 'judge.json'), JSON.stringify({ model: preferred, ...judge }, null, 2));

  const exampleDir = opts.exampleDir ?? repoPath('docs', 'examples', 'local-e2e');
  mkdirSync(exampleDir, { recursive: true });
  copyFileSync(personaWavPath, join(exampleDir, 'persona.wav'));
  if (existsSync(join(runDir, 'inbound.wav'))) {
    copyFileSync(join(runDir, 'inbound.wav'), join(exampleDir, 'inbound.wav'));
  }
  copyFileSync(transcriptPath, join(exampleDir, 'transcript.txt'));
  writeFileSync(join(exampleDir, 'judge.json'), JSON.stringify({ model: preferred, ...judge }, null, 2));
  writeFileSync(
    join(exampleDir, 'README.md'),
    `# Local e2e example\n\n- Persona line: ${text}\n- Transcript: ${transcriptText}\n- Judge: ${judge.pass ? 'pass' : 'fail'} — ${judge.reason}\n`,
  );

  return {
    callId,
    runDir,
    transcriptText,
    events,
    wavPath: personaWavPath,
    transcriptPath,
    judge,
  };
}

function parseJudge(raw: string): { pass: boolean; reason: string; raw: string } {
  const match = raw.match(/\{[\s\S]*\}/);
  if (!match) return { pass: false, reason: 'judge did not return JSON', raw };
  try {
    const json = JSON.parse(match[0]) as { pass?: boolean; reason?: string };
    return { pass: Boolean(json.pass), reason: String(json.reason || (json.pass ? 'Transcript is recognizable English.' : 'Judge rejected the transcript.')), raw };
  } catch {
    return { pass: false, reason: 'judge JSON did not parse', raw };
  }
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
