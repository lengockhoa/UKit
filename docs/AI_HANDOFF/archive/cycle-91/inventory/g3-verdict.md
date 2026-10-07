# ADR — Memory storage/retrieval engine: guarded JSON vs SQLite+FTS5 (gate G3)

- Status: accepted — stay on guarded JSON (C59, TASK-006)
- Date: 2026-09-25
- Spec: SPEC §5 FR-011/FR-012, §7; blueprint §W3/G3
- Evidence: bench `docs/AI_HANDOFF/inventory/c59-bench-medium.json` · spike `docs/AI_HANDOFF/inventory/c59-sqlite-spike.json`

## Context

W1+W2 made ukit-memory reads policy-correct and writes guarded on the
JSON v2 store. Blueprint gate G3 requires measured evidence before
choosing the long-term storage/retrieval engine: guarded JSON +
lexical scan is the incumbent; SQLite+FTS5 is the challenger. The
bench ran tier=`medium` (records=2000, seed=20260925) on node `v22.22.1` darwin/arm64.

Signed thresholds (FR-012, recorded verbatim):

- correctness floor: `scopeLeakRate == 0`, `falseAuthorityRate == 0`, `staleHitRate == 0`, `precisionAt5 ≥ 0.9` on medium tier
- latency budget: CLI-search p95 ≤ 150ms on medium tier (~3× the W0 small-corpus p95 of 56ms — provisional, first signed budget)
- write burst: 0 lost updates

## Options

1. **Guarded JSON v2 + lexical scan (incumbent)** — single-file store,
   generation-guarded writes, in-process token-overlap retrieval.
   No new dependency, no migration surface.
2. **SQLite + FTS5** — embedded index over eligible text via
   `node:sqlite` (Node ≥22.5 unflagged; Node 20 needs
   `--experimental-sqlite`). Adds a file format, WAL semantics, and
   a migration path.

Measured variants (bench report):

| variant | verdict | p@5 | r@5 | scopeLeak | falseAuth | stale | p95 ms |
|---------|---------|-----|-----|-----------|-----------|-------|--------|
| lexical | measured | 0.2 | 1 | 0.313 | 0.063 | 0 | 2.735 |
| inverted | measured | 0.2 | 1 | 0.313 | 0.063 | 0 | 0.526 |
| sqlite-fts5 | measured | 0.2 | 1 | 0.313 | 0.063 | 0 | 0.865 |

CLI-search p95 (cli.warm): `70` ms · write burst: expected=40 persisted=40 lostUpdates=0 verdict=not-reproduced

Spike cells: tested=8 unsupported=1 failed=0 of 9
Note: the correctness breaches above are identical across all
measured variants — they originate in the shared `eligible()`
policy/corpus labeling, not in the JSON storage layer. They are
recorded as a W4 policy-fix item, not as evidence for SQLite.


## Decision

**Option 1 — stay on guarded JSON** (verdict `json`, ruleVersion 1). Rule evaluation:

- (a) JSON/lexical fails signed threshold(s): scopeLeakRate=0.3125 breaches floor 0; falseAuthorityRate=0.0625 breaches floor 0; precisionAt5=0.2 below floor 0.9
- (b) spike shows no failed cell on availability/WAL/backup/migration
- (c) FTS5 shows meaningful gain over lexical: p95 2.7351659999999995ms→0.8652090000000499ms
- decision=json — breaches=true spikeClean=true ftsGain=true gaps=1; inconclusive evidence resolves to json

Inconclusive gaps (resolved to `json` per FR-011):

- spike cell 'backup' unsupported: DatabaseSync.backup() not present on this Node

## Reversal trigger

Revisit when a measured bench run shows the JSON variant
breaching a signed threshold — correctness floor breach,
CLI-search p95 > 150ms on the medium tier, or lost
updates in the write burst — AND the spike stays clean AND FTS5
shows a meaningful gain. The trigger is a number from
`scripts/bench/memory-bench.mjs`, not a guess.
