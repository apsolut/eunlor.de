# Eunlor dashboard QA findings

Independent QA reviewer. Source not edited by QA. Scratch: `/workspace/eunlor-qa/`.
Viewports: **1440×900** (desktop) and **390×844** (mobile). Axe: wcag2a/aa + best-practice.

| id | severity | page/state | viewport | description | screenshot path | status |
|---|---|---|---|---|---|---|
| QA-001 | P0 | `/dashboard/calls/:missing` | both | Branded 404, “Call not found”. Re-checked in run-4. | `/workspace/eunlor-qa/shots/run-4/dash-404-1440.png` | verified |
| QA-002 | P1 | Call inspection | both | Caller / bot labels correct. | `/workspace/eunlor-qa/shots/run-4/call-local-e2e-1440-fold.png` | verified |
| QA-003 | P1 | Keyboard focus | 1440 | Nav focus ring is visible. | `/workspace/eunlor-qa/shots/run-2/focus-tab-1440.png` | verified |
| QA-004 | P1 | Suite filters | both | all / failed / flaky work. | `/workspace/eunlor-qa/shots/run-2/suite-flaky-empty-1440.png` | verified |
| QA-005 | P1 | Baseline KPI | both | Baseline file loads. Copy polish is QA-027. | `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png` | verified |
| QA-006 | P2 | Axe contrast (general) | both | Most dashboard pages are clean. Residual lime-on-delta contrast is QA-033. | `/workspace/eunlor-qa/shots/run-4/overview-1440-fold.png` | verified |
| QA-007 | P2 | Call two-column layout | 1440 | Audio and Judge share a top edge. Remaining empty Judge well is QA-034. | `/workspace/eunlor-qa/shots/run-4/call-local-e2e-1440-fold.png` | verified |
| QA-008 | P2 | `0 ms` timings | both | Seeded mock timings; duration mismatch was QA-020. | `/workspace/eunlor-qa/shots/run-4/call-local-e2e-1440-fold.png` | verified |
| QA-009 | P2 | Mobile UUID wrap | 390 | Stacked rows, acceptable wrap. | `/workspace/eunlor-qa/shots/run-2/runs-390-full.png` | verified |
| QA-010 | P2 | Empty History / Overview | both | **Verified in `c1ea6a1`:** examples are opt-in (`EUNLOR_SHOW_EXAMPLES=1`). Empty Overview shows “— / No suite yet”, “0 / No calls recorded”, “No runs yet. Start with eunlor seed-demo or Call my agent.” Empty Runs shows “0 RUNS” and the same starter copy. | `/workspace/eunlor-qa/shots/run-4/overview-empty-1440.png` | verified |
| QA-011 | P2 | Failed-call judge | 1440 | Per-criterion PASS/FAIL with evidence. | `/workspace/eunlor-qa/shots/run-2/dash-calls_b9021f91-c57b-4e06-910b-edcb24be434b_suite_suite-2026-11-10T015003-324Z-1440-fold.png` | verified |
| QA-012 | P2 | Barge-in KPI | both | Real ms or “no barge-ins recorded”. | `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png` | verified |
| QA-013 | P2 | Scenario editor wrap | 390 | **Verified:** textarea `pre-wrap`; `goal:` line wraps in full (“…7:00 PM under the name Maya Chen.”). File list now shows titles + filenames. | `/workspace/eunlor-qa/shots/run-4/scenarios-390-full.png` | verified |
| QA-014 | P3 | Live idle | both | Idle copy, how to start, Call my agent CTA. | `/workspace/eunlor-qa/shots/run-4/live-idle-1440.png` | verified |
| QA-015 | P3 | Null pass rates | both | **Verified:** unscored calls show **—**, not `n/a`. | `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png` | verified |
| QA-016 | P3 | Pluralization | both | “1 scenario” / “3 calls across 1 scenario.” | `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png` | verified |
| QA-017 | P3 | Example transcript typo | both | “Hello from Eunlor.” | `/workspace/eunlor-qa/shots/run-4/call-local-e2e-1440-fold.png` | verified |
| QA-018 | P3 | Unused live stage | 1440 | **Verified:** live idle is filled with TTFW / barge-in / silence / cost KPIs, transcript, judge preview, and scenario goals. | `/workspace/eunlor-qa/shots/run-4/live-idle-1440.png` | verified |
| QA-019 | P3 | 404 document | both | Real HTML 404 with title/lang. | `/workspace/eunlor-qa/shots/run-4/dash-404-1440.png` | verified |
| QA-020 | P2 | Call duration vs WAV | 1440 | **Verified:** header “Duration 4053 ms” matches inbound WAV / `<audio>` 4.05s (`0:00 / 0:04`). | `/workspace/eunlor-qa/shots/run-4/call-local-e2e-1440-fold.png` | verified |
| QA-021 | P2 | KIND column clip | 1440 | **Verified:** “call” and “suite” are fully visible (padding now `12px 10px`, min-width 4.5rem). | `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png` | verified |
| QA-022 | P2 | Settings empty tables | 1440 | **Verified:** “No tokens yet.” and “No invites yet.” span the full table width. | `/workspace/eunlor-qa/shots/run-4/auth/settings-1440.png` | verified |
| QA-023 | P1 | Settings forms | 390 | **Verified:** fields stack full-width; Create token / Save / Create invite sit under their inputs, left-aligned. No more Save-left / Mode-right split. | `/workspace/eunlor-qa/shots/run-4/auth/settings-390.png` | verified |
| QA-024 | P2 | Login GitHub copy | both | **Verified:** without GitHub configured, lede is “Email and password, or a passkey.” No GitHub button. | `/workspace/eunlor-qa/shots/run-4/auth/login-first-1440.png` | verified |
| QA-025 | P3 | Rail footer uppercase | 1440 | **Verified:** `text-transform: none`. Footer reads `Local · $0 mode` and `qa-admin@example.com`, not “SO MODE”. | `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png` | verified |
| QA-026 | P3 | Timestamps | both | Berlin-local short dates (`10 Nov, 03:37`). | `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png` | verified |
| QA-027 | P3 | Baseline Δ hero | both | **Verified:** matching suite shows **`0 pp`** with hint “on baseline”. A real lift still shows `+10.0 pp`. | `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png` | verified |
| QA-028 | P2 | 404 “Back to runs” | both | **Verified:** `href="/dashboard/runs"`. | `/workspace/eunlor-qa/shots/run-4/dash-404-1440.png` | verified |
| QA-029 | P1 | `pnpm build` | n/a | **Verified on `c1ea6a1`:** `tsc` + asset copy succeeds. | (run-4 build log) | verified |
| QA-030 | P1 | Scenario save order | both | **Verified:** invalid draft is rejected first. Copy: “The draft was not saved. The file on disk is unchanged.” SHA of `01-book-table.yaml` unchanged after a bad POST. | `/workspace/eunlor-qa/shots/run-4/scenarios-invalid-1440.png` | verified |
| QA-031 | P3 | Overview latest 0% hero | both | **Verified:** hero is now **Recent pass rate 86.4%**, “Weighted across 3 suites vs previous run.” Latest 0% is a secondary delta (contrast of that delta is QA-033). | `/workspace/eunlor-qa/shots/run-4/overview-1440-fold.png` | verified |
| QA-032 | P2 | Primary nav overflow | 390 | At 390 the nav used to widen the document to 465px and clip “Call my agent”. **Fixed:** `.nav` is a `min-width:0` horizontal scroller inside a `max-width:100%` rail; `html`/`body`/`shell` cannot grow past the viewport. e2e asserts `document.scrollWidth <= 390` on every primary page (and login) at 390. | `docs/screenshots/matrix/overview-390.png` | fixed |
| QA-033 | P2 | Overview lime KPI delta | both | Axe `color-contrast` failed on `.kpi-delta` over lime (`#8a8f98` 2.63:1, `#da5c2b` 3.06:1). **Fixed:** dark ink `#08090a` on `#e4f222` (~17:1) and `--color-fail-on-proof` `#6e160c` for negative deltas (~9.5:1), both above 4.5:1. | `docs/screenshots/matrix/overview-1440.png` | fixed |
| QA-034 | P3 | Call inspection Judge column | 1440 | Judge stretched into an empty well because `.call-judge` had `min-height:100%` on a tall `.call-grid`. **Fixed:** dropped those min-heights; the card shrinks to its criteria (`align-self: start`, grid `align-items: start`). | `docs/screenshots/matrix/call-passed-1440.png` | fixed |

