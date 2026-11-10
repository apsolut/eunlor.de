# Eunlor visual QA checklist

Viewports: desktop 1440×900, mobile 390×844. A row is approved only after a fresh screenshot was inspected at both sizes.

Updated: 10 Nov 2026, Europe/Berlin.

Official product shots live in `docs/screenshots/`. The state matrix lives in `docs/screenshots/matrix/`.

| Page | State | Desktop | Mobile | Screenshot | Issues | Fixed commit |
|---|---|---|---|---|---|---|
| Login | empty form | OK | OK | docs/screenshots/login-1440.png, login-390.png | Midnight, pale pills, Inter | 1292a71 |
| Login | error | OK | pending | docs/screenshots/matrix/login-error-1440.png | Error banner present; 390 not re-judged this pass | |
| Signup | first admin | OK | pending | docs/screenshots/signup-1440.png, matrix/signup-first-admin-*.png | Desktop inspected | 1292a71 |
| Signup | invite required | pending | pending | — | Matrix run stopped before this state | |
| Signup | closed | pending | pending | — | Matrix run stopped before this state | |
| Settings | API tokens + signup mode | OK | pending | docs/screenshots/matrix/settings-1440.png | Admin, tokens, invite, mode; h1 added after this shot | |
| Settings | new token revealed once | pending | pending | docs/screenshots/matrix/settings-token-*.png | Captured, not fully re-judged | |
| Invite | redeem link | pending | pending | — | Not captured | |
| Runs | empty | pending | pending | docs/screenshots/matrix/runs-empty-*.png | Empty copy ran together; spacing/code chips fixed, needs a reshoot | |
| Runs | populated | pending | pending | docs/screenshots/matrix/runs-populated-*.png | Captured | |
| Suite | populated / all | pending | pending | docs/screenshots/matrix/suite-all-*.png | Captured | |
| Suite | failed filter | OK | pending | docs/screenshots/matrix/suite-failed-1440.png | Drops, flaky, judge_error groups look correct | |
| Suite | flaky filter | pending | pending | docs/screenshots/matrix/suite-flaky-*.png | Captured | |
| Suite | empty filter result | pending | pending | — | Not captured as its own state | |
| Call | passed booking | OK | OK | docs/screenshots/call-1440.png, call-390.png | Tops aligned (0px at 1440), caller/bot timeline, transcript under Audio, no evidence on passing criteria | this commit |
| Call | failed / drop | pending | pending | docs/screenshots/matrix/call-failed-*.png | Captured | |
| Call | judge_error | OK | pending | docs/screenshots/matrix/call-judge-error-1440.png | Distinct judge_error, not FAIL | |
| Call | missing / 404 | pending | pending | docs/screenshots/matrix/call-missing-*.png | Captured (stack overflow on missing calls was fixed) | |
| Live | idle | pending | pending | docs/screenshots/matrix/live-idle-*.png | Captured | |
| Live | call in progress | pending | pending | — | Not captured | |
| Live | error / disconnected | pending | pending | — | Not captured | |
| Scenarios | populated | pending | pending | docs/screenshots/matrix/scenarios-populated-*.png | Captured | |
| Scenarios | validation error | pending | pending | docs/screenshots/matrix/scenarios-invalid-*.png | Bare exception page; back-link and error styling added, needs a reshoot | |
| Call my agent | form | pending | pending | docs/screenshots/matrix/cma-form-*.png | Captured | |
| Call my agent | result (redirects to suite) | pending | pending | docs/screenshots/matrix/cma-result-*.png | Captured | |
| Call my agent | error | pending | pending | docs/screenshots/matrix/cma-error-*.png | Captured | |

**Approved rows (both viewports judged OK):** 2 / 26 (Login empty, Call passed).  
**Desktop inspected OK, mobile still pending:** Login error, Signup first admin, Settings, Suite failed, Call judge_error.  
**Remaining:** invite/closed/redeem, live in progress/error, empty-filter, and reshoots for empty runs and invalid YAML.

Playwright guards the call-page alignment: `tests/e2e/call-layout.e2e.ts` asserts `Math.abs(judge.top - audio.top) < 1` at 1440.
