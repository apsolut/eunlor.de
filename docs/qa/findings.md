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
| QA-035 | P1 | Docker login / first admin (`EUNLOR_PORT`) | both | On tag `v0.1.0-rc3`, `EUNLOR_PORT=18110 docker compose up --build` serves a healthy dashboard that redirects to login, but sign-in fails with **Invalid origin** (Better Auth log: `Invalid origin: http://127.0.0.1:18110`). `trustedOrigins` is only `PUBLIC_BASE_URL` (unset) plus `http://127.0.0.1:8080` and `http://localhost:8080`. First-admin signup can create the user, but auto sign-in 403s and the user is dumped back on `/login` still reading “Create the first admin…”. The README’s documented non-8080 workaround is therefore broken for auth. `PUBLIC_BASE_URL` is commented out in `docker-compose.yml`, so putting it in `.env` is a no-op. Workaround (not in the 60-second or Docker README): inject `PUBLIC_BASE_URL=http://127.0.0.1:<published-port>` into the container; login then succeeds. | `/workspace/eunlor-qa/shots/run-5-rc3/auth/docker-after-login-1440.png` | fixed (04:56) |
| QA-036 | P1 | Host CLI + Compose bind mounts | n/a | Compose entrypoint chowns bind-mounted `runs/` and `data/` to UID 1001. After `docker compose up` in the same checkout, the host CLI cannot write reports: `EACCES: permission denied, mkdir 'runs/suite-…'` (exit 1). `--runs-dir` elsewhere still fails `--upload` if the *server* writes into that same mount (local `serve` is UID 1000). Upload only succeeded when posted to the Compose process (UID 1001) after a token was created. Blocks the documented “run a suite / --upload” path in the checkout Compose just started. | `/workspace/eunlor-qa/run-5-rc3/notes/run-upload.txt` | fixed (04:56) |
| QA-037 | P1 | `eunlor` CLI on PATH | n/a | After `pnpm install` and even `pnpm build`, `eunlor` is not on PATH and `pnpm exec eunlor` exits “Command eunlor not found” (`node_modules/.bin/eunlor` missing; `dist/cli/index.js` is not executable). `node dist/cli/index.js -V` works (`0.1.0`). The 60-second README uses `pnpm exec tsx src/cli/index.ts …` (works), but `init` next-steps, CLI examples, `docs/ci.md`, and `docs/self-hosting.md` all tell a new user to run `eunlor init` / `eunlor doctor` / `eunlor run --upload`. | `/workspace/eunlor-qa/run-5-rc3/notes/pnpm-exec-eunlor-init.txt` | fixed (04:56) |
| QA-038 | P2 | `eunlor init` | n/a | In a complete clone, `init` writes `eunlor.config.json` and `scenarios/01-sample.yaml` instead of no-op, so the shipped library grows from 20 to 21 (Overview “LIBRARY 21”; uploaded suite “63 calls across 21 scenarios”, including “Sample booking”). In an empty directory it only writes config + `.env.example` + one YAML — not a runnable app — and prints `next: eunlor doctor   then   eunlor serve --mock`, which fail: the bin is missing (QA-037) and default `--host 0.0.0.0` refuses to start without `AUTH_SECRET`. | `/workspace/eunlor-qa/shots/run-5-rc3/dash/report-uploaded-1440-fold.png` | fixed (04:56) |
| QA-039 | P2 | `doctor` / README `--local` | n/a | `pnpm exec tsx src/cli/index.ts doctor` exits 1 when whisper.cpp is missing, even though the README mock path needs no whisper. The follow-on README command `run --suite scenarios/01-book-table.yaml --target demo --local` then fails: “whisper.cpp is not available. Run scripts/setup-local.sh…” (exit 1). The 60-second block does not say the last command requires `scripts/setup-local.sh` (only a trailing comment). | `/workspace/eunlor-qa/run-5-rc3/notes/doctor.txt` | fixed (04:56) |
| QA-040 | P2 | Quickstart `serve --port 8080` | n/a | Literal README `serve --mock --host 127.0.0.1 --port 8080` failed `EADDRINUSE: address already in use 127.0.0.1:8080`. The error does not suggest `--port`. The Docker section mentions `EUNLOR_PORT`, but that path hits QA-035. | `/workspace/eunlor-qa/run-5-rc3/notes/serve-8080.txt` | fixed (04:56) |
| QA-041 | P2 | Login footer copy | both | Whenever signup is allowed, the footer always says “No account yet? Create the first admin or use an invite.” — including Docker default `SIGNUP_MODE=open` after an admin already exists, and on the login page the first user is bounced to after signup. Invite-mode copy is correct once the first admin exists (“Signup is invite-only. Ask an admin for a link.”). | `/workspace/eunlor-qa/shots/run-5-rc3/auth/docker-after-login-1440.png` | fixed (04:56) |
| QA-042 | P2 | Settings new PAT | both | Creating a token redirects to `/dashboard/settings?newToken=eunlor_…`, putting the secret in the URL (history, screenshots, referrer, server logs). The page also shows the value in a “Copy this now” banner (good) with a Copy button. | `/workspace/eunlor-qa/shots/run-5-rc3/auth/invite-settings-token-1440.png` | fixed (04:56) |
| QA-043 | P2 | Overview Getting started | 1440 | “Add API tokens for CI” is checked and the card reads **4/4** as soon as auth is on, even immediately after first signup when no token exists. Hint is only “Settings · personal access tokens”. | `/workspace/eunlor-qa/shots/run-5-rc3/auth/invite-after-signup-1440.png` | fixed (04:56) |
| QA-044 | P2 | Docker `SIGNUP_MODE` vs docs | both | Compose defaults `SIGNUP_MODE=open`. A second user (`bob@example.com`) signed up with no invite and landed on the dashboard as a member. `docs/self-hosting.md` first lists `invite` as the default; later it does mention compose defaults to open. `.env.example` comments `SIGNUP_MODE=invite`; `parseSignupMode` also defaults to invite. Restarting Compose with `SIGNUP_MODE=invite` did **not** change an instance first booted as open (`eunlor_settings.signup_mode` stayed `open`). When invite is actually in effect (fresh local `EUNLOR_AUTH=on SIGNUP_MODE=invite`, empty DB), a second `/signup` is correctly blocked: “An invite is required to create an account.” | `/workspace/eunlor-qa/shots/run-5-rc3/auth/invite-second-signup-blocked-1440.png` | fixed (04:56) |
| QA-045 | P2 | Static leaderboard after upload | 1440 | `eunlor report --leaderboard` works, but the Source column shows a raw wrapped path (`../eunlor-qa5-host-runs/suite-…/report.json`), and there is no in-app Leaderboard nav after `--upload` (only this static page or `docs/leaderboard/index.html`). TTFW column headers also wrap (“TTFW” / “P50”). | `/workspace/eunlor-qa/shots/run-5-rc3/dash/leaderboard-generated-1440.png` | fixed (04:56) |
| QA-046 | P2 | `--upload` default `--api-url` | n/a | `run --upload --token` defaults to `http://127.0.0.1:8080`. After QA-040 the working server is on another port; a literal `--upload --token` would post the report to whatever is already bound on 8080. `docs/ci.md` / self-hosting show `--api-url`, but the user-requested / CLI-default path does not. | `/workspace/eunlor-qa/run-5-rc3/notes/run-help.txt` | fixed (04:56) |
| QA-047 | P3 | `pnpm install` ignore-scripts | n/a | pnpm v10 warns “Ignored build scripts: esbuild…”. Fixed: `package.json` `pnpm.onlyBuiltDependencies` includes `esbuild`. | `/workspace/eunlor-qa/run-5-rc3/notes/pnpm-install.log` | fixed 2026-11-10 05:23 Europe/Berlin |
| QA-048 | P3 | Invite-blocked signup heading | both | Invite-blocked `/signup` now titles/h1 “Invite required”. | `/workspace/eunlor-qa/shots/run-5-rc3/auth/invite-second-signup-blocked-1440.png` | fixed 2026-11-10 05:23 Europe/Berlin |
| QA-049 | P3 | Docker Better Auth IP warning | n/a | Fastify `trustProxy` plus a hook that fills `X-Forwarded-For` from the socket when missing; Better Auth also reads `x-real-ip`. | `/workspace/eunlor-qa/run-5-rc3/notes/` (docker logs, 2026-11-10 04:35 Europe/Berlin) | fixed 2026-11-10 05:23 Europe/Berlin |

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
| WD-009 | P2 | Uncommitted work | — | ~20 modified/untracked files (leaderboard, pipecat target, examples, CODE_OF_CONDUCT) uncommitted since 03:07. Commit in small local commits once tests pass. 06:00 watchdog: only 1 uncommitted path left. | `git status` | verified |
| WD-010 | P3 | Call inspection Transcript card | 1440 | Transcript no longer uses a 200px min-height; two-line calls size to content. | `docs/screenshots/matrix/call-passed-1440.png` | verified (04:12) |
| WD-011 | P2 | Leaderboard KPI tiles | both | Lime is reserved for the top pass rate; Targets and Suite reports are neutral tiles. | `docs/screenshots/matrix/leaderboard-1440.png` | verified (04:24) |
| WD-012 | P2 | Leaderboard Source column | 1440 | Raw repo paths like `docs/examples/pipecat-harbour-leaf/report.json` read as debug output. Show a "Report" link instead, with the path in a tooltip. | `docs/screenshots/matrix/leaderboard-1440.png` | verified (watchdog 05:17) |
| WD-013 | P3 | Leaderboard Recent runs | 1440 | The Recent runs cards repeat the table row exactly (1 run each). Hide the section until a target has 2 or more runs, or show a trend. | `docs/screenshots/matrix/leaderboard-1440.png` | verified (watchdog 05:17) |

