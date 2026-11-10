# Self-hosting Eunlor

Eunlor is meant to run on a machine you control. SQLite is the default database. Postgres is optional. Auth is required the moment the process binds a non-loopback address.

## Quick start (localhost, no login)

```bash
cp .env.example .env
# Leave AUTH_SECRET empty and bind loopback:
HOST=127.0.0.1 pnpm eunlor serve --mock --host 127.0.0.1
```

Open [http://127.0.0.1:8080/dashboard](http://127.0.0.1:8080/dashboard). Single-user mode with no login is allowed only on `127.0.0.1`, `localhost`, or `::1`. Binding `0.0.0.0` or a public interface without auth refuses to start.

## Production (auth required)

1. Generate a secret and put it in `.env`:

   ```bash
   openssl rand -base64 32
   ```

   ```
   AUTH_SECRET=<that value>
   EUNLOR_AUTH=on
   SIGNUP_MODE=invite
   HOST=0.0.0.0
   PORT=8080
   ```

2. Optional: GitHub OAuth (`GITHUB_CLIENT_ID` / `GITHUB_CLIENT_SECRET`) and a Postgres URL (`DATABASE_URL=postgres://...`). If `DATABASE_URL` is unset, Eunlor uses `data/eunlor.sqlite`.

3. Start with Docker and an HTTPS front door:

   ```bash
   # Edit docker/Caddyfile and replace eunlor.example with your hostname
   docker compose --profile https up --build
   ```

   Or, without Caddy, put Eunlor behind any TLS reverse proxy that forwards `Host` and `X-Forwarded-Proto`.

4. Open the login page. The first account becomes the admin. After that, signup follows `SIGNUP_MODE`:

   - `invite` (default) — an admin creates invite links under Settings
   - `closed` — no further signups
   - `open` — anyone can register

5. In Settings, create a personal access token for CI. Upload a suite report with:

   ```bash
   eunlor run --suite scenarios/ --target mock --upload \
     --api-url https://eunlor.example \
     --token "$EUNLOR_API_TOKEN"
   ```

## What is protected

- The dashboard, JSON APIs, SSE `/transcripts`, and the `/live` WebSocket require a session cookie or a Bearer token.
- Twilio `/twiml`, `/twilio/status`, and `/media-stream` are not session-gated. They are verified with the `X-Twilio-Signature` header and `TWILIO_AUTH_TOKEN`. Unsigned Twilio hooks are accepted only from loopback (local mock).

## Passkeys

Passkeys are enabled through Better Auth. Sign in, then register a passkey under Settings. After that, the login page's "Sign in with a passkey" button talks to `/api/auth`.

## Data

- SQLite file: `data/eunlor.sqlite` (bind-mount `./data` in Compose)
- Suite reports: `./runs`
- Scenarios: `./scenarios`

Back those directories up. Rotate `AUTH_SECRET` only if you are ready to invalidate every session; issue new API tokens afterwards.


## Docker

The published-style image in `Dockerfile` runs as UID 1001 (`eunlor`), exposes `8080`, and health-checks `GET /health`.

```bash
cp .env.example .env
docker compose up --build
docker compose --profile local up --build
docker compose --profile caddy up --build   # also accepted as --profile https
```

If Docker Engine is not installed on the machine, install it from https://docs.docker.com/engine/install/ and retry. Eunlor itself does not require Docker; `pnpm eunlor serve --mock --host 127.0.0.1` is enough for a local dashboard.

On a fresh clone, compose defaults `AUTH_SECRET` to a development placeholder and `SIGNUP_MODE=invite`. Change the secret before any public bind. `SIGNUP_MODE` in the environment always overrides a value previously saved in the database (Settings will say so). Set `SIGNUP_MODE=open` only if you intend public signup.

## Docker notes (verified 10 Nov 2026, Europe/Berlin)

The published image is `node:24-bookworm-slim` because the auth store uses `node:sqlite`, which is not available in Node 20. The process runs as UID 1001 (`eunlor`). An entrypoint starts as root only long enough to `chmod a+rwX` bind-mounted `runs/` and `data/` (it does not chown them, so the host user can still write reports), then drops privileges with `setpriv`.

`docker compose up --build` publishes `${EUNLOR_PORT:-8080}:8080`. If 8080 is already taken, set `EUNLOR_PORT=18080`. `PUBLIC_BASE_URL` defaults to `http://127.0.0.1:${EUNLOR_PORT}` so Better Auth trusts the published origin. Local sidecars: `${OLLAMA_PORT:-11434}` and `${KOKORO_PORT:-8880}`. The `local` profile starts those sidecars; Ollama has no models until you run `scripts/setup-local.sh` or mount an existing `models/ollama` directory.

This box had no distro Docker packages (Debian apt mirrors returned 500). Docker Engine 29.9.3 and Compose 5.7.0 were installed from the official static binaries, and `dockerd` was started with `iptables` disabled (no iptables package). Port publish still works via `docker-proxy`.
