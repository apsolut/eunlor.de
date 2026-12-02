/**
 * Which call targets can run on this machine right now, and what is missing.
 * Reports whether a key is set, never its value. Used by the dashboard and `eunlor doctor`.
 */
import { existsSync } from 'node:fs';
import { kokoroAvailable } from '../tts/kokoro.js';
import { whisperCppAvailable } from '../stt/whisper-cpp.js';
import { ollamaAvailable } from '../llm/ollama.js';
import { repoPath } from '../local/paths.js';

export type TargetKind = 'mock' | 'demo' | 'phone' | 'vapi' | 'livekit' | 'ws';

export interface KeyStatus {
  name: string;
  set: boolean;
  /** Only needed for some uses; shown as optional. */
  optional?: boolean;
}

export interface TargetReadiness {
  kind: TargetKind;
  label: string;
  ready: boolean;
  /** Real calls that can cost money on a third-party account. */
  paid: boolean;
  keys: KeyStatus[];
  /** Human-readable reasons the target is not ready. */
  missing: string[];
  /** Short note shown under the option. */
  note: string;
}

export interface Probes {
  kokoro: boolean;
  whisper: boolean;
  ollama: boolean;
  chrome: boolean;
  livekitServer: boolean;
  livekitAgent: boolean;
}

export async function detectProbes(): Promise<Probes> {
  const [kokoro, ollama] = await Promise.all([kokoroAvailable().catch(() => false), ollamaAvailable().catch(() => false)]);
  let chrome = false;
  try {
    chrome = Boolean((await import('../adapters/vapi-web-driver.js')).findChrome());
  } catch {
    chrome = false;
  }
  let livekitServer = false;
  try {
    livekitServer = Boolean((await import('./livekit-target.js')).existingBinary());
  } catch {
    livekitServer = false;
  }
  return {
    kokoro,
    whisper: whisperCppAvailable(),
    ollama,
    chrome,
    livekitServer,
    livekitAgent: existsSync(repoPath('tools', 'livekitvenv', 'bin', 'python')) && existsSync(repoPath('examples', 'livekit-harbour-leaf', 'agent.py')),
  };
}

function key(env: NodeJS.ProcessEnv, name: string, optional = false): KeyStatus {
  return { name, set: Boolean(env[name]?.trim()), optional };
}

const SETUP_HINT = 'Run scripts/setup-local.sh (on Windows, inside WSL2) to install Kokoro and whisper.cpp.';

export function evaluateReadiness(env: NodeJS.ProcessEnv, probes: Probes): TargetReadiness[] {
  const audio = (): string[] => {
    const m: string[] = [];
    if (!probes.kokoro) m.push(`Kokoro TTS not found. ${SETUP_HINT}`);
    if (!probes.whisper) m.push(`whisper.cpp not found. ${SETUP_HINT}`);
    return m;
  };

  const phoneKeys = [
    key(env, 'TWILIO_ACCOUNT_SID'),
    key(env, 'TWILIO_AUTH_TOKEN'),
    key(env, 'TWILIO_FROM_NUMBER'),
    key(env, 'PUBLIC_BASE_URL'),
  ];
  const phoneMissing = [
    ...phoneKeys.filter((k) => !k.set).map((k) => `${k.name} is not set in .env`),
    ...audio(),
  ];
  if (!env.PUBLIC_BASE_URL?.trim()) phoneMissing.push('Start a tunnel (ngrok http 8080) and put its https URL in PUBLIC_BASE_URL');

  const vapiKeys = [key(env, 'VAPI_PUBLIC_KEY'), key(env, 'VAPI_ASSISTANT_ID', true)];
  const vapiMissing = [
    ...(vapiKeys[0]!.set ? [] : ['VAPI_PUBLIC_KEY is not set in .env (the public key, not the private one)']),
    ...(probes.chrome ? [] : ['Chrome or Chromium not found (set EUNLOR_CHROME_PATH)']),
    ...audio(),
  ];

  const lkMissing = [
    ...(probes.livekitServer ? [] : ['livekit-server not found (install the official binary, or set EUNLOR_LIVEKIT_BIN)']),
    ...(probes.livekitAgent ? [] : ['LiveKit demo agent venv missing (tools/livekitvenv, see examples/livekit-harbour-leaf/README.md)']),
    ...audio(),
  ];

  return [
    { kind: 'mock', label: 'Mock (in-process Harbour Leaf)', ready: true, paid: false, keys: [], missing: [], note: 'No keys, $0. Scripted, not a real agent.' },
    { kind: 'demo', label: 'Demo WebSocket agent', ready: true, paid: false, keys: [], missing: [], note: 'Starts the local Harbour Leaf demo agent. $0.' },
    {
      kind: 'phone',
      label: 'Phone number (Twilio)',
      ready: phoneMissing.length === 0,
      paid: true,
      keys: phoneKeys,
      missing: phoneMissing,
      note: 'Places one real call through your Twilio account. Billed by Twilio; EU numbers work, +1 numbers are blocked on many accounts.',
    },
    {
      kind: 'vapi',
      label: 'VAPI assistant',
      ready: vapiMissing.length === 0,
      paid: true,
      keys: vapiKeys,
      missing: vapiMissing,
      note: 'One real web call to a VAPI assistant, capped at 60 s. Uses your VAPI credits.',
    },
    {
      kind: 'livekit',
      label: 'LiveKit (local dev server)',
      ready: lkMissing.length === 0,
      paid: false,
      keys: [key(env, 'LIVEKIT_URL', true), key(env, 'LIVEKIT_API_KEY', true), key(env, 'LIVEKIT_API_SECRET', true)],
      missing: lkMissing,
      note: 'Starts livekit-server --dev and the local agent. $0. Keys are only needed for a non-local server.',
    },
    {
      kind: 'ws',
      label: 'WebSocket agent (ws:// URL)',
      ready: true,
      paid: false,
      keys: [],
      missing: [],
      note: 'Any agent that speaks the Pipecat JSON dialect on a ws:// or wss:// URL.',
    },
  ];
}

export interface SetupRow {
  name: string;
  ok: boolean;
  detail: string;
}

/** Judge and audio tooling rows for the Setup page. */
export function evaluateTooling(probes: Probes): SetupRow[] {
  return [
    { name: 'Kokoro TTS', ok: probes.kokoro, detail: probes.kokoro ? 'available' : 'not found' },
    { name: 'whisper.cpp', ok: probes.whisper, detail: probes.whisper ? 'available' : 'not found' },
    { name: 'Ollama judge', ok: probes.ollama, detail: probes.ollama ? 'reachable (judge defaults to auto)' : 'not reachable (judge falls back to the rule-based mock judge)' },
    { name: 'Chrome / Chromium', ok: probes.chrome, detail: probes.chrome ? 'found (VAPI calls)' : 'not found (needed for VAPI)' },
    { name: 'livekit-server', ok: probes.livekitServer, detail: probes.livekitServer ? 'found' : 'not found' },
  ];
}

export function isValidE164(n: string): boolean {
  return /^\+[1-9]\d{6,14}$/.test(n);
}
