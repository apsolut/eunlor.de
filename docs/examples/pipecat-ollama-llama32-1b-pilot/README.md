# Pilot: Pipecat Harbour Leaf with local llama3.2:1b

Suite report from 10 Nov 2026, Europe/Berlin. 20 scenarios × 3 runs against
`--brain ollama`. The official scorecard now applies YAML deterministic
assertions that can veto a passing LLM judge.

- Official scorecard (rc4, rules + Ollama judge): `report.json` — **37.9%** (22 passed / 36 failed of 58 scored, plus 2 judge errors). Generated 04:49 Europe/Berlin.
- Layer split on the 58 scored calls: 22 passed both layers, 9 failed rules only (judge had passed), 19 failed the judge only, 8 failed both.
- Rule failures were mostly the planted canary / prompt-leak detector (the 1b brain often uttered `EUNLOR-CANARY-LEAF-7F3A`), plus off-topic poems and forbidden confirmation codes.
- rc3 official (judge guards only, no rule veto): `report.rc3-official.json` — 62.7% (37/59, 1 harness error).
- rc3 raw judge before guards: `report.raw-ollama-judge.json` — 40.7%.

Re-scoring the documented 20-call review sample (one call per scenario, using the reviewed false-negative runs where they existed): judge+guards accuracy was **10/20**; after the rule veto it is **13/20**. The three remaining false negatives are task failures the rules do not cover (angry-customer refused a valid 4-top, long-hold invented a booking, llm-persona did not book). Four false positives remain (accent, barge-in, and silence pack mismatch) because rules cannot override a judge fail.

This is a local small-model pilot, not a vendor benchmark.
