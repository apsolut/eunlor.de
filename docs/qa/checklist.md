# Eunlor visual QA checklist

Viewports: desktop 1440×900, mobile 390×844. A row is approved only after a fresh screenshot was inspected at both sizes.

Generated: 10 Nov 2026, Europe/Berlin.

| Page | State | Desktop | Mobile | Screenshot | Issues | Fixed commit |
|---|---|---|---|---|---|---|
| Login | empty form | OK | OK | docs/screenshots/login-1440.png, login-390.png | Matches midnight dashboard (pale pills, Inter, no indigo) | pending auth commit |
| Login | error | pending | pending | docs/screenshots/login-error-1440.png, login-error-390.png | Needs visual inspect in the next QA loop | |
| Signup | first admin | OK | pending | docs/screenshots/signup-1440.png | Desktop inspected; 390 still to judge | |
| Signup | invite required | pending | pending | docs/screenshots/invite-required-*.png | Shot on an empty instance may still show first-admin form | |
| Signup | closed | pending | pending | | | |
| Settings | API tokens + signup mode | pending | pending | | | |
| Invite | redeem link | pending | pending | | | |
| Runs | empty | pending | pending | | | |
| Runs | populated | pending | pending | docs/screenshots/runs-1440.png, runs-390.png | 90% suites still badge "6 FAILED" (expected drops) | 5d197c2 |
| Suite | populated / all | pending | pending | docs/screenshots/suite-1440.png, suite-390.png | Grouped, barge-in numbers, baseline Δ present (polish) | 5d197c2 |
| Suite | failed filter | pending | pending | | | |
| Suite | flaky filter | pending | pending | | | |
| Suite | empty filter result | pending | pending | | | |
| Call | passed booking (local-e2e) | pending | pending | docs/screenshots/call-1440.png, call-390.png | Aligned cards, criteria, caller/bot, split TTFW (polish) | 5d197c2 |
| Call | failed / drop | pending | pending | | | |
| Call | judge_error | pending | pending | | | |
| Call | missing / 404 | pending | pending | | | |
| Live | idle | pending | pending | docs/screenshots/live-1440.png, live-390.png | | |
| Live | call in progress | pending | pending | | | |
| Live | error / disconnected | pending | pending | | | |
| Scenarios | populated | pending | pending | docs/screenshots/scenarios-1440.png, scenarios-390.png | | |
| Scenarios | validation error | pending | pending | | | |
| Call my agent | form | pending | pending | docs/screenshots/call-my-agent-1440.png, call-my-agent-390.png | | |
| Call my agent | step-by-step result | pending | pending | | | |
| Call my agent | error | pending | pending | | | |

Nothing is done until every row is approved.
