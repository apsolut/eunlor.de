# Changelog

## Unreleased

- The dashboard is a working app in live mode (`eunlor serve` without `--mock`). **Call my agent** and the new **Run suite** page place calls against a phone number (Twilio), a VAPI assistant, the local LiveKit dev server, or a `ws://` agent, through the same adapters as the CLI. Calls stream to Live call and are saved under `runs/` with a report. Targets whose keys or tools are missing are greyed out, and the new **Setup** page lists which keys are set (never their values). Cost guards: one call per click, a 60 s cap per real call, a confirmation step with the exact call count for suites, a hard `max calls` cap, at most 8 real calls per request, one call at a time.
- Mock mode (`serve --mock`) shows a banner on every page and keeps real targets off. Sample runs from `seed-demo` and mock-agent runs are labelled in the UI; the leaderboard leaves sample runs out in live mode (`?demo=1` shows them).
- Scenarios page: create a scenario from a template, and call with the current one. Without sign-in, `/dashboard/settings` redirects to Setup and `eunlor run --upload` works against a local server without a token.
- `serve` without `--mock` uses whisper.cpp for STT when it is installed. The live page can show a start or error notice, so a call that cannot start explains why.
- Recapture `scenarios-populated-390.png` from ubuntu-latest CI (font antialiasing was 2.21% over the 2% visual limit; layout unchanged).
- CI (`eval` and `example-red-check`) can run on a self-hosted deskrunner when the `RUNNER` repo variable is set, and still passes on GitHub-hosted `ubuntu-latest`. Playwright Chromium is installed with `--with-deps`. Live whisper/Kokoro/Ollama tests are opt-in via `EUNLOR_LOCAL_STACK_TESTS=1`. `whisperCppAvailable` no longer treats a missing explicit model path as a hit just because `models/` is present.
- VAPI web-call target: `eunlor run --target vapi:<assistant-uuid>` starts a real VAPI web call (WebRTC, no phone number) through the official `@vapi-ai/web` SDK in headless Chrome, plays the Kokoro persona as the microphone, captures the agent audio, and records time-to-first-word and barge-in. Uses `VAPI_PUBLIC_KEY`; calls are billed by VAPI, so runs default to one per scenario, a 60 s cap, no setup retries, and `--max-calls`. New `--runs`, `--max-calls`, `--max-call-seconds` flags; `runScenario` takes `exactRuns` to skip the 3-5 clamp.
- The LiveKit and VAPI targets now share one agent-audio buffer and one dialogue/scoring loop.

## 0.1.2 — 2026-11-10

- LiveKit WebRTC target: `eunlor run --target livekit` joins a room as the caller, publishes persona TTS, transcribes the agent with whisper.cpp, and records time-to-first-word and barge-in. A local Harbour Leaf sample agent (whisper.cpp + Kokoro, rule or Ollama brain) lives in `examples/livekit-harbour-leaf/`. `livekit-server --dev` on loopback is enough; no paid APIs.

- Live Twilio path: `eunlor call +E164` places a real outbound call, injects the scenario persona with Kokoro, transcribes with whisper.cpp mid-call, and writes a judge scorecard. `PUBLIC_BASE_URL` must be an HTTPS tunnel (cloudflared or ngrok).
- Inbound Harbour Leaf phone bot on `POST /inbound/twiml` / `WS /inbound/media-stream` so a single Twilio number can be the target of a self-test call.
- `createSttProvider({ mock: false })` uses whisper.cpp (or Moonshine) instead of the Deepgram stub when no Deepgram key is set.
- Twilio signature checks run even when dashboard auth is off, and POST signatures are verified after the form body is parsed. Doctor reports `TWILIO_FROM_NUMBER` and `PUBLIC_BASE_URL`.
- Live calls send Twilio `TimeLimit`, emit status callbacks as repeated events (avoids 21626), and only attach the inbound Harbour Leaf webhook on a self-test to the account number.

## 0.1.1 — 2026-11-10

- Leaderboard 390 stacked rows are a strict 2-column grid: label left, value right-aligned, pass-rate count inline next to the rate (WD-014). Long values wrap right-aligned. The Ollama target is labelled `Harbour Leaf (llama3.2:1b brain)` and the pack `Core 20` (WD-015).
- Official Harbour Leaf Ollama-brain Core 20 × 3 re-run with the default `qwen2.5:7b` judge: **45%** (27/60, 0 judge errors). Layers: 27 both pass, 5 rule-only, 18 judge-only, 10 both fail. The rc4 1b-judge official **37.9%** (22/58) is kept as history.
- Unit tests isolate `AUTH_SECRET` and related env so the suite stays hermetic in a developer shell.
## 0.1.0 — 2026-11-10