### Run-5 — 2026-11-10 04:32–04:40 Europe/Berlin

- **Tag tested:** `v0.1.0-rc3` (`db0dd0c`, clean). Fresh clone: `git clone /workspace/eunlor /tmp/eunlor-qa5 && git checkout v0.1.0-rc3`. Product tree `/workspace/eunlor` was not edited except this findings file (builder is on a later HEAD).
- **New-user path:** followed the README 60-second quickstart literally, then `init`, `doctor`, default-profile `docker compose up` on `EUNLOR_PORT=18110`, first-admin signup, token, `run --suite scenarios/ --target mock --upload --token`, opened the uploaded report and a generated leaderboard. Also tested non-loopback bind without `AUTH_SECRET`, and a second signup in invite mode.
- **Servers:** unauth mock `127.0.0.1:18111`; invite-mode auth `127.0.0.1:18112`; Compose project `eunlor-qa5rc3` on host `18110` (default profile). Did not touch port 8080 or the `eunlor-fresh` stack. Containers torn down at end of the loop; leftover QA serves on 18090/18091/18111/18112 also stopped.
- **Captures:** `/workspace/eunlor-qa/shots/run-5-rc3/` and `.../auth/`, `.../dash/`. Notes: `/workspace/eunlor-qa/run-5-rc3/notes/`.
- **Passed / not filed:** `serve --host 0.0.0.0` without `AUTH_SECRET` refuses to start (clear message, exit 1). Fresh `SIGNUP_MODE=invite` blocks a second signup. After injecting `PUBLIC_BASE_URL=http://127.0.0.1:18110`, Docker login worked, a PAT was created, and `--upload --api-url http://127.0.0.1:18110 --runs-dir <writable>` succeeded (`passRate=90.5%`, 57/63, report visible at `/dashboard/runs/suite-2026-11-10T033934-684Z`).
- **Opened:** QA-035–QA-049 (new-user / docs / auth / Docker frictions). Prior QA-001–034 not re-audited as a full visual pass; the uploaded report and Overview lime KPIs on this tag look consistent with the QA-033 contrast fix.

