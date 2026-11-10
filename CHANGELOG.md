# Changelog

## 0.1.0-rc1 — 2026-11-10

- Dashboard: live console (TTFW, meters, goals), overview trends, scenario editor, Call my agent lab, two-column alignment.
- Local audio path against the Harbour Leaf demo WebSocket (`eunlor run --target demo --local`) using Kokoro, whisper.cpp, and Ollama.
- CLI: `eunlor init`, `eunlor doctor`, richer `--help`, and clearer errors.
- Auth hardening: HttpOnly / SameSite=Lax cookies, login rate limits, CSRF origin checks, hashed PATs and invites, Twilio signature verification, path-safe media and scenario routes, escaped transcripts.
- Docker image runs as a non-root user with a `/health` check. Compose profiles: default, `local`, `caddy` (alias of `https`).