- Leaderboard pass rates use sans-serif tabular-nums at weight 600 (no more cramped bold mono).
- `--judge ollama` defaults to local `qwen2.5:7b` with a per-criterion, evidence-quote, few-shot rubric. `--fast` pins `llama3.2:1b`. On the frozen 20-call gold sample (revised labels, this box, CPU Ollama): 7b 70% official (2 FP, 4 FN, 22.7s/call), 3b 65%, 1b 50% official / 35% judge. Table in `docs/judges/accuracy.md`. The official Harbour Leaf 20×3 pilot was not re-run with 7b; it remains 37.9% (22/58) under the 1b judge.
- QA-047–049: `pnpm.onlyBuiltDependencies` approves esbuild; invite-blocked `/signup` is titled "Invite required"; Fastify `trustProxy` plus a filled `X-Forwarded-For` header so Better Auth can see a client IP in Docker.
- README leads with the overview screenshot and the demo GIF, and has a Results section labelled local pilot.

## 0.1.0-rc4 — 2026-11-10

- Deterministic YAML assertions (`must_contain` / `must_not_contain`, prompt-leak / canary, forbidden confirmation codes, refund-promise, off-topic) run alongside the LLM judge and can veto a pass. Reports record `failedLayers`.
- Ollama-brain Core 20 × 3 official rate is **37.9%** (22/58, 2 judge errors), down from the rc3 guards-only **62.7%**, mostly from real leaks the previous judge missed. Documented 20-call review accuracy: 10/20 before the rule veto, 13/20 after.
- Leaderboard: nowrap tabular TTFW, Report links (WD-012), Recent runs only when a target has 2+ suites (WD-013), muted mock reference row, full-width 4-tile hero. `--no-reference` omits mock.
- QA-035–044: Compose passes `PUBLIC_BASE_URL` derived from `EUNLOR_PORT`; entrypoint no longer chowns host mounts; `pnpm eunlor` / linked bin; `SIGNUP_MODE` defaults to invite and overrides the database; doctor warns (does not fail) without whisper unless `--local`; `EADDRINUSE` suggests `--port`; init does not add a 21st sample scenario in a full clone; new PATs are not placed in the URL.

## 0.1.0-rc3 — 2026-11-10

- Call inspection: Judge body padding is 16/24/20px so criteria pills are no longer flush to the card and scores no longer clip; Transcript no longer uses a 200px min-height empty well.
- Leaderboard hero: lime is reserved for the top pass rate; target/report counts are neutral tiles; empty barge-in cells are “—” with a tooltip.
- Playwright-style visual regression (`pnpm test:visual`) with `toHaveScreenshot` baselines for every matrix state at 1440 and 390, plus a >=16px panel-padding and no-overflow check, wired into `.github/workflows/eval.yml`.
- Pipecat Harbour Leaf bot supports `--brain rule` (default) and `--brain ollama` (local llama3.2:1b). Bare `ws://` URLs default to the Pipecat dialect.
- Local small-model pilot of the full 20-scenario pack × 3 with the Ollama judge: official 62.7% (37/59) after rubric guards, raw 40.7% before. Findings in `docs/case-study-template.md` and `docs/examples/pipecat-ollama-llama32-1b-pilot/`.
- Ollama client has a 90s timeout; the judge retries invalid JSON twice and then applies deterministic false-positive guards.


## 0.1.0-rc2 — 2026-11-10

- Docker image runs on Node 24 with a healthcheck, a non-root UID 1001, and an entrypoint that chowns bind mounts before dropping privileges. Compose host ports are configurable (`EUNLOR_PORT`, `OLLAMA_PORT`, `KOKORO_PORT`).
- `eunlor report --leaderboard` writes a GitHub Pages-ready static comparison of targets.
- Real Pipecat 1.15 Harbour Leaf target (`--target pipecat:ws://…`) plus an example bot and a 15/15 scored pack.
- CODE_OF_CONDUCT.md, a deliberate red-check workflow, and `docs/case-study-template.md`.
- Dashboard visual matrix recaptured after the nav/contrast/Judge CSS fixes.


## 0.1.0-rc1 — 2026-11-10

- Dashboard: live console (TTFW, meters, goals), overview trends, scenario editor, Call my agent lab, two-column alignment.
- Local audio path against the Harbour Leaf demo WebSocket (`eunlor run --target demo --local`) using Kokoro, whisper.cpp, and Ollama.
- CLI: `eunlor init`, `eunlor doctor`, richer `--help`, and clearer errors.
- Auth hardening: HttpOnly / SameSite=Lax cookies, login rate limits, CSRF origin checks, hashed PATs and invites, Twilio signature verification, path-safe media and scenario routes, escaped transcripts.
- Docker image runs as a non-root user with a `/health` check. Compose profiles: default, `local`, `caddy` (alias of `https`).
