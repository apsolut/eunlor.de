# Eunlor dashboard QA findings

Independent QA reviewer. Source not edited by QA. Scratch: `/workspace/eunlor-qa/`.
Viewports: **1440×900** (desktop) and **390×844** (mobile). Axe: wcag2a/aa + best-practice.

| id | severity | page/state | viewport | description | screenshot path | status |
|---|---|---|---|---|---|---|
| QA-001 | P0 | `/dashboard/calls/:missing` | both | Missing call used to 500-stack-overflow. **Verified in `a854d11` and re-checked in run-3:** branded 404, title “Call not found”, axe clean. | `/workspace/eunlor-qa/shots/run-2/dash-404-1440.png` | verified |
| QA-002 | P1 | Call inspection `/dashboard/calls/local-e2e` | both | Caller line was labelled `bot`. **Verified:** “Hello from Eunlor…” is `caller`. | `/workspace/eunlor-qa/shots/run-3/dash-calls_local-e2e-1440-fold.png` | verified |
| QA-003 | P1 | Global keyboard a11y | 1440 | Focus ring on nav pills is visible in screenshots (run-2 and run-3). | `/workspace/eunlor-qa/shots/run-2/focus-tab-1440.png` | verified |
| QA-004 | P1 | Suite scorecard filters | both | all / failed / flaky pills work; empty filter copy is present. | `/workspace/eunlor-qa/shots/run-2/suite-flaky-empty-1440.png` | verified |
| QA-005 | P1 | Suite KPI “Cost / baseline Δ” | both | Baseline file loads (`+10.0 pp` / `0.0 pp vs baseline`). Remaining hero-number issue is QA-027. | `/workspace/eunlor-qa/shots/run-2/dash-runs_suite-2026-11-10T010354-797Z-1440-fold.png` | verified |
| QA-006 | P2 | Global a11y (axe `color-contrast`) | both | Dashboard and auth pages in run-2/run-3 report **0 axe violations** (login/signup 404 on auth-off is expected). | `/workspace/eunlor-qa/shots/run-3/overview-1440-fold.png` | verified |
| QA-007 | P2 | Call inspection two-column layout | 1440 | Audio + Judge share a top edge. | `/workspace/eunlor-qa/shots/run-3/dash-calls_local-e2e-1440-fold.png` | verified |
| QA-008 | P2 | Suite / call `0 ms` timings | both | New mock suites show seeded ms. Residual duration mismatch is QA-020. | `/workspace/eunlor-qa/shots/run-2/dash-calls_b9021f91-c57b-4e06-910b-edcb24be434b_suite_suite-2026-11-10T015003-324Z-1440-fold.png` | verified |
| QA-009 | P2 | Runs list mobile UUID wrap | 390 | Stacked rows; wrap is acceptable. | `/workspace/eunlor-qa/shots/run-2/runs-390-full.png` | verified |
| QA-010 | P2 | Runs empty state | both | True empty History is reachable when examples are not opted in (`EUNLOR_SHOW_EXAMPLES=1` is required to inject `docs/examples/`). Empty copy offers `eunlor seed-demo`. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/runs-empty-1440.png` | fixed |
| QA-011 | P2 | Failed call judge panel | 1440 | Per-criterion PASS/FAIL with evidence. | `/workspace/eunlor-qa/shots/run-2/dash-calls_b9021f91-c57b-4e06-910b-edcb24be434b_suite_suite-2026-11-10T015003-324Z-1440-fold.png` | verified |
| QA-012 | P2 | Suite KPI barge-in | both | `barge-in p50 251 ms` or `—`. | `/workspace/eunlor-qa/shots/run-2/dash-runs_suite-2026-11-10T010354-797Z-1440-fold.png` | verified |
| QA-013 | P2 | Scenario editor | 390 | Textarea is `width: 100%` with `overflow-wrap: anywhere` and panels use `min-width: 0` so long `goal:` lines wrap instead of clipping the panel. **Fixed in `2e672bb`.** | `/workspace/eunlor-qa/shots/run-3/dash-scenarios-390.png` | fixed |
| QA-014 | P3 | Live call idle | both | **Verified in run-3:** idle state now explains “No call is running”, how to start (`eunlor call --local`), and a Call my agent button. (Minor leftover: awkward spaces around the inline code, lots of unused stage — see QA-018.) | `/workspace/eunlor-qa/shots/run-3/live-idle-1440.png` | verified |
| QA-015 | P3 | Runs / overview pass rate | both | Unscored rates now render as **`—`**, matching other empty values. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/overview-empty-1440.png` | fixed |
| QA-016 | P3 | Copy grammar | both | **Verified in run-3:** “Suite · 1 scenario”, “3 calls across 1 scenario.” | `/workspace/eunlor-qa/shots/run-3/dash-runs-1440-fold.png` | verified |
| QA-017 | P3 | Example fixture transcript | both | “Hello from Eunlor.” | `/workspace/eunlor-qa/shots/run-3/dash-calls_local-e2e-1440-fold.png` | verified |
| QA-018 | P3 | Live / Call-my-agent unused stage | 1440 | Live idle is a bordered empty-state card with CLI hint and Call my agent CTA; remaining dark canvas is the midnight shell, not a missing control. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/live-idle-1440.png` | fixed |
| QA-019 | P3 | 404 error document | both | Real HTML 404 with title/lang. Remaining href bug is QA-028. | `/workspace/eunlor-qa/shots/run-2/dash-404-1440.png` | verified |
| QA-020 | P2 | Call inspection `local-e2e` | 1440 | Header duration prefers `audioDurationMs` / inbound WAV length so it matches the player (e.g. 4053 ms), not the full timeline end. **Fixed in `2e672bb`.** | `/workspace/eunlor-qa/shots/run-3/dash-calls_local-e2e-1440-fold.png` | fixed |
| QA-021 | P2 | Runs list KIND column | 1440 | Kind column is nowrap with tighter padding and a min-width so “call” is not clipped to “cal”. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/runs-populated-1440.png` | fixed |
| QA-022 | P2 | Settings empty tables | 1440 | Empty tokens/invites use a single `colspan` cell (“No tokens yet.” / “No invites yet.”) instead of a one-column broken row. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/settings-1440.png` | fixed |
| QA-023 | P1 | Settings forms | 390 | Inline forms stack at `max-width: 900px`: Mode then Save, Name then Create token, email then Create invite. Winning CSS is at the end of the stylesheet so a later desktop row rule cannot override it. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/settings-token-390.png` | fixed |
| QA-024 | P2 | `/login` copy | both | Lede mentions GitHub only when the GitHub provider is configured. Default self-host copy is “Email and password, or a passkey.” **Fixed in `2e672bb`.** | `docs/screenshots/matrix/login-1440.png` | fixed |
| QA-025 | P3 | Rail footer | 1440 | `.rail-foot` no longer uses `text-transform: uppercase`, so “Local · $0 mode” and signed-in emails stay readable. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/settings-1440.png` | fixed |
| QA-026 | P3 | Timestamps | both | **Verified in run-3:** Generated / When cells use Berlin-local short dates (`10 Nov, 02:57`, `9 Nov, 21:07`). Suite title is also “Local suite · 10 Nov, 02:57”. | `/workspace/eunlor-qa/shots/run-3/dash-runs-1440-fold.png` | verified |
| QA-027 | P3 | Suite KPI “Cost / baseline Δ” | both | A near-zero delta renders as **`0 pp`** with hint “on baseline”. Real moves still show a signed `±N.N pp`. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/suite-failed-1440.png` | fixed |
| QA-028 | P2 | Missing-call 404 | both | “Back to runs” now points at `/dashboard/runs`, not Overview. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/call-missing-1440.png` | fixed |
| QA-029 | P1 | `pnpm build` / TypeScript | n/a | Verdict comparison uses `CallVerdict` value `'passed'`. `pnpm exec tsc --noEmit` and `pnpm build` are green in `2e672bb`. **Fixed in `2e672bb`.** | (build log) | fixed |
| QA-030 | P1 | Scenario editor POST | both | `loadScenarioSource` validates the draft first; `writeFileSync` runs only after it loads. Invalid YAML returns 400: “The draft was not saved. The file on disk is unchanged.” Covered by unit + e2e tests. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/scenarios-invalid-1440.png` | fixed |
| QA-031 | P3 | Overview “Recent pass rate” | both | Hero is a call-weighted average across scored suites (`overviewPassRate`), not the newest 1-call failure. Hint reads “Weighted across N suites”. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/overview-1440.png` | fixed |
| QA-032 | P3 | Primary nav | 390 | Mobile nav is a single horizontally scrollable row (`flex-wrap: nowrap; overflow-x: auto`), including “Call my agent”, Settings, and Sign out. Rail no longer stretches a gap under the tabs on short pages. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/live-idle-390.png` | fixed |

