# After `pnpm install`, `pnpm eunlor` and `pnpm exec eunlor` both work (the `eunlor` bin is linked).

# CI

A typical GitHub Actions job:

```yaml
- run: pnpm install
- run: pnpm test
- run: pnpm exec tsx src/cli/index.ts run --suite scenarios/ --target mock --judge mock --runs-dir runs
- run: pnpm exec tsx src/cli/index.ts gate --report $(ls -d runs/suite-* | tail -1)/report.json
```

To upload a suite to a running Eunlor instance:

```bash
eunlor run --suite scenarios/ --target mock --upload --api-url https://eunlor.example --token "$EUNLOR_API_TOKEN"
```

Tokens are created in Settings, start with `eunlor_`, and are stored hashed. See `.github/workflows/` for the in-repo workflow.

## Example red check (a caught regression)

`fixtures/ci/regression-report.json` is a deliberate scorecard where `book-table` falls to 33.3% against `baselines/mock-suite.json` (100%). The gate must fail:

```bash
pnpm exec tsx src/cli/index.ts gate \
  --report fixtures/ci/regression-report.json \
  --baseline baselines/mock-suite.json
# non-zero exit, e.g. [gate] book-table: pass rate 33.3% is below baseline 100%
```

`.github/workflows/example-red-check.yml` runs that command on `workflow_dispatch` and is **supposed to go red**. Do not add it to required status checks. Use it when you need a screenshot of CI catching a regression.

## Leaderboard

```bash
eunlor report --leaderboard --runs-dir runs,docs/examples --out docs/leaderboard/index.html
# omit the mock / in-process reference row:
# eunlor report --leaderboard --no-reference --out docs/leaderboard/index.html
```

The page is static (GitHub Pages ready) and uses the same midnight dashboard palette.
