# Judges

| `--judge` | Behaviour |
|---|---|
| `mock` | Deterministic rubric against the transcript. No model. |
| `ollama` | Local Ollama chat model (`EUNLOR_OLLAMA_MODEL`, default prefers `llama3.2:1b`). |
| `auto` | Ollama if it is reachable, otherwise mock. |

The judge scores task success, hallucination, and policy, and can return `judge_error` when the model output is unusable. Judge errors are **not** counted as agent failures in the scored pass rate.

`eunlor gate --report runs/…/report.json --baseline baselines/mock-suite.json` fails a CI job on a scored-pass-rate regression.
