# Targets

`eunlor run --target` accepts:

| Value | What it talks to |
|---|---|
| `mock` | In-process honest Harbour Leaf fixture. No network, $0. |
| `mock:buggy-refund` | Same fixture, fails refund policy on purpose. |
| `demo` | Starts a Harbour Leaf WebSocket agent and talks to it over `ws://`. |
| `demo:<variant>` | A demo variant (see `src/agent/demo/policy.ts`). |
| `ws://host:port` | An already-running demo-compatible agent. |
| `livekit` | Join a LiveKit room over WebRTC (default `ws://127.0.0.1:7880`). |
| `livekit:ws://host:port[/room]` | Same, with an explicit URL and optional room name. |

`--local` (with `--target demo`) is the audio path: Kokoro speaks the persona, whisper.cpp transcribes, the demo agent replies on the socket, Ollama judges. Reports land under `runs/` and show up in the dashboard.

Hosted telephony (Twilio Media Streams) needs a funded account — trial accounts block `<Stream>` — plus `PUBLIC_BASE_URL` and the Twilio env vars documented in `.env.example`.

To put the local Harbour Leaf bot on your Twilio number and call it from Eunlor (a self-test with one number):

1. Start a public HTTPS tunnel to the Eunlor port and export `PUBLIC_BASE_URL`. Preferred: `eunlor tunnel --port 8080` (ngrok), or `ngrok http 8080` and read the https URL from `http://127.0.0.1:4040/api/tunnels`. Fallback: `cloudflared tunnel --url http://127.0.0.1:8080`. Do not commit the tunnel URL or an ngrok authtoken.
2. Export `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, and optionally `TWILIO_PHONE_NUMBER_SID` (so Eunlor can point the number at `/inbound/twiml` for the call and clear it afterwards). `TWILIO_FROM_NUMBER` must be a number purchased or verified on the same account (Twilio **21210** otherwise).
3. Confirm the public origin is reachable *before* placing a call: `curl -sS -o /dev/null -w '%{http_code}\n' -H 'ngrok-skip-browser-warning: 1' "$PUBLIC_BASE_URL/health"` must print `200`.
4. `pnpm eunlor doctor && pnpm eunlor call "$TWILIO_FROM_NUMBER" --scenario scenarios/01-book-table.yaml --timeout 90000 --time-limit 60`

The inbound bot greets, transcribes the caller with whisper.cpp, asks Harbour Leaf (Ollama or the rule brain), and speaks the reply with Kokoro. The evaluator records the callee audio, the live dashboard at `/dashboard/live`, and a scorecard under `runs/`.

`eunlor call` also accepts `--time-limit <sec>` (Twilio `TimeLimit`, a hard cap on the PSTN call). When the destination is not your own Twilio number, the inbound Harbour Leaf webhook is left untouched.

The public tunnel must actually serve TwiML and the Media Streams WebSocket. If Twilio logs **11200** (HTTP retrieval failure) or the tunnel returns **530**, the call may still be placed and then drop in a few seconds with no transcript. Do not commit the tunnel URL.

### ngrok

Install the official agent and write the authtoken with `ngrok config add-authtoken` to the default config path (for example `~/.config/ngrok/ngrok.yml`) — never into the repo. `NGROK_AUTHTOKEN` must be the authtoken string alone, not a shell command. Then `eunlor tunnel --port <eunlor-port>` (or `ngrok http <port>`) and export `PUBLIC_BASE_URL`.

Free ngrok may show a browser interstitial; Twilio does not send a browser user-agent, so voice webhooks are fine. For `curl` or a browser, add the header `ngrok-skip-browser-warning: 1`.

If the agent logs `failed to fetch CRL` / `asn1: syntax error: sequence truncated`, outbound port 80 is likely blocked or returning a truncated body. In the ngrok v3 config, set `agent.crl_url` to `https://crl.ngrok-agent.com/ngrok.crl` (supported in ngrok agent 3.39.7+). See [ngrok agent connectivity](https://ngrok.com/docs/gateway/agent/connectivity).

### cloudflared

On networks that block UDP 7844, start Cloudflare with `cloudflared tunnel --url http://127.0.0.1:8080 --protocol http2`.

If Twilio logs **31920** (`Stream - WebSocket - Handshake Error`), the Media Stream upgrade did not return HTTP 101 and the call can complete in under a second with no transcript. Eunlor signs WebSocket handshakes against both the `https://` and `wss://` forms of the public URL (Twilio signs the `wss://` Stream URL). The Stream URL itself must not include a query string; pass `callId` as a `<Parameter>` instead.

