# Eunlor Plan (4 weeks, 9 Nov to 6 Dec 2026)

Owner: Alek (github.com/apsolut). Written 9 Nov 2026, updated 9 Nov 2026 with the name Eunlor. Research behind it: the "Eunlor Provider Research" Page.

**Ground rules**
- Public commits, pushes, deploys and posts happen only on evenings (after 18:00) and weekends, Europe/Berlin. Local commits can happen at any time.
- The bot never posts on X or LinkedIn. It writes drafts, and Alek posts them himself.
- Keep costs low: about $40 a month in total, and local mode stays at $0.
- Twilio trial accounts block `<Stream>`, so live phone-call tests need a card on the account first.

## Goal

Make Eunlor a credible open-source voice-agent test harness, so recruiters and hiring managers for Forward Deployed / AI Engineer roles can see Alek ship, measure and explain production voice AI.

## Success metrics

| Metric | By launch (6 Dec) | By 90 days (early Mar 2027) |
|---|---|---|
| GitHub stars | 75 | 300 |
| Demo video views (all platforms) | 500 | 2,000 |
| Time from install to first result (fresh machine) | under 5 min | under 5 min |
| Bots on the benchmark leaderboard | 10 | 15, with 3 monthly reruns |
| Scenarios in the library | 12 | 25, with 5 from outside contributors |
| Upstream bug filed through the case study | 1 filed | 1 acknowledged or fixed |
| Recruiter or hiring-manager conversations | 1 | 3 to 5 |

These are estimates for a solo launch with no paid promotion.

## Current state (9 Nov)
- [x] Local scaffold (originally committed as `/workspace/voiceguard` at 2fe4c04; renamed to `/workspace/eunlor` on 9 Nov): mock agent, Media Streams WebSocket bridge, mulaw codec, Docker, 8 tests passing
- [x] Provider research Page
- [x] Name decided: Eunlor (YOON-lor), from Eunomia, the Greek goddess of good order and fair law

## Progress (10 Nov 2026)
- [x] Bot: free local mode (whisper.cpp with an Eunlor prompt and optional `base.en`, Kokoro ONNX, Ollama) and a docker-compose `local` profile
- [x] Bot: 20 YAML scenarios, mock + Ollama judges, scripted + LLM personas, Harbour Leaf demo agent, `eunlor run`
- [x] Bot: failure taxonomy, drop detection, JSON / JUnit / Markdown / HTML reports, CI gate
- [x] Bot: dark reports dashboard (runs, scorecard, call audio + transcript, live SSE, scenario editor, Call My Agent)
- [x] Bot: website widget adapter (fingerprints, a11y + iframes, vision stub) tested on local fixtures only
- [x] Bot: Vapi, ElevenLabs Agents and Pipecat WebSocket adapters, mock-server unit tests, no keys
- [x] Bot: GitHub Actions eval workflow (not pushed), JUnit upload, Markdown PR comment, `eunlor gate`
- [x] Bot: Better Auth (email/password, GitHub, passkeys, personal access tokens), signup modes, localhost-only no-login, Twilio signature on webhooks, Caddy HTTPS compose, `docs/self-hosting.md`
- [ ] Alek: domains, GitHub org, npm/PyPI, @eunlor, Twilio card, API keys — still blocked on him

## Week 1: 9 to 15 Nov. The core runs locally with no keys
- [ ] Bot: adapter interfaces (`Transport`, `STT`, `TTS`, `LLM`, `Scorer`, `Reporter`) and a provider registry
- [ ] Bot: YAML scenario schema (persona, goal, script hints, perturbations, assertions) and a validator
- [ ] Bot: local stack in docker compose (whisper.cpp server, Kokoro, Ollama, mock agent) with `eunlor quickstart`
- [ ] Bot: scorers for task success (state assertions on the mock tool server), latency (VAD on the recording), cost (`prices.yaml`) and pass^k
- [ ] Bot: first 6 scenarios: refund, angry caller, accent, barge-in, silence, prompt injection
- [ ] Bot: measure install to first result on a clean box; target under 5 min
- [x] Alek: confirm the name, or choose an alternative (see Decisions) — decided 9 Nov: Eunlor
- [ ] Alek, this week: secure eunlor.dev and eunlor.com, the GitHub org `eunlor`, the npm and PyPI names, and the @eunlor handle on X (rechecked free on 9 Nov; buy promptly)
- [ ] Alek: sign up for Deepgram ($200 credit) and an LLM key, then add both to the local `.env`. Never share keys in chat.
- [ ] Alek, at the weekend: create the GitHub org `eunlor` and a private repo `eunlor/eunlor`, then let the bot push

