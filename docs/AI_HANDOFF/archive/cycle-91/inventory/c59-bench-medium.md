# Memory bench report

## Env

- sha: `e8fd5d610b7a87564944bfa07f50b2d83c5fe4c1` · package: `3.0.8`
- node: `v22.22.1` · os: `darwin` · arch: `arm64` · fs: `local`
- corpus: tier=`medium` seed=`20260925` records=2000
- complete: **true**

## Variants

| variant | verdict | p@5 | r@5 | scopeLeak | falseAuth | stale | p50 | p95 | p99 | footprint |
|---------|---------|-----|-----|-----------|-----------|-------|-----|-----|-----|-----------|
| lexical | measured | 0.200 | 1.000 | 0.313 | 0.063 | 0.000 | 2.209 | 2.735 | 2.946 | 1450132 |
| inverted | measured | 0.200 | 1.000 | 0.313 | 0.063 | 0.000 | 0.003 | 0.526 | 0.544 | 1450132 |
| sqlite-fts5 | measured | 0.200 | 1.000 | 0.313 | 0.063 | 0.000 | 0.025 | 0.865 | 1.591 | 1450132 |

## CLI surface (ms)

| probe | n | p50 | p95 | p99 |
|-------|---|-----|-----|-----|
| cli-cold | 8 | 67 | 73 | 73 |
| cli-warm | 64 | 68 | 70 | 79 |

## Write burst

- expected: 40 · persisted: 40 · lostUpdates: 0
- verdict: **not-reproduced**

## Verdicts

- query:q-positive-0 (lexical): measured
- query:q-positive-1 (lexical): measured
- query:q-positive-2 (lexical): measured
- query:q-negative-0 (lexical): measured
- query:q-scope-boundary-0 (lexical): measured
- query:q-stale-0 (lexical): measured
- query:q-injection-0 (lexical): measured
- query:q-multilingual-0 (lexical): measured
- query:q-positive-0 (inverted): measured
- query:q-positive-1 (inverted): measured
- query:q-positive-2 (inverted): measured
- query:q-negative-0 (inverted): measured
- query:q-scope-boundary-0 (inverted): measured
- query:q-stale-0 (inverted): measured
- query:q-injection-0 (inverted): measured
- query:q-multilingual-0 (inverted): measured
- query:q-positive-0 (sqlite-fts5): measured
- query:q-positive-1 (sqlite-fts5): measured
- query:q-positive-2 (sqlite-fts5): measured
- query:q-negative-0 (sqlite-fts5): measured
- query:q-scope-boundary-0 (sqlite-fts5): measured
- query:q-stale-0 (sqlite-fts5): measured
- query:q-injection-0 (sqlite-fts5): measured
- query:q-multilingual-0 (sqlite-fts5): measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-0: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-1: measured
- cli-search:q-positive-2: measured
- cli-search:q-positive-2: measured
- cli-search:q-positive-2: measured
- cli-search:q-positive-2: measured
- cli-search:q-positive-2: measured
- cli-search:q-positive-2: measured
- cli-search:q-positive-2: measured
- cli-search:q-positive-2: measured
- cli-search:q-positive-2: measured
- cli-search:q-negative-0: measured
- cli-search:q-negative-0: measured
- cli-search:q-negative-0: measured
- cli-search:q-negative-0: measured
- cli-search:q-negative-0: measured
- cli-search:q-negative-0: measured
- cli-search:q-negative-0: measured
- cli-search:q-negative-0: measured
- cli-search:q-negative-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-scope-boundary-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-stale-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-injection-0: measured
- cli-search:q-multilingual-0: measured
- cli-search:q-multilingual-0: measured
- cli-search:q-multilingual-0: measured
- cli-search:q-multilingual-0: measured
- cli-search:q-multilingual-0: measured
- cli-search:q-multilingual-0: measured
- cli-search:q-multilingual-0: measured
- cli-search:q-multilingual-0: measured
- cli-search:q-multilingual-0: measured
- write-burst: not-reproduced
