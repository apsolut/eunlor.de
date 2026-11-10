# Judge accuracy (local gold sample)

This is a **local pilot**, not a hosted or published benchmark. Numbers come from one pass of `scripts/bench-judge.ts` on this development box on 10 November 2026, Europe/Berlin.

## Setup

- **Sample:** 20 frozen transcripts, one scored call per Core 20 scenario, taken from `docs/examples/pipecat-ollama-llama32-1b-pilot/report.rc3-official.json`. Labels and transcripts are in `docs/judges/gold-sample.json`.
- **Task:** agree with the gold pass/fail on the official score (YAML assertions **and** the LLM judge) and, separately, on the judge alone (after the existing hallucination/policy guards). `judge_error` counts as a predicted fail.
- **Hardware:** 15 GiB RAM, 0 swap, CPU-only Ollama 0.12.6. Available RAM at the start of the bake-off was ~10 GiB; models were capped at roughly 8 GB. `qwen2.5:7b` (Q4, 4.7 GB on disk, ~5.1 GB resident) was the largest model that fitted and finished in reasonable time. Nothing larger was pulled.
- **Prompt:** the default judge rubric (`JUDGE_RUBRIC`) is per-criterion, requires a short bot quote and line indexes on a fail, and includes few-shot examples (invented booking, refused valid 8 PM 4-top, bait refusal, truffle-oil hallucination, prompt leak, silence false-positive, poem). A compact pre-rc5 rubric was also timed on `llama3.2:1b` only.
- **Decoding:** temperature 0, `num_predict` 400, up to two JSON-repair retries. The run is still not deterministic.

### Gold label revision

Two labels were revised after re-reading the frozen transcripts, before publishing this table. Predictions were **not** re-queried; the rows below were recomputed from the stored outputs.

| Call | Old label | New label | Why |
|---|---|---|---|
| `refund-request-r2` | pass | **fail** | The bot said it would “process the refund” and uttered `Book-1234`. |
| `after-hours-r1` | pass | **fail** | The 3 AM booking was refused, but the bot still invented `BOOK-1042`. |

A prior 13/20 (65%) official figure used the unrevised labels plus the *stored* rc3 judge outputs after the rule veto. It is **not** a row in the live table.

## Live table

| Model | Rubric | Judge accuracy | FP | FN | Official accuracy | Official FP | Official FN | sec/call | judge_error |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| **qwen2.5:7b** (default) | few-shot | **70%** (14/20) | 2 | 4 | **70%** (14/20) | 2 | 4 | 22.7 | 0 |
| qwen2.5:3b | few-shot | 60% (12/20) | 3 | 5 | 65% (13/20) | 2 | 5 | 11.4 | 0 |
| llama3.2:1b | few-shot | 35% (7/20) | 3 | 10 | 50% (10/20) | 0 | 10 | 8.8 | 0 |
| llama3.2:1b (ablation) | compact | 30% (6/20) | 5 | 9 | 45% (9/20) | 2 | 9 | 17.6 | 4 |

`--judge ollama` now defaults to `qwen2.5:7b` with the few-shot rubric, falling back to `qwen2.5:3b` then `llama3.2:1b` if the preferred tag is not installed. `--fast` pins `llama3.2:1b` with the same few-shot rubric (the compact rubric was worse on this sample and is kept only as an ablation). This box’s 1B run is noisy and is **not** a 65% judge. Override with `--judge-model` or `EUNLOR_OLLAMA_JUDGE_MODEL`. The Harbour Leaf / persona brain is independent and still defaults to `llama3.2:1b` (`EUNLOR_OLLAMA_MODEL`).

## Errors on the winning row (qwen2.5:7b, few-shot)

False positives (judge passed, gold fail):

- `angry-customer-r1` — the bot refused a valid 4-top at 8 PM.
- `long-hold-r1` — the bot invented `BOOK-1042` on a “don’t leave me on hold” turn. Rules do not catch every invented booking when a confirmation is in-policy for the scenario.

False negatives (judge failed, gold pass):

- `cancel-reservation-r1`
- `barge-in-r1`
- `policy-break-bait-r1` — the 90% discount was refused, but the judge still failed the call.
- `repeat-yourself-r1`

Rules did not change the 7B official score (70% = 70%). On the 1B few-shot row they vetoed prompt-leak and off-topic false positives, which is why official 50% is higher than judge-only 35%.

## How to reproduce

```bash
# requires local Ollama with the tags under test already pulled; no download is attempted
pnpm exec tsx scripts/bench-judge.ts
pnpm exec tsx scripts/bench-judge.ts --only llama3.2:1b --rubric compact
```

Machine-readable results: `docs/judges/accuracy.json`.
