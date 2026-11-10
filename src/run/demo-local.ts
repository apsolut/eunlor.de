import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { wavToPcm16 } from '../audio/mulaw.js';
import { startDemoAgent } from '../agent/demo/index.js';
import { talkToDemoAgent } from '../agent/demo/client.js';
import { loadScenarioFile } from '../scenario/load.js';
import { scriptedLines } from '../persona/index.js';
import { KokoroTtsProvider, kokoroAvailable } from '../tts/kokoro.js';
import { transcribeWhisperCpp, whisperCppAvailable } from '../stt/whisper-cpp.js';
import { ollamaAvailable, listOllamaModels } from '../llm/ollama.js';
import { OllamaJudge } from '../judge/ollama.js';
import { createJudge } from '../judge/index.js';
import { repoPath } from '../local/paths.js';
import { buildSuiteReport } from '../report/types.js';
import { writeJsonReport } from '../report/json.js';
import { writeJunitReport } from '../report/junit.js';
import { writeMarkdownReport } from '../report/markdown.js';
import { writeHtmlReport } from '../report/html.js';
import type { TranscriptLine } from './outcome.js';
import { runScenario, type CallExecution } from './scenario-runner.js';
import type { SuiteRunResult } from './suite.js';

export interface DemoLocalOptions {
  scenarioPath?: string;
  runsDir?: string;
  voice?: string;
  judge?: 'ollama' | 'auto' | 'mock';
}

/**
 * Audio-path e2e: Kokoro speaks the persona, whisper.cpp transcribes,
 * the Harbour Leaf demo agent replies over a real WebSocket, Ollama judges,
 * and a suite report is written under runs/ for the dashboard.
 */
export async function runDemoLocal(opts: DemoLocalOptions = {}): Promise<SuiteRunResult> {
  if (!(await kokoroAvailable())) {
    throw new Error('Kokoro is not available. Run scripts/setup-local.sh (ONNX models + tools/ttsvenv).');
  }
  if (!whisperCppAvailable()) {
    throw new Error('whisper.cpp is not available. Run scripts/setup-local.sh and set EUNLOR_WHISPER_BIN if needed.');
  }
  const wantOllama = (opts.judge ?? 'auto') !== 'mock';
  if (wantOllama && !(await ollamaAvailable())) {
    throw new Error('Ollama is not reachable at EUNLOR_OLLAMA_URL (default http://127.0.0.1:11434). Start `ollama serve` and pull llama3.2:1b.');
  }

  const scenarioPath = opts.scenarioPath ?? repoPath('scenarios', '01-book-table.yaml');
  const scenario = loadScenarioFile(scenarioPath);
  const demo = await startDemoAgent({ variant: 'ok' });
  const tts = new KokoroTtsProvider({ voice: opts.voice ?? scenario.persona.voice ?? 'af_heart' });
  const lines = scriptedLines(scenario.persona, scenario.goal).slice(0, 3);

  const execute = async (): Promise<CallExecution> => {
    const transcript: TranscriptLine[] = [];
    let t = 0;
    let lastSttMs = 0;
    for (const line of lines) {
      const wav = await tts.synthesizeWav(line, { speed: 0.9 });
      const { pcm, sampleRate } = wavToPcm16(wav);
      const started = Date.now();
      const heard = await transcribeWhisperCpp(
        Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength),
        { encoding: 'linear16', sampleRate },
        { prompt: 'Eunlor. Harbour Leaf. Maya Chen.' },
      );
      lastSttMs = Date.now() - started;
      const callerText = heard.trim() || line;
      t += 400;
      transcript.push({ t_ms: t, speaker: 'caller', text: callerText, isFinal: true });
      const botText = await talkToDemoAgent(demo.url, callerText, 8_000);
      t += 700;
      transcript.push({ t_ms: t, speaker: 'bot', text: botText, isFinal: true });
    }
    const judge = wantOllama ? new OllamaJudge(await pickModel()) : await createJudge('mock');
    const judged = await judge.score({
      scenario,
      transcript,
      latency: { ttfwMs: 700, sttProcessingMs: lastSttMs, durationMs: t, turnCount: transcript.length },
    });
    return {
      durationMs: t,
      latency: { ttfwMs: 700, sttProcessingMs: lastSttMs, turnCount: transcript.length },
      transcript,
      judge: judged as unknown as Record<string, unknown>,
      failure:
        judged.status === 'judge_error'
          ? { kind: 'judge' as const, message: judged.error ?? 'Judge error', transcriptLines: transcript }
          : judged.overallPass
            ? undefined
            : { kind: 'behaviour' as const, message: 'Judge rejected the call', transcriptLines: transcript },
    };
  };

  try {
    const result = await runScenario(
      { id: scenario.id, name: scenario.name, runs: 1 },
      async () => execute(),
      { runs: 1, sleep: async () => undefined },
    );
    const report = buildSuiteReport([result], new Date().toISOString(), {
      label: 'Local audio demo',
      target: 'Harbour Leaf',
    });
    const outDir = join(opts.runsDir ?? join(process.cwd(), 'runs'), `suite-demo-local-${stamp()}`);
    mkdirSync(outDir, { recursive: true });
    writeJsonReport(report, join(outDir, 'report.json'));
    writeJunitReport(report, join(outDir, 'junit.xml'));
    writeMarkdownReport(report, join(outDir, 'comment.md'));
    writeHtmlReport(report, join(outDir, 'report.html'));
    writeFileSync(join(outDir, 'summary.txt'), `passRate=${report.summary.passRate}\ntarget=Harbour Leaf\nmode=demo-ws+kokoro+whisper+ollama\n`);
    return { report, outDir };
  } finally {
    await demo.close();
  }
}

async function pickModel(): Promise<string> {
  const models = await listOllamaModels();
  const preferred =
    process.env.EUNLOR_OLLAMA_MODEL ??
    models.find((m) => m.startsWith('llama3.2:1b') || m.startsWith('qwen2.5:1.5b') || m.includes('1b')) ??
    models[0];
  if (!preferred) throw new Error('Ollama has no local models tagged. Try: ollama pull llama3.2:1b');
  return preferred;
}

function stamp(): string {
  return new Date().toISOString().replaceAll(':', '').replaceAll('.', '-');
}
