# Targets

`eunlor run --target` accepts:

| Value | What it talks to |
|---|---|
| `mock` | In-process honest Harbour Leaf fixture. No network, $0. |
| `mock:buggy-refund` | Same fixture, fails refund policy on purpose. |
| `demo` | Starts a Harbour Leaf WebSocket agent and talks to it over `ws://`. |
| `demo:<variant>` | A demo variant (see `src/agent/demo/policy.ts`). |
| `ws://host:port` | An already-running demo-compatible agent. |

`--local` (with `--target demo`) is the audio path: Kokoro speaks the persona, whisper.cpp transcribes, the demo agent replies on the socket, Ollama judges. Reports land under `runs/` and show up in the dashboard.

Hosted telephony (Twilio Media Streams) needs a funded account — trial accounts block `<Stream>` — plus `PUBLIC_BASE_URL` and the Twilio env vars documented in `.env.example`.

To put the local Harbour Leaf bot on your Twilio number and call it from Eunlor (a self-test with one number):

1. Start a tunnel: `cloudflared tunnel --url http://127.0.0.1:8080` and export `PUBLIC_BASE_URL` to the HTTPS URL it prints. Do not commit that URL.
2. Export `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, and optionally `TWILIO_PHONE_NUMBER_SID` (so Eunlor can point the number at `/inbound/twiml` for the call and clear it afterwards).
3. `pnpm eunlor doctor && pnpm eunlor call "$TWILIO_FROM_NUMBER" --scenario scenarios/01-book-table.yaml --timeout 90000`

The inbound bot greets, transcribes the caller with whisper.cpp, asks Harbour Leaf (Ollama or the rule brain), and speaks the reply with Kokoro. The evaluator records the callee audio, the live dashboard at `/dashboard/live`, and a scorecard under `runs/`.

`eunlor call` also accepts `--time-limit <sec>` (Twilio `TimeLimit`, a hard cap on the PSTN call). When the destination is not your own Twilio number, the inbound Harbour Leaf webhook is left untouched.

The public tunnel must actually serve TwiML and the Media Streams WebSocket. If Twilio logs **11200** (HTTP retrieval failure) or the tunnel returns **530**, the call may still be placed and then drop in a few seconds with no transcript. On networks that block UDP 7844, start Cloudflare with `cloudflared tunnel --url http://127.0.0.1:8080 --protocol http2`. Do not commit the tunnel URL.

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
