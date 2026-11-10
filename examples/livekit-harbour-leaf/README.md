# Harbour Leaf on LiveKit

A local [LiveKit](https://livekit.com/) voice agent for Harbour Leaf. Eunlor
joins the room as the caller over WebRTC (no telephony): Kokoro speaks the
persona, the agent transcribes with whisper.cpp, replies with the restaurant
policy (rule brain or a local Ollama model), and speaks back with Kokoro.

No paid APIs or cloud keys. `livekit-server --dev` on loopback uses the
server's documented dev credentials; set `LIVEKIT_API_KEY` and
`LIVEKIT_API_SECRET` for any other URL. Never commit those values.

```bash
# 1. LiveKit server (official binary, or docker run --rm --network host livekit/livekit-server --dev)
tools/bin/livekit-server --dev

# 2. Python venv (once)
python3 -m venv tools/livekitvenv
tools/livekitvenv/bin/pip install -r examples/livekit-harbour-leaf/requirements.txt

# 3. Run a suite. Eunlor will start the agent in the room for each call.
pnpm exec tsx src/cli/index.ts run \
  --suite examples/livekit-harbour-leaf/suite \
  --target livekit \
  --judge ollama
```

`--target livekit` defaults to `ws://127.0.0.1:7880`. You can also pass
`livekit:ws://127.0.0.1:7880` or `livekit:ws://127.0.0.1:7880/my-room`.

To run the agent by itself (for a playground or a second client):

```bash
tools/livekitvenv/bin/python examples/livekit-harbour-leaf/agent.py --room eunlor-demo --brain rule
```

`--brain ollama` uses `EUNLOR_OLLAMA_MODEL` (default `llama3.2:1b`) at
`EUNLOR_OLLAMA_URL`. The rule brain is the right default for a first smoke test.