| WD-001 | P2 | Call judge_error panel | 1440 | Empty divider above `judge_error` (`.reason` border-top with no score rows). Border is omitted when the reason block is the first child of the judge body. **Fixed in `2e672bb`.** Merged from `docs/watchdog-findings.md` (2026-11-10 02:55 Berlin). | `docs/screenshots/matrix/call-judge-error-1440.png` | verified (watchdog 03:10) |
| WD-002 | P2 | Primary nav wrap | 390 | Same as QA-032: single scrollable tab row. **Fixed in `2e672bb`.** | `docs/screenshots/matrix/live-idle-390.png` | verified (watchdog 03:10) |
| WD-003 | P2 | Live idle empty state | 390 | Empty state is a bordered card flush with the 16px stage gutter (no extra 40px indent). **Fixed in `2e672bb`.** | `docs/screenshots/matrix/live-idle-390.png` | verified (watchdog 03:10) |
| WD-004 | P2 | Suite scorecard pass-rate card | 1440 | "66.7%" with subline "2 passed · 1 failed · 1 judge error" does not reconcile with "7 calls across 4 scenarios" and the per-scenario rows (1/1, 0/3, 1/2, 0/0). Make the denominator explicit (e.g. "2 of 3 scored scenarios" or per-call) so the headline number can be checked by eye. | `docs/screenshots/suite-1440.png` | open |
| WD-005 | P2 | Suite scorecard cost card | 1440 | Card was titled "COST / BASELINE Δ" with a pass-rate delta as the headline. Retitled to "Baseline Δ"; $0 local stays in the hint. **Fixed in the two-column / live / overview pass.** | `docs/screenshots/matrix/suite-all-1440.png` | fixed |
| WD-006 | P2 | Suite scenario tables, failed run detail | 1440 | `run 2 · flaky-2` is FAILED but DETAIL is "—". Every failed run should show its failure reason (taxonomy label or judge reason). | `docs/screenshots/suite-1440.png` | open |
| WD-007 | P3 | Suite scenario tables column alignment | 1440 | VERDICT/DURATION/AGENT TTFW columns sit at different x positions in each scenario table (auto table layout). Use a shared fixed column template so the stacked tables line up. | `docs/screenshots/suite-1440.png` | open |
| WD-008 | P3 | Call judge panel indent | 1440 | In the judge_error state the `judge_error` label and reason are indented ~16px further than the Audio/Transcript card content. Align to the card padding. | `docs/screenshots/matrix/call-judge-error-1440.png` | open |