## Week 2: 16 to 22 Nov. Hosted mode and real agents
- [ ] Alek: add a card to Twilio (upgrade from trial) and buy one US number (first month free)
- [ ] Bot: Twilio phone transport, live-tested against Alek's own number or bot only
- [ ] Bot: Vapi WebSocket, ElevenLabs Agents WebSocket and generic WebSocket (Pipecat) transports
- [ ] Bot: Deepgram Flux STT, plus ElevenLabs and Deepgram Aura-2 TTS adapters
- [ ] Bot: hallucination scorer (against a knowledge fixture) and policy scorer (regex, timing, LLM judge with evidence quotes)
- [ ] Bot: GitHub Action that posts a scorecard comment to the PR and fails when a gate fails
- [ ] Bot: failure taxonomy and drop detection (see Failure, drops and reporting)
- [ ] Bot: report exporters (JSON, JUnit XML, Markdown PR comment, static HTML) and a CI gate against a baseline
- [ ] Alek: choose the 10 target bots, then deploy or approve each in his own accounts

## Week 3: 23 to 29 Nov. Case study, benchmark, demo
- [ ] Bot: case study. Test the OSS Pipecat and LiveKit example agents, reproduce one real bug, write a minimal repro
- [ ] Alek: review the bug and file it upstream under his account (an evening slot)
- [ ] Bot: benchmark runner with fixed scenario pack v1, 3 to 5 runs per scenario, pass rate and a flaky flag, and a dated JSON scorecard
- [ ] Bot: static leaderboard page from the scorecards (GitHub Pages)
- [ ] Bot: 60-second demo script and an automated demo run (Call My Agent, live transcript, a caught failure, a red CI check)
- [ ] Alek: record the voice-over and screen capture (about 1 hour)
- [ ] Alek: buy eunlor.dev and eunlor.com, and approve the logo
- [ ] Alek: apply to Deepgram for Startups, Cartesia Startups and AssemblyAI Startup Program (the bot drafts the answers)
- [ ] Alek, Sun 29 Nov: make the repo public, tag v0.1.0, publish to npm, publish the leaderboard

## Week 4: 30 Nov to 6 Dec. Launch
- [ ] Bot: README polish, docs site, CONTRIBUTING with a scenario-contribution guide, issue templates, `good first scenario` labels
- [ ] Bot: case-study blog post and benchmark write-up (drafts)
- [ ] Bot: Show HN, X and LinkedIn drafts. The bot never posts them.
- [ ] Alek, Tue 1 Dec at 18:30 Berlin: post Show HN, X and LinkedIn
- [ ] Alek, Thu 3 Dec evening: send the DevRel emails (Deepgram, Cartesia, ElevenLabs, LiveKit, Pipecat/Daily, Vapi), drafted by the bot
- [ ] Alek: set up GitHub Sponsors on apsolut
- [ ] Bot: triage issues and PRs daily; draft the reply to each


## Failure, drops and reporting (Week 2–3)

A call can fail for reasons that should not all be blamed on the agent. The runner classifies every outcome before it is scored or gated.

| Class | What it is | How it is handled |
|---|---|---|
| Setup error | The call never really starts: credentials, tunnel, WebSocket handshake, provider 5xx, wrong number format | Retried twice with backoff. Not scored against the agent. If all attempts fail, the row is a setup error. |
| Mid-call drop | The stream dies or the agent goes silent mid-call (default: more than 8 seconds of silence, or a dead socket) | Scored as an agent failure. The report stores the drop timestamp (ms from call start). |
| Behavioural failure | The call completed, but the judge or a code assertion failed (task, hallucination, policy) | Scored as an agent failure. The report cites the transcript lines the judge used as evidence. |
| Harness crash | A bug or uncaught exception in Eunlor itself | Recorded separately. Not scored against the agent. Fails the suite so we fix the harness. |

**Runs.** Each scenario runs 3 to 5 times. The scorecard shows the pass rate over scored runs only (setup errors and harness crashes are excluded from the denominator). A scenario is flagged flaky when some scored runs pass and some fail.

**Report.** Every run writes a summary (counts by class, pass rates, flaky flags) plus one row per call. Exports: JSON (machine-readable, the source of truth), JUnit XML (CI), a Markdown PR comment, and a static HTML scorecard.

**CI gate.** Compare the new scorecard to a committed baseline. The Action fails the check when a scored pass rate regresses, a new failure class appears on a previously passing scenario, or the harness itself crashed.

## Sponsorship timing
1. Week 1: claim free signup credits only (Deepgram $200, AssemblyAI $50, Speechmatics $100, LiveKit free tier).
2. Week 3, once v0.1 and the demo exist: apply to Deepgram, Cartesia and AssemblyAI startup programs.
3. Week 4, two days after launch: send DevRel emails with the demo, benchmark and star count. Follow up after 7 days.
4. Month 2 or later: Open Collective, if a company asks for invoices. GitHub Secure OSS Fund once the project is established.
5. Sponsored placements are always labeled. The default stack stays local, and sponsors never touch benchmark methodology.

