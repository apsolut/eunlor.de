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


## LLM brain (local Ollama)

The default `--brain rule` path is a deterministic policy script, useful for smoke tests.
To evaluate a real model, keep Ollama running with a small local model and start:

```bash
# optional: ollama pull llama3.2:1b
tools/pipecatvenv/bin/python examples/pipecat-harbour-leaf/bot.py \
  --brain ollama --model llama3.2:1b --host 127.0.0.1 --port 8765

pnpm exec tsx src/cli/index.ts run \
  --suite scenarios/ \
  --target pipecat \
  --judge ollama \
  --label 'Pipecat Harbour Leaf (Ollama llama3.2:1b pilot)' \
  --target-name 'Pipecat Harbour Leaf (Ollama llama3.2:1b)'
```

Bare `ws://` URLs are treated as the Pipecat JSON dialect. The in-process Harbour Leaf
demo agent uses `demo:ws://host:port`.
