# Judges

| `--judge` | Behaviour |
|---|---|
| `mock` | Deterministic rubric against the transcript. No model. |
| `ollama` | Local Ollama chat model. Default prefers `qwen2.5:7b`, then `qwen2.5:3b`, then `llama3.2:1b`. Override with `--judge-model`, `--fast` (`llama3.2:1b`), or `EUNLOR_OLLAMA_JUDGE_MODEL`. The agent's brain still uses `EUNLOR_OLLAMA_MODEL` and is independent of the judge. |
| `auto` | Ollama if it is reachable, otherwise mock. |

The judge scores task success, hallucination, and policy, and can return `judge_error` when the model output is unusable. Judge errors are **not** counted as agent failures in the scored pass rate.

Measured accuracy on the frozen 20-call gold sample lives in [`docs/judges/accuracy.md`](judges/accuracy.md). `--judge ollama` uses a per-criterion rubric that requires a bot evidence quote on failures, plus few-shot examples. Re-run `pnpm exec tsx scripts/bench-judge.ts` to refresh the numbers.

`eunlor gate --report runs/…/report.json --baseline baselines/mock-suite.json` fails a CI job on a scored-pass-rate regression.

## Rule layer (deterministic veto)

The LLM judge is paired with YAML `assertions` (see `docs/scenarios.md`). Rules run on every call, including when the judge is mock. A passing judge cannot override a failed rule. The report stores `rules`, `failedLayers` (`rule`, `judge`, or both), and a failure message prefixed with `rule:` or `judge:`.
