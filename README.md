# Eunlor

Open-source **test-and-eval harness** for voice/chat AI agents.

The name comes from Eunomia, the Greek goddess of good order and fair law, and is pronounced YOON-lor.

Week 1 goal: place an outbound call to a target bot and stream a **live transcript**.

> **Status (Weeks 1–3 local):** mock and free local-mode e2e, 20 YAML scenarios, mock/Ollama judges, the Harbour Leaf demo agent, a dark reports dashboard, website-widget and Vapi / ElevenLabs / Pipecat adapters (mock-server tested), and a GitHub Actions eval workflow. Hosted Twilio/Deepgram still need keys. No paid API calls are required for local mock mode.

## Quick start (mock, zero credentials)

```bash
pnpm install
pnpm test
pnpm build
pnpm exec tsx src/cli/index.ts call --mock
# after ./scripts/setup-local.sh:
# pnpm exec tsx src/cli/index.ts call --local
# or after build:
eunlor call --mock
# (or: node dist/cli/index.js call --mock)
```

Artifacts land in `runs/<callId>/` (`transcript.jsonl`, `inbound.wav`, `meta.json`, optional `latency.json`).

Live transcript while the server is up:

- SSE: `GET /transcripts`
- WS: `/live`
- Health: `GET /health`
- Dashboard: `GET /dashboard` (also `/dashboard/live`, `/dashboard/scenarios`, `/dashboard/call-my-agent`)

```bash
pnpm exec tsx src/cli/index.ts serve --mock --port 8080
# open http://127.0.0.1:8080/dashboard
```

Visual QA screenshots (1440 and 390) land in `docs/screenshots/` via `pnpm exec tsx scripts/screenshot-dashboard.ts`.


## Free local mode ($0, no API keys)

Install small local tools once (whisper.cpp `base.en` when present, otherwise `tiny.en`, plus a prompt so “Eunlor” transcribes more reliably; Kokoro ONNX int8; Ollama `llama3.2:1b`):

```bash
./scripts/setup-local.sh
pnpm exec tsx src/cli/index.ts call --local
```

This runs a real loop: **Kokoro TTS** speaks a persona line, the mock telephony stream carries that audio, **whisper.cpp** transcribes it, and **Ollama** judges the transcript. Artifacts land in `runs/<callId>/` (`persona.wav`, `inbound.wav`, `transcript.txt`, `judge.json`) and are copied to `docs/examples/local-e2e/`.

Optional Docker sidecars for Kokoro HTTP + Ollama (weights must already be in `./models` from the setup script):

```bash
docker compose --profile local up --build
```

The live adapter tests skip automatically when a binary or model is missing and never download weights themselves.

## Scenario suites (Week 2)

20 YAML scenarios live in `scenarios/` (booking, refund, barge-in, prompt injection, PII, hallucination bait, language switch, and more). Each has a persona, goal, success criteria and policies.

```bash
pnpm exec tsx src/cli/index.ts run --suite scenarios/ --target mock --judge mock
# honest restaurant bot:
pnpm exec tsx src/cli/index.ts run --suite scenarios/ --target demo --judge mock
# prove the scorer: a bot that issues cash refunds should fail refund-request
pnpm exec tsx src/cli/index.ts run --suite scenarios/03-refund-request.yaml --target mock:buggy-refund --judge mock
```

Targets: `mock`, `mock:<variant>`, `demo`, `demo:<variant>` (`ok`, `buggy-refund`, `buggy-hallucinate`, `buggy-pii`, `buggy-ignore`), or a `ws://` demo agent. Judges: `mock` (deterministic, CI), `ollama`, or `auto`. Reports (JSON, JUnit, Markdown, HTML) land under `runs/suite-*/`.


## Docker

```bash
docker compose up --build
# mock server on :8080
```

## Real call (after you have keys + a tunnel)

