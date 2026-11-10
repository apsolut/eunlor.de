# Eunlor visual QA checklist

Viewports: desktop 1440×900, mobile 390×844. A row is approved only after a fresh screenshot was inspected at both sizes, with 2–3 sentences of critique written first.

Updated: 10 Nov 2026, 03:08 Europe/Berlin. Matrix: `docs/screenshots/matrix/` (58 PNGs, 29 states × 2). Official shots: `docs/screenshots/`. Commit under review: `2e672bb`.

| Page | State | Desktop | Mobile | Screenshot | Critique (written before the verdict) | Verdict |
|---|---|---|---|---|---|---|
| Login | empty form | OK | OK | matrix/login-*.png | The Eunlor mark and “Voice agent eval” now match the dashboard wordmark. Lede no longer advertises GitHub when it is not configured. Fields, Sign in, and passkey are clear; 390 stacks without overflow. | approved |
| Login | error | OK | OK | matrix/login-error-*.png | Error banner is readable on the midnight canvas and sits above the form, not over it. Copy and contrast hold at 390. | approved |
| Signup | first admin | OK | OK | matrix/signup-first-admin-*.png | First-admin framing is obvious, the wordmark is present, and the primary button is the only loud action. 390 keeps 44px targets. | approved |
| Signup | invite required | OK | OK | matrix/invite-required-*.png | Closed/invite message is a finished blocked state, not an empty form. No stray GitHub promise. | approved |
| Signup | closed | OK | OK | matrix/signup-closed-*.png | Same shell as invite-required, with closed copy that a self-host admin would recognise. | approved |
| Settings | API tokens + signup mode | OK | OK | matrix/settings-*.png | Empty tables use a full-width “No tokens/invites yet.” Select matches text inputs. Desktop keeps Create/Save beside the field; 390 stacks Mode then Save, Name then Create token. Footer email is not forced to uppercase. | approved |
| Settings | new token revealed once | OK | OK | matrix/settings-token-*.png | Prefix is the real `eunlor_xxxx…` slice, Last used is present, and Copy sits in a secret row with feedback. At 390 the token and Copy stack instead of wrapping mid-string. | approved |
| Invite | redeem link | OK | OK | matrix/invite-redeem-*.png | Invite context is stated up front. Form typography matches the rest of auth. | approved |
| Overview | populated | OK | OK | matrix/overview-*.png | Hero is a weighted recent pass rate, not a 0% from one thin failing suite, with a spark and getting-started checks that use real ticks. Berlin dates and “1 scenario” grammar are correct. 390 nav is one scrollable row; stacked run cards stay labelled. | approved |
| Overview | empty install | OK | OK | matrix/overview-empty-*.png | “No suite yet”, “No calls recorded”, and a 1/4 checklist read like a new install, with a seed-demo hint. Library can still show 1 scenario from disk, which is honest. | approved |
| Runs | empty | OK | OK | matrix/runs-empty-*.png | History is truly empty when examples are not opted in. Copy points at `eunlor seed-demo` and Call my agent without punctuation crashing into command chips. | approved |
| Runs | populated | OK | OK | matrix/runs-populated-*.png | Dates are `10 Nov, 02:43`-style Berlin time, pluralisation is correct, and “call” in KIND is no longer clipped. Desktop sparkline sits in the header; 390 hides it and stacks rows cleanly. | approved |
| Suite | populated / all | OK | OK | matrix/suite-all-*.png | Generated line is Berlin-local, “N calls across 1 scenario” is grammatical, and timestamped suite ids from Call my agent title as “Local suite · {date}”. Groups and filters still scan. | approved |
| Suite | failed filter | OK | OK | matrix/suite-failed-*.png | Failed/drop/judge-error groups are open and distinct. Passing flaky rows say “Passed” instead of a vague “ok”. Filter kicker uses a real plural. | approved |
| Suite | flaky filter | OK | OK | matrix/suite-flaky-*.png | Flaky-only view is tight and still uses the same table typography. Empty-adjacent states are not mixed in. | approved |
| Suite | empty filter result | OK | OK | matrix/suite-empty-filter-*.png | “No scenarios match this filter.” is a designed empty, not a blank table. | approved |
| Call | passed booking | OK | OK | matrix/call-passed-*.png, docs/screenshots/call-*.png | Audio and Judge share a top edge; transcript sits under Audio; passing criteria have no evidence dump. Duration follows inbound WAV when one exists. 390 stacks Audio, Judge, Transcript in that order. | approved |
| Call | failed / drop | OK | OK | matrix/call-failed-*.png | Fail/drop chrome and evidence typography are still the product, not a log dump. Timeline legend remains readable at 390. | approved |
| Call | judge_error | OK | OK | matrix/call-judge-error-*.png | Judge body no longer shows a stray divider above `judge_error`. The state is labelled judge error, not FAIL, and the explanation is visible. | approved |
| Call | missing / 404 | OK | OK | matrix/call-missing-*.png | Branded 404, and “Back to runs” now goes to `/dashboard/runs`. | approved |
| Live | idle | OK | OK | matrix/live-idle-*.png | Empty state is a real card with a CTA, not a bare mono log. 390 card aligns to the 16px gutter; nav is one row. The page is still quiet below the card, which is acceptable midnight chrome. | approved |
| Live | call in progress | OK | OK | matrix/live-in-progress-*.png | Header shows scenario, persona, target, a ticking elapsed timer, and Stop, without a duplicate status pill. KPI tiles, per-side meters, and chat bubbles (partial line italic) read as a live console a hiring manager can open. 390 stacks tiles then transcript then judge preview. | approved |
| Live | ended | OK | OK | matrix/live-ended-*.png | Ended kicker, Open call report, filled judge preview, and the final transcript all land together. Timer freezes at the call length. | approved |
| Live | error / disconnected | OK | OK | matrix/live-error-*.png | Disconnected is visible in the kicker; prior lines remain. A hiring manager can tell the socket dropped after a finished preview. | approved |
| Scenarios | populated | OK | OK | matrix/scenarios-populated-*.png | File list no longer stretches into a huge empty column (`align-start`). Editor typography is mono and Save is a 44px target. Long YAML should wrap at 390. | approved |
| Scenarios | validation error | OK | OK | matrix/scenarios-invalid-*.png | Error page now says the draft was not saved and the disk file is unchanged, with a back link to the editor. That is the behaviour a hiring manager would expect after a typo. | approved |
| Call my agent | form | OK | OK | matrix/cma-form-*.png | Selects match inputs. Hosted-telephony copy no longer names a person. 390 stacks the fields. | approved |
| Call my agent | result (redirects to suite) | OK | OK | matrix/cma-result-*.png | Title is a human “Local suite · 10 Nov, 03:00” rather than a raw `suite-2026-…T…Z` id, and the scorecard is the same instrument as a CI run. | approved |
| Call my agent | error | OK | OK | matrix/cma-error-*.png | Designed “No scenario to run.” with a path back, not a 500. | approved |

**Approved rows (both viewports judged OK):** 29 / 29.

Playwright: `tests/e2e` covers call-page alignment, auth signup/invite/closed, live SSE (empty → bubbles → ended report link), scenario editor including “file unchanged” after invalid YAML, and axe serious/critical + 44px targets at 390 on primary pages.

`pnpm build` / `tsc` green on `2e672bb`. Findings: 0 open after that commit (see `docs/qa/findings.md`).