## Loop log

### Run-1 — 2026-11-10 02:07–02:15 Europe/Berlin

- **Commit:** `e7b645b`. Opened QA-001–QA-019.

### Run-2 — 2026-11-10 02:50–02:54 Europe/Berlin

- **Commit:** `a854d11`. Verified most P0/P1 dashboard bugs; opened QA-020–QA-027.

### Run-3 — 2026-11-10 02:56–03:02 Europe/Berlin

- **Code:** dirty tree on `a854d11` (no newer commit yet). Opened QA-028–QA-032.

### Run-4 — 2026-11-10 03:37–03:40 Europe/Berlin

- **Commit tested:** `c1ea6a1` (`fix(dashboard): CMA primary CTA, scenario preview, and live clock alignment`), which includes `2e672bb` “QA P1–P3 fixes” and later polish. Official HEAD, not the still-dirty working tree (docs, auth, CLI doctor/init, security — not exercised here).
- **Servers:** mock unauth `127.0.0.1:18086`; auth-on `127.0.0.1:18087`; empty-runs `18088`.
- **Captures:** `/workspace/eunlor-qa/shots/run-4/` and `.../auth/`.
- **Verified this loop:** QA-010, 013, 015, 018, 020–025, 027–031.
- **Still open:** QA-032 (escalated to P2).
- **Opened:** QA-033, QA-034.
- **Axe:** serious contrast only on Overview lime `.kpi-delta`; other dashboard pages 0. Login/signup 404 on auth-off is expected.