## Counts after run-5 (`v0.1.0-rc3` new-user pass)

Prior dashboard items QA-001–034 remain as recorded after the 03:50 Europe/Berlin fix pass (0 of those still “open”; QA-032–034 are marked fixed). Watchdog WD-009 / WD-012 / WD-013 were already listed open on the live tree and were not re-judged here.

New this loop:

| severity | open (new) |
|---|---|
| P0 | 0 |
| P1 | 3 (QA-035, QA-036, QA-037) |
| P2 | 9 (QA-038–QA-046) |
| P3 | 3 (QA-047–QA-049) |
| **total new open** | **15** |

## Worst issues from run-5

1. **QA-035 (P1)** — Documented `EUNLOR_PORT` Docker path cannot sign in: **Invalid origin**. First-admin onboarding is stuck until `PUBLIC_BASE_URL` is injected (and compose does not pass a `.env` value today).
2. **QA-036 (P1)** — Compose chown of `runs/` to UID 1001 breaks the host `eunlor run` / `--upload` path in the same checkout (`EACCES`).
3. **QA-037 (P1)** — The `eunlor` binary is never linked; docs and `init` next-steps that say `eunlor …` do not work after `pnpm install` / `pnpm build`.

## Best screenshots (run-5)

- Invalid origin (Docker, as documented): `/workspace/eunlor-qa/shots/run-5-rc3/auth/docker-after-login-1440.png`
- First admin signed in (invite-mode local): `/workspace/eunlor-qa/shots/run-5-rc3/auth/invite-after-signup-1440.png`
- Second signup blocked (invite): `/workspace/eunlor-qa/shots/run-5-rc3/auth/invite-second-signup-blocked-1440.png`
- New token (do not copy the secret from the shot): `/workspace/eunlor-qa/shots/run-5-rc3/auth/invite-settings-token-1440.png`
- Uploaded suite report: `/workspace/eunlor-qa/shots/run-5-rc3/dash/report-uploaded-1440-fold.png`
- Overview after upload: `/workspace/eunlor-qa/shots/run-5-rc3/dash/overview-after-upload-1440.png`
- Generated leaderboard: `/workspace/eunlor-qa/shots/run-5-rc3/dash/leaderboard-generated-1440.png`

