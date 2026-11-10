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
pnpm eunlor seed-demo
pnpm eunlor serve --mock --host 127.0.0.1 --port 8080
# open http://127.0.0.1:8080/dashboard
# If 8080 is taken: pnpm eunlor serve --mock --host 127.0.0.1 --port 18080
```

That serves the dashboard against a week of seeded Harbour Leaf reports and the 20 shipped YAML scenarios. No API keys.

```bash
pnpm eunlor doctor          # mock mode: missing whisper/Kokoro/Ollama is a warning, not a failure
pnpm eunlor run --suite scenarios/ --target mock --judge mock
# Audio path (--local) needs the local stack first:
scripts/setup-local.sh
pnpm eunlor doctor --local
pnpm eunlor run --suite scenarios/01-book-table.yaml --target demo --local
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

`docker` is not required to develop Eunlor. The image is `node:24-bookworm-slim` (needed for `node:sqlite`). When Docker Engine is installed:

```bash
cp .env.example .env
docker compose up --build
# http://127.0.0.1:8080/dashboard  (first account becomes admin)
# If 8080 is taken: EUNLOR_PORT=18080 docker compose up --build
# PUBLIC_BASE_URL defaults to http://127.0.0.1:$EUNLOR_PORT so login works on the published port.

docker compose --profile local up --build    # Ollama + Kokoro sidecars
docker compose --profile caddy up --build    # or --profile https
```

The process runs as UID 1001. The entrypoint makes bind-mounted `runs/` and `data/` writable without changing ownership, so the host CLI can still write reports. A `/health` check is built in. Compose defaults to `SIGNUP_MODE=invite`; the env var overrides a value stored in the database. The `local` profile needs models from `scripts/setup-local.sh`. See [`docs/self-hosting.md`](docs/self-hosting.md).

## Docs

- [Scenarios](docs/scenarios.md) · [Targets](docs/targets.md) · [Judges](docs/judges.md)
- [CI](docs/ci.md) · [Self-hosting](docs/self-hosting.md) · [Contributing](CONTRIBUTING.md)
- [Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Changelog](CHANGELOG.md) · [Roadmap](ROADMAP.md)
- [Case study template](docs/case-study-template.md) · [Leaderboard](docs/leaderboard/index.html)

## License

MIT. See [LICENSE](LICENSE).


## Visual regression

Every dashboard/auth matrix state is captured at 1440 and 390 with seeded fixture data.

```bash
pnpm test:visual          # compare against tests/visual/__screenshots__
pnpm test:visual:update   # rewrite baselines after an intentional UI change
```

The same run also asserts every `.panel` body has at least 16px inner padding and that no child overflows its card (`scrollWidth <= clientWidth`). CI runs this as the "Visual regression" step in `.github/workflows/eval.yml`.