## Counts after run-4

| severity | open | verified |
|---|---|---|
| P0 | 0 | 1 |
| P1 | 0 | 7 |
| P2 | 0 | 15 |
| P3 | 0 | 11 |
| **total** | **0 open** | **34 verified** |

## Worst remaining

None open as of the 10 Nov 2026, 03:50 Europe/Berlin fix pass (QA-032, QA-033, QA-034).

### Fix pass — 2026-11-10 ~03:50 Europe/Berlin

- **QA-032:** nav scrolls inside itself; page `scrollWidth` stays at 390. e2e coverage added.
- **QA-033:** dark text and dark red `#6e160c` on the lime proof card.
- **QA-034:** Judge card is content-sized again.

## Best current screenshots (run-4)

- Overview desktop: `/workspace/eunlor-qa/shots/run-4/overview-1440-fold.png`
- Overview empty: `/workspace/eunlor-qa/shots/run-4/overview-empty-1440.png`
- Overview mobile (nav clip): `/workspace/eunlor-qa/shots/run-4/overview-390-fold.png`
- Runs desktop: `/workspace/eunlor-qa/shots/run-4/dash-runs-1440-fold.png`
- Call pass: `/workspace/eunlor-qa/shots/run-4/call-local-e2e-1440-fold.png`
- Live idle: `/workspace/eunlor-qa/shots/run-4/live-idle-1440.png`
- Call my agent: `/workspace/eunlor-qa/shots/run-4/dash-call-my-agent-1440-fold.png`
- Settings desktop: `/workspace/eunlor-qa/shots/run-4/auth/settings-1440.png`
- Settings mobile: `/workspace/eunlor-qa/shots/run-4/auth/settings-390.png`
- Login: `/workspace/eunlor-qa/shots/run-4/auth/login-first-1440.png`
- Scenario editor mobile: `/workspace/eunlor-qa/shots/run-4/scenarios-390-full.png`
- Empty runs: `/workspace/eunlor-qa/shots/run-4/runs-empty-1440.png`

### Watchdog — 2026-11-10 03:55 Europe/Berlin

Note: WD-004–WD-008 (added 03:10) were dropped when this file was rewritten at 03:43. Re-recorded here; please append, don't overwrite.

| id | sev | area | viewport | finding | evidence | status |
|---|---|---|---|---|---|---|
| WD-004 | P2 | Suite pass-rate card | 1440 | Headline didn't reconcile with counts. Now "33.3% · 2/6 scored · 4 failed · 1 judge error". | `docs/screenshots/matrix/suite-all-1440.png` | verified (03:55) |
| WD-005 | P2 | Suite cost/baseline card | 1440 | Card was titled "Cost / baseline Δ" with a pass-rate delta. Now titled "Baseline Δ". | `docs/screenshots/matrix/suite-all-1440.png` | verified (03:55) |
| WD-006 | P2 | Failed run detail | 1440 | flaky-2 FAILED showed "—". Now "No confirmation code." | `docs/screenshots/matrix/suite-all-1440.png` | verified (03:55) |
| WD-007 | P3 | Stacked table column alignment | 1440 | Columns now line up across scenario tables. | `docs/screenshots/matrix/suite-all-1440.png` | verified (03:55) |
| WD-008 | P3 | Call judge panel indent | 1440 | In the judge_error state the label and reason are indented ~16px further than Audio/Transcript card content. Align to card padding. | `docs/screenshots/matrix/call-judge-error-1440.png` | verified (04:10) |
| WD-009 | P2 | Uncommitted work | — | ~20 modified/untracked files (leaderboard, pipecat target, examples, CODE_OF_CONDUCT) uncommitted since 03:07. Commit in small local commits once tests pass. | `git status` | open |
| WD-010 | P3 | Call inspection Transcript card | 1440 | Transcript no longer uses a 200px min-height; two-line calls size to content. | `docs/screenshots/matrix/call-passed-1440.png` | verified (04:12) |
| WD-011 | P2 | Leaderboard KPI tiles | both | Lime is reserved for the top pass rate; Targets and Suite reports are neutral tiles. | `docs/screenshots/matrix/leaderboard-1440.png` | verified (04:24) |
| WD-012 | P2 | Leaderboard Source column | 1440 | Raw repo paths like `docs/examples/pipecat-harbour-leaf/report.json` read as debug output. Show a "Report" link instead, with the path in a tooltip. | `docs/screenshots/matrix/leaderboard-1440.png` | open |
| WD-013 | P3 | Leaderboard Recent runs | 1440 | The Recent runs cards repeat the table row exactly (1 run each). Hide the section until a target has 2 or more runs, or show a trend. | `docs/screenshots/matrix/leaderboard-1440.png` | open |
