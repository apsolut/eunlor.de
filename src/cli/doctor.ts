import { existsSync } from 'node:fs';
import { kokoroAvailable, kokoroOnnxAvailable, resolveKokoroOnnx } from '../tts/kokoro.js';
import { whisperCppAvailable, resolveWhisperCpp } from '../stt/whisper-cpp.js';
import { ollamaAvailable, listOllamaModels } from '../llm/ollama.js';
import { findExecutable } from '../local/detect.js';
import { existingRepoPath } from '../local/paths.js';

export interface DoctorRow {
  name: string;
  ok: boolean;
  detail: string;
  fix?: string;
  /** Local-stack tools are warnings unless `eunlor doctor --local`. */
  optional?: boolean;
}

export function doctorSucceeded(rows: DoctorRow[], local = false): boolean {
  return rows.every((r) => r.ok || (r.optional && !local));
}

export async function runDoctor(): Promise<{ ok: boolean; rows: DoctorRow[] }> {
  const rows: DoctorRow[] = [];

  const ffmpeg = findExecutable(['ffmpeg']);
  rows.push(
    ffmpeg
      ? { name: 'ffmpeg', ok: true, detail: ffmpeg }
      : { name: 'ffmpeg', ok: false, detail: 'not on PATH', fix: 'Install ffmpeg (apt install ffmpeg / brew install ffmpeg).' },
  );

  const whisper = resolveWhisperCpp();
  rows.push(
    whisperCppAvailable()
      ? { name: 'whisper.cpp', ok: true, detail: `${whisper.bin} · ${whisper.model}` }
      : {
          name: 'whisper.cpp',
          ok: false,
          optional: true,
          detail: 'binary or model missing (needed for --local audio)',
          fix: 'Run scripts/setup-local.sh (installs tools/whisper.cpp and models/ggml-tiny.en.bin).',
        },
  );

  const kokoro = resolveKokoroOnnx();
  const kokoroOk = await kokoroAvailable();
  rows.push(
    kokoroOk
      ? {
          name: 'Kokoro TTS',
          ok: true,
          detail: kokoroOnnxAvailable()
            ? `ONNX ${kokoro.model}`
            : `HTTP ${process.env.EUNLOR_KOKORO_URL ?? 'http://127.0.0.1:8880'}`,
        }
      : {
          name: 'Kokoro TTS',
          ok: false,
          optional: true,
          detail: 'ONNX files or HTTP server missing (needed for --local audio)',
          fix: 'Run scripts/setup-local.sh (creates tools/ttsvenv and models/kokoro).',
        },
  );

  const ollamaOk = await ollamaAvailable();
  if (!ollamaOk) {
    rows.push({
      name: 'Ollama',
      ok: false,
      optional: true,
      detail: 'not reachable at http://127.0.0.1:11434 (needed for --local / --judge ollama)',
      fix: 'Install Ollama, run `ollama serve`, then `ollama pull llama3.2:1b`.',
    });
  } else {
    const models = await listOllamaModels();
    rows.push({
      name: 'Ollama',
      ok: models.length > 0,
      optional: true,
      detail: models.length ? `models: ${models.join(', ')}` : 'reachable, but no models tagged',
      fix: models.length ? undefined : 'ollama pull llama3.2:1b',
    });
  }

  const secret = process.env.AUTH_SECRET?.trim();
  rows.push(
    secret && secret.length >= 32
      ? { name: 'AUTH_SECRET', ok: true, detail: `set (${secret.length} chars)` }
      : {
          name: 'AUTH_SECRET',
          ok: !process.env.EUNLOR_AUTH || process.env.EUNLOR_AUTH === 'off',
          detail: secret ? `too short (${secret.length} chars)` : 'unset (ok on loopback without EUNLOR_AUTH=on)',
          fix: 'Generate one: `openssl rand -base64 48` and put it in .env. Required when binding a public address.',
        },
  );

  for (const key of ['TWILIO_AUTH_TOKEN', 'TWILIO_ACCOUNT_SID', 'TWILIO_FROM_NUMBER', 'DEEPGRAM_API_KEY'] as const) {
    const val = process.env[key]?.trim();
    const liveNeeded = key === 'TWILIO_FROM_NUMBER' && Boolean(process.env.TWILIO_ACCOUNT_SID?.trim());
    rows.push({
      name: key,
      ok: true,
      optional: liveNeeded ? true : undefined,
      detail: val
        ? 'set'
        : liveNeeded
          ? 'unset (required for live Twilio calls)'
          : 'unset (ok for mock / local mode)',
    });
  }

  const publicBase = process.env.PUBLIC_BASE_URL?.trim();
  const twilioSidSet = Boolean(process.env.TWILIO_ACCOUNT_SID?.trim());
  rows.push({
    name: 'PUBLIC_BASE_URL',
    ok: true,
    optional: twilioSidSet ? true : undefined,
    detail: publicBase
      ? 'set'
      : twilioSidSet
        ? 'unset (required for live Twilio Media Streams; run `eunlor tunnel` or use an ngrok/cloudflared HTTPS URL)'
        : 'unset (ok for mock / local mode)',
  });

  const scenarios = existingRepoPath('scenarios', '01-book-table.yaml');
  rows.push(
    scenarios && existsSync(scenarios)
      ? { name: 'scenarios/', ok: true, detail: scenarios }
      : { name: 'scenarios/', ok: false, detail: 'no shipped suite in cwd', fix: 'Run `eunlor init` or clone the repo with the scenarios/ directory.' },
  );

  return { ok: doctorSucceeded(rows, false), rows };
}

export function printDoctor(rows: DoctorRow[], local = false): void {
  const width = Math.max(...rows.map((r) => r.name.length));
  for (const r of rows) {
    const mark = r.ok ? 'ok  ' : r.optional && !local ? 'warn' : 'FAIL';
    console.log(`${mark}  ${r.name.padEnd(width)}  ${r.detail}`);
    if (r.fix && !r.ok) console.log(`${''.padEnd(6 + width)}  → ${r.fix}`);
  }
}
