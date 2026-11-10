# Contributing

Eunlor is a small MIT project. The useful contributions are failing scenarios, judge fixes, and adapter tests that do not require paid keys.

## Setup

```bash
pnpm install
pnpm test
pnpm test:e2e
pnpm exec tsc --noEmit
```

Use `eunlor doctor` if a local-stack test fails.

## Style

- TypeScript, Node 20+, `pnpm`.
- Dashboard colours stay on the midnight canvas (`#08090a`), pale text, and Axiom `#da5c2b` for failures only. Acid `#e4f222` is a proof surface / primary CTA, not general chrome.
- Dates shown in the UI are Europe/Berlin.
- Do not commit secrets, `runs/`, or `docs/examples/local-e2e/` scratch output.

## Pull requests

Open a PR with a short description, the tests you ran, and screenshots if the dashboard changed. Use the template in `.github/PULL_REQUEST_TEMPLATE.md`.