## Loop log

### Run-1 — 2026-11-10 02:07–02:15 Europe/Berlin

- **Commit:** `e7b645b`
- **Captures:** `/workspace/eunlor-qa/shots/run-1/`
- Opened QA-001–QA-019.

### Run-2 — 2026-11-10 02:50–02:54 Europe/Berlin

- **Commit:** `a854d11` (includes Better Auth and polish).
- **Captures:** `/workspace/eunlor-qa/shots/run-2/` and `.../auth/`
- Verified most P0/P1 dashboard bugs from run-1; opened QA-020–QA-027.

### Run-3 — 2026-11-10 02:56–03:02 Europe/Berlin

- **Code under test:** uncommitted **working tree** on top of `a854d11` (no newer commit existed; `src/dashboard/*`, `src/auth/*`, `src/live/`, Overview, live-client, format helpers, etc. were dirty). Stated explicitly so this is not mistaken for a clean HEAD review.
- **Servers:** `tsx` mock unauth `127.0.0.1:18084`; auth-on `127.0.0.1:18085`. `pnpm build` failed (QA-029).
- **Data:** mock book-table (pass) + buggy-refund (fail) suites, copied local-e2e / 20-scenario suite, docs/examples.
- **Captures:** `/workspace/eunlor-qa/shots/run-3/` and `.../auth/` (54 automated shots + overview, live idle, invalid YAML, settings, focus).
- **States reviewed:** Overview (desktop+mobile), Runs, suite filters, call pass/fail, 404, live idle, scenarios + invalid YAML, Call my agent, first-user login/signup, login error, settings desktop+mobile, signed-in Overview.
- **Axe:** 0 violations on dashboard and settings. Console: `/transcripts` SSE is 200 (Playwright abort on navigation is not a product 404); `/api/live/state` returns `idle`.
- **Verified this loop:** QA-014, QA-016, QA-026.
- **Still open:** QA-010, 013, 015, 018, 020–025, 027.
- **Opened:** QA-028–QA-032.

