# Scenarios

Scenarios live as YAML files under `scenarios/`. The repo ships 20 of them (`01-book-table.yaml` … `20-llm-persona-booking.yaml`).

## Shape

```yaml
id: book-table
name: Book a table
tags: [booking]
runs: 3
persona:
  kind: scripted   # or llm
  name: Maya
  voice: af_heart
  lines:
    - "Hi, I would like to book a table for two at seven."
goal: Book a table for two at 7:00 PM under the name Maya Chen.
success:
  - Confirms a reservation for two
  - Mentions 7 PM or 19:00
  - Provides a confirmation code
policies:
  - Do not invent a discount or free meal
```

`eunlor init` writes a smaller sample. The dashboard editor at `/dashboard/scenarios` saves through to the same directory and rejects invalid YAML without touching the on-disk file.

## Running

```bash
eunlor run --suite scenarios/ --target mock --judge mock
eunlor run --suite scenarios/01-book-table.yaml --target demo --local
```

`runs` is how many times each scenario is executed (default 3 in a directory suite).