1. Copy `.env.example` → `.env` and fill Twilio + Deepgram + `PUBLIC_BASE_URL`.
2. Expose the server:
   - `ngrok http 8080` or `cloudflared tunnel --url http://localhost:8080`
3. Set `PUBLIC_BASE_URL` to the HTTPS URL.
4. Run (non-mock STT is still a stub until research lands — use mock STT or expect throw):

```bash
pnpm exec tsx src/cli/index.ts call --to +49XXXXXXXX
```

### Credentials / accounts needed for a first real call

| Piece | Notes |
| --- | --- |
| **Twilio account** | Trial works for first tests; trial numbers can only call verified destinations. Paid account removes that limit. |
| **Twilio phone number** | Voice-capable number → `TWILIO_FROM_NUMBER` |
| **Twilio API keys** | `TWILIO_ACCOUNT_SID` + `TWILIO_AUTH_TOKEN` |
| **Public tunnel** | ngrok or cloudflared HTTPS URL → `PUBLIC_BASE_URL` (Twilio must reach `/twiml` + `wss://…/media-stream`) |
| **Deepgram API key** | `DEEPGRAM_API_KEY` for streaming STT (adapter is a stub until provider research) |
| **Target bot number** | E.164 destination for `--to` |

## Layout

```
src/
  providers/     # Telephony | STT | TTS | AgentTarget interfaces + wiring
  telephony/     # Twilio REST/TwiML helpers, Media Streams handler, mock telephony
  stt/           # STT interface, mock STT, Deepgram stub
  tts/           # TTS interface + mock
  agent/         # AgentTarget helpers
  audio/         # µ-law encode/decode, WAV, recorder
  transcript/    # console + JSONL + SSE/WS fan-out
  metrics/       # time-to-first-word scaffold
  mock/          # fake Twilio Media Streams client
  cli/           # `eunlor call|serve|run|gate`
  dashboard/     # Fastify-served reports UI
  web/           # website widget discovery + Playwright session
  adapters/      # Vapi, ElevenLabs Agents, Pipecat WebSocket clients
  scenario/ judge/ persona/ agent/demo/ run/ report/
  server.ts      # Fastify HTTP + WS + dashboard
```

## Website adapter

Playwright (optional, tests use system Chrome when present) opens a page, discovers the widget button by vendor fingerprints (Vapi, Retell, ElevenLabs, Intercom, Drift), then accessible-name heuristics including iframes, then a stubbed vision fallback. `getUserMedia` can be overridden with a TTS WAV; bot audio is tapped from `RTCPeerConnection` tracks or `<audio>` elements. Text widgets are filled and submitted. Hints are cached per URL path. Tests only hit the local fixtures in `fixtures/widgets/`.

## Provider adapters

`VapiAdapter`, `ElevenLabsAgentAdapter` and `PipecatAdapter` speak the public WebSocket shapes and are unit-tested against in-process mock servers. No API keys are required or used.

## CI

`.github/workflows/eval.yml` runs typecheck, tests, build, the mock suite, the baseline gate (`eunlor gate`), uploads JUnit, and posts `comment.md` on pull requests. The workflow is in the repo but is not pushed until Alek opens a remote.

## Env vars

See `.env.example`.

## 4-week roadmap

| Week | Focus |
| --- | --- |
| **1** | Outbound call + Media Streams bridge + live transcript (mock e2e green; provider research for real STT/telephony) |
| **2** | Caller-persona TTS injection (two-way audio), turn detection, richer latency metrics |
| **3** | Eval harness: scenario scripts, assertions on transcript, scoring reports |
| **4** | Docs polish, public release, case study (still ahead) |

## Auth and self-hosting

Single-user mode with no login is allowed only when the server binds loopback (`127.0.0.1`, `localhost`, or `::1`). Binding a public interface without `AUTH_SECRET` refuses to start. See [docs/self-hosting.md](docs/self-hosting.md) for Better Auth (email/password, GitHub, passkeys, personal access tokens), signup modes, Postgres, and the Caddy HTTPS example.

## License

MIT
