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
