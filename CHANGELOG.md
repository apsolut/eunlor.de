# Changelog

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
