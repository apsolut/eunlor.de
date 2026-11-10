# Eunlor visual QA checklist

Viewports: desktop 1440×900, mobile 390×844. A row is approved only after a fresh screenshot was inspected at both sizes, with 2–3 sentences of critique written first.

Updated: 10 Nov 2026, 03:56 Europe/Berlin. Matrix recaptured after QA-032–034 (nav overflow, lime contrast, Judge height) plus the leaderboard page. Matrix: `docs/screenshots/matrix/` (29 dashboard states × 2 + leaderboard 1440/390).

| Page | State | Desktop | Mobile | Screenshot | Critique (written before the verdict) | Verdict |
|---|---|---|---|---|---|---|
| Login | empty form | OK | OK | matrix/login-*.png | The boxed E is gone; the mark is five waveform bars on a baseline and matches the favicon and the dashboard rail. Lede does not advertise GitHub when it is not configured. Fields, Sign in, and passkey are clear; 390 stacks without overflow. | approved |
| Login | error | OK | OK | matrix/login-error-*.png | Error banner is readable on the midnight canvas and sits above the form, not over it. Copy and contrast hold at 390. | approved |
| Signup | first admin | OK | OK | matrix/signup-first-admin-*.png | First-admin framing is obvious, the wordmark is present, and the primary button is the only loud action. 390 keeps 44px targets. | approved |
| Signup | invite required | OK | OK | matrix/invite-required-*.png | Closed/invite message is a finished blocked state, not an empty form. No stray GitHub promise. | approved |
| Signup | closed | OK | OK | matrix/signup-closed-*.png | Same shell as invite-required, with closed copy that a self-host admin would recognise. | approved |
| Settings | API tokens + signup mode | OK | OK | matrix/settings-*.png | Empty tables use a full-width “No tokens/invites yet.” Select matches text inputs. Desktop keeps Create/Save beside the field; 390 stacks Mode then Save, Name then Create token. Footer email is not forced to uppercase. | approved |
| Settings | new token revealed once | OK | OK | matrix/settings-token-*.png | Prefix is the real `eunlor_xxxx…` slice, Last used is present, and Copy sits in a secret row with feedback. At 390 the token and Copy stack instead of wrapping mid-string. | approved |
| Invite | redeem link | OK | OK | matrix/invite-redeem-*.png | Invite context is stated up front. Form typography matches the rest of auth. | approved |
| Overview | populated | OK | OK | matrix/overview-*.png | Hero is still a call-weighted 54.3% (below the 80% proof threshold, so the card stays midnight rather than lime — correct). “Latest 33.3% −66.7 pp” stays a secondary line in dark red/orange on the dark fill. At 390 the primary nav is one horizontally scrollable row and the document does not widen past 390. Library is 20; dates are Berlin-local. | approved |
| Overview | empty install | OK | OK | matrix/overview-empty-*.png | “No suite yet”, “No calls recorded”, and a 1/4 checklist read like a new install, with a seed-demo hint. Library correctly shows 20 shipped scenarios even when history is empty. | approved |
| Runs | empty | OK | OK | matrix/runs-empty-*.png | History is truly empty when examples are not opted in. Copy points at `eunlor seed-demo` and Call my agent without punctuation crashing into command chips. | approved |
| Runs | populated | OK | OK | matrix/runs-populated-*.png | Dates are Berlin-local, titles use suite label · target, and KIND no longer clips “call”. The header spark shows the latest rate and regression stroke; 390 hides it and stacks labelled rows. | approved |
| Suite | populated / all | OK | OK | matrix/suite-all-*.png | Pass rate is 33.3% with an explicit “2 passed · 4 failed of 6 scored · 1 judge error”, which matches the open groups (1/1, 0/3, 1/2, 0/0). Failed detail shows a real reason; stacked tables share a fixed column template. Baseline Δ is labelled as a pass-rate delta, not a cost. | approved |
| Suite | failed filter | OK | OK | matrix/suite-failed-*.png | Failed/drop/judge-error groups are open and distinct. Passing flaky rows say “Passed” instead of a vague “ok”. Filter kicker uses a real plural. | approved |
| Suite | flaky filter | OK | OK | matrix/suite-flaky-*.png | Flaky-only view is tight and still uses the same table typography. Empty-adjacent states are not mixed in. | approved |
| Suite | empty filter result | OK | OK | matrix/suite-empty-filter-*.png | “No scenarios match this filter.” is a designed empty, not a blank table. | approved |
| Call | passed booking | OK | OK | matrix/call-passed-*.png, docs/screenshots/call-*.png | Audio and Judge still share a top edge; the Judge card is now content-sized instead of a tall empty well (QA-034). Transcript sits under Audio; passing criteria have no evidence dump. 390 stacks Audio, Judge, Transcript. | approved |
| Call | failed / drop | OK | OK | matrix/call-failed-*.png | The mid-call silence now includes the caller’s last line, so the page is not an empty transcript under a DROP badge. Timeline and 390 legend still read; there is leftover canvas below short calls, which is acceptable. | approved |
| Call | judge_error | OK | OK | matrix/call-judge-error-*.png | No stray divider, and the judge_error body lines up with the 24px padding of Audio and Transcript. The state is labelled judge error, not FAIL. | approved |
| Call | missing / 404 | OK | OK | matrix/call-missing-*.png | Branded 404, and “Back to runs” now goes to `/dashboard/runs`. | approved |
| Live | idle | OK | OK | matrix/live-idle-*.png | Idle now uses the same console chrome as a live call: five dimmed KPI tiles, a waiting transcript with a CTA, and idle judge/goals cards. 390 stacks that structure; nav stays one scrollable row. | approved |
| Live | call in progress | OK | OK | matrix/live-in-progress-*.png | Elapsed sits above the 01:27 clock, with Stop aligned to the digits rather than the label. Tiles still match the turns (800 ms TTFW, 700 ms p50, 0 barge-ins, 1 silence). Persona/Target are labelled; goals are 3/3. 390 stacks cleanly. | approved |
| Live | ended | OK | OK | matrix/live-ended-*.png | Ended kicker, Open call report, a filled judge preview (task/hallucination/policy), frozen 01:27, and the final bot line all land together. Quiet meters must stay visible as a baseline after levels drop to zero. | approved |
| Live | error / disconnected | OK | OK | matrix/live-error-*.png | Disconnected is visible in the kicker; prior lines remain. A hiring manager can tell the socket dropped after a finished preview. | approved |
| Scenarios | populated | OK | OK | matrix/scenarios-populated-*.png | The list shows 20 friendly names plus filenames, with the active row inset. The editor is sticky, titled with the scenario name, and tall enough to edit. Two-column tops align. | approved |
| Scenarios | validation error | OK | OK | matrix/scenarios-invalid-*.png | Error page now says the draft was not saved and the disk file is unchanged, with a back link to the editor. That is the behaviour a hiring manager would expect after a typo. | approved |
| Call my agent | form | OK | OK | matrix/cma-form-*.png | New call and a scenario preview stack on the left; “How this works” and Recent runs are separate cards on the right. The Call my agent control is a full-width lime primary CTA with dark text. Selects use scenario names; 390 stacks. | approved |
| Call my agent | result (redirects to suite) | OK | OK | matrix/cma-result-*.png | Title is a human “Local suite · 10 Nov, 03:00” rather than a raw `suite-2026-…T…Z` id, and the scorecard is the same instrument as a CI run. | approved |
| Call my agent | error | OK | OK | matrix/cma-error-*.png | Designed “No scenario to run.” with a path back, not a 500. | approved |

| Leaderboard | static Pages scorecard | OK | OK | matrix/leaderboard-*.png | Midnight shell with lime KPI tiles (dark ink on `#e4f222`). Latest-by-target table shows pass rate, TTFW p50/p95, barge-in (or “no barge-ins recorded”), $0 cost, and Berlin times. Two committed example targets (mock 90%, Pipecat Harbour Leaf 100%) plus recent-run history. 390 stacks labelled cells. Source paths are in-repo under `docs/examples`. | approved |

**Approved rows (both viewports judged OK):** 30 / 30.

Playwright: `tests/e2e` covers call-page alignment, auth signup/invite/closed, live SSE, scenario editor, axe serious/critical, 44px targets at 390, and `document.scrollWidth <= 390` on every primary page plus login.

`pnpm test` 85 passed (1 skipped) including leaderboard + the deliberate gate regression fixture; `pnpm test:e2e` is re-run after this capture. Findings: 0 open after QA-032–034 (see `docs/qa/findings.md`).
