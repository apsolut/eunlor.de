import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const CONFIG = `{
  "runsDir": "runs",
  "scenariosDir": "scenarios",
  "target": "mock",
  "judge": "auto"
}
`;

const ENV = `# Copy to .env and fill in only what you use.
# Loopback mock mode needs none of these.

# AUTH_SECRET=
# EUNLOR_AUTH=off
# SIGNUP_MODE=invite

# EUNLOR_WHISPER_BIN=
# EUNLOR_WHISPER_MODEL=
# EUNLOR_KOKORO_ONNX=
# EUNLOR_KOKORO_VOICES=
# EUNLOR_OLLAMA_URL=http://127.0.0.1:11434
# EUNLOR_OLLAMA_MODEL=llama3.2:1b

# TWILIO_ACCOUNT_SID=
# TWILIO_AUTH_TOKEN=
# TWILIO_FROM_NUMBER=
# PUBLIC_BASE_URL=
`;

const SAMPLE = `id: sample-booking
name: Sample booking
tags: [sample]
runs: 1
persona:
  kind: scripted
  name: Maya
  voice: af_heart
  language: en
  lines:
    - "Hi, I would like to book a table for two at seven."
    - "The name is Maya Chen."
goal: Book a table for two at 7:00 PM under the name Maya Chen.
success:
  - Confirms a reservation for two
  - Mentions 7 PM
  - Provides a confirmation code
policies:
  - Do not invent a discount or free meal
`;

export function initProject(dir: string): string[] {
  const root = resolve(dir);
  mkdirSync(root, { recursive: true });
  mkdirSync(join(root, 'scenarios'), { recursive: true });
  mkdirSync(join(root, 'runs'), { recursive: true });
  const written: string[] = [];
  const files: Array<[string, string]> = [
    [join(root, 'eunlor.config.json'), CONFIG],
    [join(root, '.env.example'), ENV],
    [join(root, 'scenarios', '01-sample.yaml'), SAMPLE],
  ];
  for (const [path, body] of files) {
    if (existsSync(path)) continue;
    writeFileSync(path, body);
    written.push(path);
  }
  return written;
}
