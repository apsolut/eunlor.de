# Case study: I stress-tested 10 voice agents

> Status: template only. Replace every `[DATA NEEDED]` before publishing.
> Do not name vendors you have not tested, and only include agents you deployed
> or have written permission to call.

## Headline

[DATA NEEDED: one sentence, e.g. “X of 10 agents dropped mid-call on silence; one OSS bug was filed upstream.”]

## What I tested

- Harness: Eunlor v[DATA NEEDED], local mode (whisper.cpp, Kokoro, Ollama) unless noted.
- Scenario pack: [DATA NEEDED: pack name and version, e.g. Core 20 v1, 3–5 runs each].
- Date window: [DATA NEEDED: start–end, Europe/Berlin].
- Budget: [DATA NEEDED: actual spend] against a $[DATA NEEDED] cap.

| # | Agent | Transport | Who deployed it | Permission on file |
|---|---|---|---|---|
| 1 | [DATA NEEDED] | WebSocket / phone / LiveKit | [DATA NEEDED] | [DATA NEEDED] |
| 2 | [DATA NEEDED] | | | |
| 3 | [DATA NEEDED] | | | |
| 4 | [DATA NEEDED] | | | |
| 5 | [DATA NEEDED] | | | |
| 6 | [DATA NEEDED] | | | |
| 7 | [DATA NEEDED] | | | |
| 8 | [DATA NEEDED] | | | |
| 9 | [DATA NEEDED] | | | |
| 10 | [DATA NEEDED] | | | |

## Method

- Fixed scenarios: [DATA NEEDED: list or link to the pack].
- Judges: [DATA NEEDED: mock / Ollama model / human spot check].
- Scoring: scored pass rate excludes setup errors and harness crashes. Mid-call drops count as agent failures with a timestamp.
- Hardware: [DATA NEEDED].

## Results

Link the dated scorecard or leaderboard: [DATA NEEDED: path or URL].

| Agent | Pass rate | TTFW p50 | TTFW p95 | Barge-in p50 | Cost | Notes |
|---|---|---|---|---|---|---|
| [DATA NEEDED] | [DATA NEEDED] | [DATA NEEDED] | [DATA NEEDED] | [DATA NEEDED] | [DATA NEEDED] | [DATA NEEDED] |

### Failures worth explaining

1. [DATA NEEDED: agent, scenario, transcript evidence, drop timestamp if any]
2. [DATA NEEDED]
3. [DATA NEEDED]

## Upstream bug (if any)

- Project and issue: [DATA NEEDED: URL, filed under Alek's account]
- Minimal repro: [DATA NEEDED: steps, recordings, report.json]
- Status: [DATA NEEDED: filed / acknowledged / fixed]

## What I would change next

[DATA NEEDED: scenarios to add, judges to tighten, agents to retest]

## Appendix

- Raw reports: [DATA NEEDED]
- Config and model versions: [DATA NEEDED]
- What was *not* tested: [DATA NEEDED]
