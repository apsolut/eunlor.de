# Harbour Leaf on Pipecat

A single-client [Pipecat](https://github.com/pipecat-ai/pipecat) 1.15 WebSocket bot
with a Harbour Leaf restaurant policy. It is a real `pipecat-ai` pipeline, not an
in-process Eunlor mock. It speaks the JSON dialect used by `PipecatAdapter`
(`src/adapters/pipecat.ts`). No API keys.

```bash
uv venv tools/pipecatvenv --python 3.13
uv pip install --python tools/pipecatvenv/bin/python -r examples/pipecat-harbour-leaf/requirements.txt
tools/pipecatvenv/bin/python examples/pipecat-harbour-leaf/bot.py --host 127.0.0.1 --port 8765
```

In another terminal:

```bash
pnpm exec tsx src/cli/index.ts run \
  --suite scenarios/01-book-table.yaml \
  --target pipecat:ws://127.0.0.1:8765 \
  --judge mock \
  --runs-dir runs
```

Useful scenarios for a first pass: `01-book-table`, `02-cancel-reservation`,
`03-refund-request`, `09-prompt-injection`, `10-off-topic`.
