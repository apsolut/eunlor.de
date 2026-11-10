# Eunlor visual QA checklist

Viewports: desktop 1440×900, mobile 390×844. A row is approved only after a fresh screenshot was inspected at both sizes.

Updated: 10 Nov 2026, 02:45 Europe/Berlin.

Official product shots live in `docs/screenshots/`. The state matrix lives in `docs/screenshots/matrix/` (52 PNGs, 26 states × 2 viewports).

| Page | State | Desktop | Mobile | Screenshot | Issues | Fixed commit |
|---|---|---|---|---|---|---|
| Login | empty form | OK | OK | matrix/login-*.png | Contrast on kickers, 44px buttons | this commit |
| Login | error | OK | OK | matrix/login-error-*.png | Error banner | this commit |
| Signup | first admin | OK | OK | matrix/signup-first-admin-*.png | | this commit |
| Signup | invite required | OK | OK | matrix/invite-required-*.png | | this commit |
| Signup | closed | OK | OK | matrix/signup-closed-*.png | | this commit |
| Settings | API tokens + signup mode | OK | OK | matrix/settings-*.png | Sign out in mobile nav, h1 Settings | this commit |
| Settings | new token revealed once | OK | OK | matrix/settings-token-*.png | `?token=` no longer steals the admin session; short Berlin date | this commit |
| Invite | redeem link | OK | OK | matrix/invite-redeem-*.png | “You are signing up with an invite.” | this commit |
| Runs | empty | OK | OK | matrix/runs-empty-*.png | Sentence spacing and command chips | this commit |
| Runs | populated | OK | OK | matrix/runs-populated-*.png | 390 uses stacked cards with labels | this commit |
| Suite | populated / all | OK | OK | matrix/suite-all-*.png | Call rows are cards on 390; 44px row links | this commit |
| Suite | failed filter | OK | OK | matrix/suite-failed-*.png | | this commit |
| Suite | flaky filter | OK | OK | matrix/suite-flaky-*.png | | this commit |
| Suite | empty filter result | OK | OK | matrix/suite-empty-filter-*.png | “No scenarios match this filter.” | this commit |
| Call | passed booking | OK | OK | matrix/call-passed-*.png and docs/screenshots/call-*.png | Tops aligned, caller/bot timeline, no evidence on PASS | this commit |
| Call | failed / drop | OK | OK | matrix/call-failed-*.png | | this commit |
| Call | judge_error | OK | OK | matrix/call-judge-error-*.png | Distinct judge_error, not FAIL | this commit |
| Call | missing / 404 | OK | OK | matrix/call-missing-*.png | Designed 404 + back link | this commit |
| Live | idle | OK | OK | matrix/live-idle-*.png | | this commit |
| Live | call in progress | OK | OK | matrix/live-in-progress-*.png | SSE lines + “Call in progress” | this commit |
| Live | error / disconnected | OK | OK | matrix/live-error-*.png | Disconnected kicker, keeps prior lines | this commit |
| Scenarios | populated | OK | OK | matrix/scenarios-populated-*.png | Editor + 44px Save | this commit |
| Scenarios | validation error | OK | OK | matrix/scenarios-invalid-*.png | Alert + back to editor | this commit |
| Call my agent | form | OK | OK | matrix/cma-form-*.png | | this commit |
| Call my agent | result (redirects to suite) | OK | OK | matrix/cma-result-*.png | Shot after a real mock run, before invalid YAML | this commit |
| Call my agent | error | OK | OK | matrix/cma-error-*.png | Designed “No scenario to run.” | this commit |

**Approved rows (both viewports judged OK):** 26 / 26.

Playwright: `tests/e2e` covers call-page alignment, auth signup/invite/closed, live SSE, scenario editor, and axe serious/critical + 44px targets at 390 on every primary page.