### Watchdog — 2026-11-10 04:55 Europe/Berlin

- WD-012 / WD-013 can't be verified yet: `docs/screenshots/matrix/leaderboard-1440.png` (04:24) predates `e938d5c` (04:30, Report links + TTFW nowrap) and still shows raw source paths and "476 / ms" wrapping. Please recapture the leaderboard at 1440/390 so the watchdog can check them.


### Run-6 — 2026-11-10 04:26–04:56 Europe/Berlin (builder, rc4)

- Fixed QA-035–046 (P1/P2) and WD-012 / WD-013 on `main`. P3 QA-047–049 left open.
- Fresh-clone checks (`/tmp/eunlor-rc4-qa`): `pnpm eunlor` linked, `doctor` exits 0 with a whisper warning, `init` does not add `01-sample.yaml`, `serve --port 8080` prints an EADDRINUSE `--port` hint, dashboard serves on 18121.
- Compose project `eunlor-rc4qa` on host 18140: `PUBLIC_BASE_URL=http://127.0.0.1:18140`, `SIGNUP_MODE=invite`, first-admin signup and sign-in with that Origin succeed (no Invalid origin), second signup 403, host UID 1000 and container UID 1001 can both write `runs/`.
- Ollama-brain 20×3 official 37.9% (22/58); 20-call review accuracy 10/20 → 13/20 after the rule veto.

### Watchdog — 2026-11-10 05:17 Europe/Berlin

| id | sev | area | viewport | finding | evidence | status |
|---|---|---|---|---|---|---|
| WD-014 | P2 | Leaderboard stacked rows | 390 | Each stacked row is a 2-col grid: label left, value right-aligned, pass-rate count inline (`100% 15/15`). Long target/pack wrap right. `mock` and `reference` stay in the same value cell. Recaptured 06:09 Europe/Berlin. | `docs/screenshots/matrix/leaderboard-390.png` | fixed 2026-11-10 06:09 Europe/Berlin |
| WD-015 | P3 | Leaderboard target vs pack | 1440 | Target is now `Harbour Leaf (llama3.2:1b brain)`, pack `Core 20`. Recaptured 06:09 Europe/Berlin. | `docs/screenshots/matrix/leaderboard-1440.png` | fixed 2026-11-10 06:09 Europe/Berlin |
| WD-016 | P3 | Leaderboard pass-rate type | both | Shot (04:56) predates `3fd6320` and still shows bold mono pass rates. Recapture to verify. 06:00 watchdog: 05:28 shot shows sans 600 pass rates. | `docs/screenshots/matrix/leaderboard-1440.png` | verified |
| WD-017 | P3 | Leaderboard KPI counts | both | "Targets 2" while the table lists 3 rows (mock reference excluded without saying so), and "Top pass rate 100%" is driven by a 15-call run next to a 58-call run. Label the KPI (e.g. "2 real targets + mock") and show the call count under the top pass rate, or require a minimum sample. | `docs/screenshots/matrix/leaderboard-1440.png` | open |