## Decisions needed from Alek
1. **Twilio card**: upgrade the trial (about $20 top-up) before Week 2 phone tests?
2. **Keys**: Deepgram, ElevenLabs (free tier or Starter at $6), and one LLM (OpenAI, Groq or Gemini).
3. **Name**: decided 9 Nov. The project is **Eunlor** (YOON-lor), from Eunomia, the Greek goddess of good order and fair law. The earlier working name was dropped because it clashed with deepfake-detection products.
4. **Secure the name, this week**: buy **eunlor.dev** and **eunlor.com**, create the GitHub org **eunlor**, register the **npm** and **PyPI** package names, and claim **@eunlor** on X. Rechecked on 9 Nov 2026, evening Europe/Berlin: all of these looked free (see the check notes below). Register them promptly; a lookup is not a reservation.
5. **Logo**: the bot generates 3 options in Week 3; Alek picks one.
6. **The 10 target bots**: proposed list in the table below. Alek confirms or swaps.
7. **Monthly benchmark budget**: proposed cap $40 a month.

### Name-availability recheck (9 Nov 2026, evening, Europe/Berlin)
| Asset | Check | Result |
|---|---|---|
| eunlor.dev | Google registry RDAP 404; Google DNS NXDOMAIN | Appears available |
| eunlor.com | IANA RDAP 404 ("Domain not found : eunlor.com"); Google DNS NXDOMAIN | Appears available |
| eunlor.ai (optional extra) | Identity Digital RDAP 404 | Appears available |
| npm `eunlor` | registry.npmjs.org HTTP 404 | Appears available |
| PyPI `eunlor` | pypi.org/pypi/eunlor/json HTTP 404 | Appears available |
| GitHub org and user `eunlor` | api.github.com HTTP 404 | Appears available (0 repos named eunlor) |
| X @eunlor | Official user lookup: user not found | Appears available |

Confirm each one at the registrar or signup page before paying. RDAP and DNS being empty is not a guarantee against reserved names or a same-day registration.

### Proposed 10 target bots (all deployed in Alek's own accounts or run locally)
| # | Bot | Transport |
|---|---|---|
| 1 | Pipecat quickstart / example agent (self-hosted) | WebSocket |
| 2 | LiveKit agent-starter (self-hosted) | LiveKit room (later) or SIP |
| 3 | Vapi template assistant | Vapi WebSocket |
| 4 | ElevenLabs Agents template | ElevenLabs WebSocket |
| 5 | Retell template agent | Web call (later) or phone |
| 6 | Deepgram Voice Agent API demo | WebSocket |
| 7 | OpenAI Realtime agent (own sample) | WebSocket |
| 8 | Eunlor mock agent (baseline) | Built in |
| 9 | Twilio + Pipecat phone agent | Phone |
| 10 | One more community OSS agent Alek likes | WebSocket |

## Risks
| Risk | Mitigation |
|---|---|
| The new name is taken before we register it | Alek registers eunlor.dev, eunlor.com, GitHub org, npm, PyPI and @eunlor this week |
| Leaderboard seen as unfair by vendors | Fixed, published scenarios; dated scorecards; config disclosed; vendors may submit their best config |
| Calling third-party agents without permission (TCPA, terms) | Test only agents Alek deploys or has written permission for |
| Costs creep (platform minutes on target agents) | 3 runs × 6 scenarios on the leaderboard, a hard cap in config, WebSocket over phone |
| Local mode is too slow on CPU | Latency measured from the recording; small models by default; GPU optional |
| Day-job time conflicts | Bot works in the day; Alek's tasks fit in 30-minute evening slots |
| Case study finds no real bug | Run 6+ scenarios on 2 OSS agents; fall back to a documented limitation with a repro |
| Vendor API changes break adapters | Contract tests on recorded fixtures; nightly smoke run |

## Launch checklist
- [x] Name decided: Eunlor (YOON-lor)
- [ ] Domain, GitHub org, npm, PyPI and @eunlor handles secured
- [ ] Logo final
- [ ] Repo public with MIT LICENSE, README, CONTRIBUTING, CODE_OF_CONDUCT and SECURITY
- [ ] `docker compose up` to first scorecard in under 5 min on a clean machine, with no keys
- [ ] 12 scenarios in the library, each with a pass condition
- [ ] GitHub Action published, with an example PR showing a red check
- [ ] Failure taxonomy, multi-run scorecards (JSON, JUnit, Markdown, HTML) and CI gate against a baseline
- [ ] Leaderboard live with a dated scorecard for 10 bots and a published methodology
- [ ] 60-second demo video uploaded and embedded in the README
- [ ] Case-study post published; upstream issue linked
- [ ] npm package `v0.1.0` published
- [ ] Show HN, X and LinkedIn drafts approved by Alek; posted by Alek in an evening slot
- [ ] DevRel email drafts ready
- [ ] No keys or secrets in git history (gitleaks scan)
