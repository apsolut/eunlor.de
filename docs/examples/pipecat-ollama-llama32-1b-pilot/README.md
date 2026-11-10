# Pilot: Pipecat Harbour Leaf with local llama3.2:1b

Suite reports from 10 Nov 2026, Europe/Berlin. 20 scenarios × 3 runs against
`--brain ollama` (llama3.2:1b). Official score = YAML deterministic assertions
**and** the LLM judge. This is a local small-model pilot, not a vendor benchmark.

- Official scorecard (v0.1.1, rules + **qwen2.5:7b** judge, the default `--judge ollama`): `report.json` — **45%** (27 passed / 33 failed of 60 scored, 0 judge errors). Generated 06:02 Europe/Berlin (ran 05:36–06:02). Target name `Harbour Leaf (llama3.2:1b brain)`, pack `Core 20`.
- Layer split on the 60 scored calls: 27 passed both layers, 5 failed rules only (judge had passed), 18 failed the judge only, 10 failed both.
- Rule hits: prompt-leak / canary 13, confirmation-code-forbidden 4, off-topic 3.
- Historical official (rc4, same brain, **llama3.2:1b** judge): `report.rc4-1b-judge.json` — **37.9%** (22/58 scored, 2 `judge_error`). Layers: 22 both pass, 9 rule-only, 19 judge-only, 8 both fail.
- rc3 official (judge guards only, no rule veto): `report.rc3-official.json` — 62.7% (37/59, 1 harness error).
- rc3 raw judge before guards: `report.raw-ollama-judge.json` — 40.7%.

The 20-call gold-sample judge bake-off (revised labels) is in `docs/judges/accuracy.md`.