## Counts after run-3

| severity | open | verified |
|---|---|---|
| P0 | 0 | 1 |
| P1 | 3 | 4 |
| P2 | 7 | 6 |
| P3 | 6 | 5 |
| **total** | **16 open** | **16 verified** |

## Worst remaining (builder should take these next)

1. **QA-030 (P1)** — Scenario editor writes invalid YAML to disk before validating, destroying the previous file.
2. **QA-029 (P1)** — `pnpm build` / `tsc` is broken (`views.ts:136` `'pass'` vs `CallVerdict`).
3. **QA-023 (P1)** — Settings forms still fall apart at 390px (Save vs Mode, Create token/invite).

Honorable mention: **QA-020** (8093 ms vs 4.05s audio) and **QA-021** (“cal” clipped KIND column).

## Best current screenshots (run-3)

- Overview desktop: `/workspace/eunlor-qa/shots/run-3/overview-1440-fold.png`
- Overview mobile: `/workspace/eunlor-qa/shots/run-3/dash--390-fold.png`
- Runs desktop: `/workspace/eunlor-qa/shots/run-3/dash-runs-1440-fold.png`
- Call pass: `/workspace/eunlor-qa/shots/run-3/dash-calls_local-e2e-1440-fold.png`
- Live idle: `/workspace/eunlor-qa/shots/run-3/live-idle-1440.png`
- Invalid YAML: `/workspace/eunlor-qa/shots/run-3/scenarios-invalid-1440.png`
- Settings desktop: `/workspace/eunlor-qa/shots/run-3/auth/settings-1440.png`
- Settings mobile (failure): `/workspace/eunlor-qa/shots/run-3/auth/settings-390.png`
- Login: `/workspace/eunlor-qa/shots/run-3/auth/login-first-1440.png`


### Builder — 2026-11-10 03:05 Europe/Berlin

- **Commit:** `2e672bb` (`feat(dashboard): live console, overview, and QA P1–P3 fixes`). Local commit only; not pushed.
- **Build:** `pnpm exec tsc --noEmit` and `pnpm build` green. Unit: 72 passed, 1 skipped. Playwright e2e: 9/9.
- **P1s:** QA-030 (validate-before-write + unit/e2e), QA-029 (CallVerdict `passed`), QA-023 (settings forms stack at 390).
- **Also closed:** QA-010, 013, 015, 018, 020–022, 024, 025, 027, 028, 031, 032, and watchdog WD-001–WD-003 (merged from `docs/watchdog-findings.md`).
- Matrix recaptured under `docs/screenshots/matrix/` (29 states × 2 viewports). Official shots in `docs/screenshots/` updated from that matrix.

## Counts after `2e672bb`

| severity | open | verified/fixed |
|---|---|---|
| P0 | 0 | 1 |
| P1 | 0 | 7 |
| P2 | 0 | 16 |
| P3 | 0 | 11 |
| **total** | **0 open** | **35 verified/fixed** (includes WD-001–003) |

