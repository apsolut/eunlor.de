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
