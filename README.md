# Eunlor

Open-source **test-and-eval harness** for voice/chat AI agents.

The name comes from Eunomia, the Greek goddess of good order and fair law, and is pronounced YOON-lor.

Week 1 goal: place an outbound call to a target bot and stream a **live transcript**.

> **Status (Week 1 scaffold):** provider-agnostic interfaces (`Telephony`, `STT`, `TTS`, `AgentTarget`) with **mock implementations** working end-to-end. Real Twilio / Deepgram / TTS adapters are stubs pending provider research. No paid API calls required for local mock mode.

## Quick start (mock, zero credentials)

```bash
pnpm install
pnpm test
pnpm build
pnpm exec tsx src/cli/index.ts call --mock
# or after build:
eunlor call --mock
# (or: node dist/cli/index.js call --mock)
```

Artifacts land in `runs/<callId>/` (`transcript.jsonl`, `inbound.wav`, `meta.json`, optional `latency.json`).

Live transcript while the server is up:

- SSE: `GET /transcripts`
- WS: `/live`
- Health: `GET /health`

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
  cli/           # `eunlor call|serve`
  server.ts      # Fastify HTTP + WS
```

## Env vars

See `.env.example`.

## 4-week roadmap

| Week | Focus |
| --- | --- |
| **1** | Outbound call + Media Streams bridge + live transcript (mock e2e green; provider research for real STT/telephony) |
| **2** | Caller-persona TTS injection (two-way audio), turn detection, richer latency metrics |
| **3** | Eval harness: scenario scripts, assertions on transcript, scoring reports |
| **4** | Multi-provider adapters, CI fixtures, docs + first public release |

## License

MIT