If Twilio returns **21216** (`Account not allowed to call`), the call never leaves the API and is not billed. For accounts created outside the US or Canada on or after 8 October 2025, an approved *Business* Primary Customer Profile in [Trust Hub](https://console.twilio.com/us1/account/trust-hub/customer-profiles) is required to place outbound +1 calls; an Individual profile is not enough. See [error 21216](https://www.twilio.com/docs/errors/21216) and [Requirements for calling US and Canada numbers](https://help.twilio.com/articles/42720101060379).


## Pipecat (real framework, local)

Eunlor's `PipecatAdapter` speaks a JSON WebSocket dialect (`type: text | transcription | audio | start`). Point it at a live [pipecat-ai](https://github.com/pipecat-ai/pipecat) bot — not the in-process Harbour Leaf mock:

```bash
tools/pipecatvenv/bin/python examples/pipecat-harbour-leaf/bot.py --host 127.0.0.1 --port 8765
pnpm exec tsx src/cli/index.ts run \
  --suite examples/pipecat-harbour-leaf/suite \
  --target pipecat:ws://127.0.0.1:8765 \
  --judge mock
```

The example bot is official Pipecat 1.15 (`SingleClientWebsocketServerTransport` + a custom JSON `FrameSerializer`) with a Harbour Leaf policy processor. Replies are sent as `OutputTransportMessageUrgentFrame` so they actually reach the socket (plain `TextFrame`s stay in the media-sender queue). No API keys.

Default URL if you pass `--target pipecat` is `ws://127.0.0.1:8765`.


## Pipecat Harbour Leaf with a local LLM

`examples/pipecat-harbour-leaf/bot.py` accepts `--brain rule` (deterministic) or
`--brain ollama` (local Ollama, `llama3.2:1b` by default). Point the suite at it with
`--target pipecat` or `--target pipecat:ws://127.0.0.1:8765`, and score with `--judge ollama`.

Bare `ws://` / `wss://` URLs now default to the Pipecat JSON dialect. Use `demo:ws://...`
for the Harbour Leaf demo agent's simpler `{text}` protocol.

## LiveKit (WebRTC, no telephony)

Eunlor joins a [LiveKit](https://livekit.com/) room as the caller participant,
publishes the persona with Kokoro, subscribes to the agent audio, transcribes
it with whisper.cpp, and writes the usual scorecard (including time-to-first-word
and barge-in). Config is `LIVEKIT_URL`, optional `LIVEKIT_ROOM`, and
`LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` from the environment. On loopback,
`livekit-server --dev` is enough: Eunlor uses that server's documented dev
credentials and will start `tools/bin/livekit-server --dev` if port 7880 is
free. On hosts where UDP is not bound on loopback (common with Docker
bridges), the spawner advertises the default-route IPv4 as the ICE
address (`EUNLOR_LIVEKIT_NODE_IP` overrides it). For any non-loopback URL the two env vars are required. Never commit them.

```bash
# optional, if the binary is not already running
tools/bin/livekit-server --dev

pnpm exec tsx src/cli/index.ts run \
  --suite examples/livekit-harbour-leaf/suite \
  --target livekit \
  --judge ollama
```

The sample agent is `examples/livekit-harbour-leaf/agent.py` (`--brain rule` by
default, or `--brain ollama` with a local model). See that folder's README for
venv setup. Useful first scenarios: book-table, cancel-reservation, barge-in.


## VAPI (web call over WebRTC, billed)

`--target vapi:<assistant-uuid>` starts a **real VAPI web call** against your
assistant. These calls cost money: a new VAPI org gets about $5 of free credit,
then roughly $0.05/min platform plus pass-through model and voice costs. No
phone number and no PSTN charges.

How it works:

1. Eunlor launches headless Chrome (Playwright) on a loopback page that bundles
   the official `@vapi-ai/web` SDK (Daily WebRTC). The SDK creates the call with
   your **public** key and the assistant id.
2. The page's microphone is a WebAudio stream. Kokoro speaks the persona, and the
   PCM is played into that stream.
3. The agent's audio is tapped from the SDK's `<audio>` element and streamed back
   to Node as 16 kHz PCM. Eunlor measures time-to-first-word (end of the persona
   line to first agent audio) and barge-in the same way as the LiveKit target,
   transcribes the audio with whisper.cpp, falls back to VAPI's own final
   transcript if whisper hears nothing, and judges with the usual rules + judge.
4. The agent usually speaks first, so Eunlor captures the greeting before the
   persona talks. The greeting is in the transcript but does not count as TTFW.

Config (never commit these):

| Variable | Meaning |
| --- | --- |
| `VAPI_PUBLIC_KEY` | Public (browser) API key from the VAPI dashboard. Required. |
| `VAPI_ASSISTANT_ID` | Assistant UUID, if not given as `vapi:<uuid>`. |
| `EUNLOR_CHROME_PATH` | Chrome/Chromium binary if it is not at a standard path. |

The public key is only passed to the SDK inside the browser page. It is redacted
from errors and never written to reports. Needs `pnpm install` with dev
dependencies (`playwright-core`, `esbuild`, `@vapi-ai/web`), Kokoro, and
whisper.cpp (`scripts/setup-local.sh`). The page bundle is built on first use
into `tools/vapi-web/dist/` (git-ignored).

Cost guards built into the target:

- One run per scenario by default. `--runs <n>` is taken as given (no 3-5
  clamp); other targets still clamp.
- No setup retries, so a failed start never silently re-bills.
- Each call is capped at 60 s (`--max-call-seconds`, the maximum): the assistant
  gets `maxDurationSeconds`, Eunlor stops new turns near the cap and hard-stops
  the call at the cap, and Ctrl-C closes the browser, which ends the call.
- `--max-calls <n>` (default 8) is a hard cap on real calls in one invocation.
  Count your own re-runs: it is per invocation, not per account.

```bash
export VAPI_PUBLIC_KEY=...          # from the VAPI dashboard
# one short smoke call first
pnpm eunlor run --suite examples/vapi/smoke --target vapi:<assistant-uuid> --judge ollama --max-calls 1

# then the sample suite (written for VAPI's default "Riley" scheduling assistant)
pnpm eunlor run --suite examples/vapi/suite --target vapi:<assistant-uuid> --judge ollama --max-calls 3
```

The sample scenarios in `examples/vapi/suite/` assume the default VAPI
scheduling assistant (Wellness Partners / Riley). Edit the persona lines and
success criteria for your own assistant. Use `--judge ollama` (start
`ollama serve` first): the `mock` judge only checks keywords.

Phone calls (PSTN) through VAPI are not wired up; they need the private API key,
a number id, and extra usage cost.

The older `VapiAdapter` (`src/adapters/vapi.ts`) is only a mock of the public
WebSocket dialect (`start` + base64 PCM16) used in unit tests. It does not talk
to VAPI.
