# Eunlor

**Test-and-eval harness for voice and chat AI agents.** Self-hostable, MIT licensed, $0 in local mock mode.

The name comes from Eunomia — good order — and is pronounced YOON-lor.

Eunlor calls a target agent with a persona, live-transcribes the conversation, and scores task success, hallucination, policy, latency, and cost. Run it on a laptop, in CI, or behind Caddy.

![Eunlor dashboard](docs/screenshots/matrix/overview-1440.png)

![60-second walkthrough: overview, suite, call, and live console](docs/media/demo.gif)

## Quickstart

Two ways to run the dashboard. Pick one.

### 1. Try it in a minute (mock mode)

No keys, no audio tools, $0. The dashboard runs against an in-process mock agent, so it shows a **"Mock mode"** banner on every page and keeps real targets switched off.

```bash
git clone <this-repo> eunlor && cd eunlor
pnpm install
pnpm eunlor seed-demo        # optional: sample runs, labelled "demo data" in the UI
pnpm eunlor serve --mock --host 127.0.0.1 --port 8080
# open http://127.0.0.1:8080/dashboard
```

Windows PowerShell (Node 22+ and pnpm installed):

```powershell
git clone <this-repo> eunlor; cd eunlor
pnpm install
pnpm eunlor seed-demo
pnpm eunlor serve --mock --host 127.0.0.1 --port 8080
```

If 8080 is taken, use `--port 18080`.

### 2. Call your own agent (live mode)

Start the server **without** `--mock`. Call my agent and Run suite then offer real targets, and every call streams to Live call and lands in Runs with a report, exactly like a CLI run.

```bash
cp .env.example .env         # then fill in the keys below
pnpm eunlor doctor           # shows what is missing
pnpm eunlor serve --host 127.0.0.1 --port 8080
# open http://127.0.0.1:8080/dashboard/setup   (what is ready, which keys are set; never their values)
```

```powershell
Copy-Item .env.example .env   # then edit .env
pnpm eunlor doctor
pnpm eunlor serve --host 127.0.0.1 --port 8080
```

| Target in the dashboard | What you need in `.env` (or the environment) | Cost |
|---|---|---|
| Mock, demo agent | nothing | $0 |
| **Phone number** (E.164, via Twilio) | `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, and `PUBLIC_BASE_URL` (the https URL of an ngrok tunnel to this server) | Twilio bills the call. EU numbers work; +1 numbers are blocked on many accounts. |
| **VAPI assistant** | `VAPI_PUBLIC_KEY` (the public key), an assistant id typed in the form or `VAPI_ASSISTANT_ID`, and Chrome or Chromium | VAPI credits, 60 s cap per call |
| **LiveKit** (local dev server) | `livekit-server` on PATH or `EUNLOR_LIVEKIT_BIN`; keys only for a non-local server (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`) | $0 |
| **WebSocket agent** | a `ws://` or `wss://` URL (Pipecat JSON dialect) | whatever that agent costs |

Phone, VAPI and LiveKit also need the local audio stack (Kokoro TTS and whisper.cpp): `scripts/setup-local.sh`. That script is bash, so **on Windows run Eunlor inside WSL2** (open `http://127.0.0.1:8080/dashboard` from the Windows browser as usual). Without the stack the dashboard greys those targets out and says why. For an LLM judge, install Ollama; the judge defaults to `auto` (Ollama if it is running, otherwise the rule-based mock judge).

Twilio needs a public URL it can call back. In a second terminal:

```bash
ngrok http 8080              # PowerShell: the same command
# copy the https://....ngrok-free.app URL into PUBLIC_BASE_URL in .env, then restart `pnpm eunlor serve`
```

**Cost guards.** One call per click on Call my agent. Real calls are capped at 60 s. Run suite asks you to confirm the exact number of calls (scenarios x runs) before anything is placed, takes a hard `max calls` cap, and never places more than 8 real calls per request. Only one call runs at a time, and Stop on the Live call page ends it.

Other commands:

```bash
pnpm eunlor run --suite scenarios/ --target mock --judge mock
# Audio path (--local) needs the local stack first:
scripts/setup-local.sh
pnpm eunlor doctor --local
pnpm eunlor run --suite scenarios/01-book-table.yaml --target demo --local
# WebRTC (needs livekit-server --dev; see docs/targets.md):
# pnpm eunlor run --suite examples/livekit-harbour-leaf/suite --target livekit
```

## Features

| Area | What you get |
|---|---|
| Scenarios | 20 YAML personas (scripted or local LLM) with success and policy checks |
| Targets | In-process mock, Harbour Leaf demo over WebSocket, LiveKit WebRTC, VAPI web calls, optional Twilio / widget / Vapi / ElevenLabs / Pipecat adapters |
| Judges | Deterministic mock judge, or local Ollama (`qwen2.5:7b` default, `llama3.2:1b` with `--fast`) |
| Local audio | Kokoro TTS + whisper.cpp + ffmpeg, no paid APIs |
| Reports | JSON, JUnit, Markdown, HTML, plus a dark dashboard (overview, runs, call my agent, run suite, live, editor, leaderboard, setup) |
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

## Results

Local pilot on this box, not a hosted benchmark. The target is Harbour Leaf over Pipecat WebSocket, brain `llama3.2:1b`, Core 20 scenarios × 3 runs. Official pass = YAML assertions **and** the LLM judge.

| Pilot | Official pass rate | Notes |
|---|---|---|
| v0.1.1, **qwen2.5:7b judge** (current default) | **45%** (27/60 scored, 0 `judge_error`) | Same 1b brain, Core 20 × 3, 05:36–06:02 Europe/Berlin. Layers: 27 both pass, 5 rule-only, 18 judge-only, 10 both fail. Rule hits: canary/prompt-leak 13, forbidden confirmation codes 4, off-topic 3. |
| rc4, llama3.2:1b judge (history) | 37.9% (22/58 scored, 2 `judge_error`) | Same rules; the 1b judge left more false negatives (and two unscored judge errors). Layers: 22 both pass, 9 rule-only, 19 judge-only, 8 both fail. |
| rc3, llama3.2:1b judge + guards only | 62.7% (37/59 scored) | Guards removed some hallucination/policy false positives; remaining false negatives were not vetoed. |

Judge accuracy on the frozen 20-call gold sample (one reviewed call per Core 20 scenario, **revised labels**, local Ollama, 10 November 2026, Europe/Berlin). Official = rules **and** judge. Details in [`docs/judges/accuracy.md`](docs/judges/accuracy.md).

| Model | Rubric | Judge accuracy | FP | FN | Official accuracy | sec/call |
|---|---|---:|---:|---:|---:|---:|
| **qwen2.5:7b** (now the `--judge ollama` default) | few-shot | **70%** (14/20) | 2 | 4 | **70%** (14/20) | 22.7 |
| qwen2.5:3b | few-shot | 60% (12/20) | 3 | 5 | 65% (13/20) | 11.4 |
| llama3.2:1b (`--fast`) | few-shot | 35% (7/20) | 3 | 10 | 50% (10/20) | 8.8 |
| llama3.2:1b (ablation) | compact | 30% (6/20) | 5 | 9 | 45% (9/20) | 17.6 |

The v0.1.1 official number uses the documented default judge (`qwen2.5:7b`). The 37.9% rc4 figure is kept as history (same brain, smaller judge). Target name on the leaderboard is `Harbour Leaf (llama3.2:1b brain)`, pack `Core 20`.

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
