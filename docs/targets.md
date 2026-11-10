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
