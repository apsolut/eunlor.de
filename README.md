# Eunlor

**Test-and-eval harness for voice and chat AI agents.** Self-hostable, MIT licensed, $0 in local mock mode.

The name comes from Eunomia — good order — and is pronounced YOON-lor.

Eunlor calls a target agent with a persona, live-transcribes the conversation, and scores task success, hallucination, policy, latency, and cost. Run it on a laptop, in CI, or behind Caddy.

![Overview](docs/screenshots/matrix/overview-1440.png)

![Live console](docs/screenshots/matrix/live-in-progress-1440.png)

A 60-second walkthrough (overview → suite → call → live) is in [docs/media/demo.gif](docs/media/demo.gif).

## 60-second quickstart

```bash
git clone <this-repo> eunlor && cd eunlor
pnpm install
pnpm exec tsx src/cli/index.ts seed-demo
pnpm exec tsx src/cli/index.ts serve --mock --host 127.0.0.1 --port 8080
# open http://127.0.0.1:8080/dashboard
```

That serves the dashboard against a week of seeded Harbour Leaf reports and the 20 shipped YAML scenarios. No API keys.

```bash
pnpm exec tsx src/cli/index.ts doctor          # what's installed
pnpm exec tsx src/cli/index.ts run --suite scenarios/ --target mock --judge mock
pnpm exec tsx src/cli/index.ts run --suite scenarios/01-book-table.yaml --target demo --local
# last line: Kokoro TTS + whisper.cpp + Harbour Leaf over WebSocket + Ollama judge
```

## Features

| Area | What you get |
|---|---|
| Scenarios | 20 YAML personas (scripted or local LLM) with success and policy checks |
| Targets | In-process mock, Harbour Leaf demo over WebSocket, optional Twilio / widget / Vapi / ElevenLabs / Pipecat adapters |
| Judges | Deterministic mock judge, or local Ollama (`llama3.2:1b`) |
| Local audio | Kokoro TTS + whisper.cpp + ffmpeg, no paid APIs |
| Reports | JSON, JUnit, Markdown, HTML, plus a dark dashboard (overview, runs, call, live, editor) |
| Auth | Better Auth: email, passkeys, invite modes, `eunlor_` personal access tokens (hashed at rest) |
| CI | `eunlor run` + `eunlor gate` against a committed baseline |

## Architecture

```
Persona (scripted / Kokoro) ──► Target agent (mock, Harbour Leaf WS, or phone)
                                    │
                                    ▼
                         STT (whisper.cpp or mock)
                                    │
                                    ▼
                    Judge (mock or Ollama) ──► scorecard, JUnit, dashboard
```

A drawn diagram lives in [`docs/architecture.svg`](docs/architecture.svg).

## Comparisons

| | Eunlor | Ad-hoc eval scripts | Hosted voice observatories |
|---|---|---|---|
| Runs on your machine | Yes | Yes | No |
| YAML scenarios + policy checks | Yes | You build them | Rarely |
| $0 local path | Yes (mock / Kokoro / whisper / Ollama) | Maybe | No |
| Dashboard + CI gate | Yes | Usually not | Yes, as a service |
| You keep the transcripts | Always | If you saved them | Vendor-dependent |

## Docker

`docker` is not required to develop Eunlor. When Docker Engine is installed:

```bash
cp .env.example .env
docker compose up --build
# http://127.0.0.1:8080/dashboard  (first account becomes admin)

docker compose --profile local up --build    # Ollama + Kokoro sidecars
docker compose --profile caddy up --build    # or --profile https
```

The image runs as a non-root `eunlor` user and ships a `/health` healthcheck. See [`docs/self-hosting.md`](docs/self-hosting.md).

## Docs

- [Scenarios](docs/scenarios.md) · [Targets](docs/targets.md) · [Judges](docs/judges.md)
- [CI](docs/ci.md) · [Self-hosting](docs/self-hosting.md) · [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md)

## License

MIT. See [LICENSE](LICENSE).
