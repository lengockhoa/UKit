# TASK-001 — Synthetic corpus generator for memory bench (M03-01a)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-001, FR-002; §7; §10; §14
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Create `scripts/bench/memory-corpus.mjs`: a deterministic, seeded generator
that emits a synthetic v2 memory corpus (records.json + manifest.json with
labeled queries) at small/medium/large tiers for the W3 benchmark.

## Target Files

- `scripts/bench/memory-corpus.mjs` (new) — CLI `--tier small|medium|large`
  (default medium), `--seed <n>` (default fixed constant), `--out <dir>`
  (required, must not exist or be empty). Seeded PRNG (mulberry32 or
  equivalent, implemented inline — no deps). Emits `records.json` in the v2
  doc shape `{schemaVersion:2, generation:1, tombstones:[], records:[…]}`
  and `manifest.json` `{version:1, seed, tier, recordCount, generatedAt,
  deduped, queries:[{id, kind, text, relevantIds[], boundProjectId?,
  scope?}]}`. Query kinds per SPEC FR-001: `positive`, `negative`,
  `scope-boundary`, `stale`, `injection`, `multilingual`. Record text is
  synthetic (lorem-like + code-ish tokens + Vietnamese diacritic strings);
  timestamps derived from a fixed epoch base so output is byte-deterministic.
  Tier sizes: small ~200, medium ~2000, large ~20000 records (cap 50000).
- `tests/bench/memoryCorpus.test.js` (new) — cases below.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit (happy) | generate small tier to temp dir | `records.json` parses via `readRecordStore` → `state:'ok'`; manifest lists all 6 query kinds | temp out dir |
| 2 | edge (determinism) | same seed+tier generated twice | identical `records.json` bytes and manifest (excluding nothing — generatedAt is derived from fixed epoch) | two temp dirs |
| 3 | edge (dedupe) | generator forced into id collision | unique ids in output; `deduped` count >0 in manifest | seeded run |
| 4 | edge (labels) | scope-boundary/stale/injection queries | each carries the labels its kind requires (`boundProjectId`, relevantIds empty for negative) | generated manifest |
| 5 | edge (usage) | missing `--out` / bad tier | exit 1 + usage text; no partial dir | CLI invocation |
| 6 | unit (boundary) | tier size caps | small ≤300, large ≤50000; recordCount matches actual | generated manifest |

## Test Files

- `tests/bench/memoryCorpus.test.js` (new) — cases 1–6.

## Verification Commands

```bash
yarn vitest run tests/bench/memoryCorpus.test.js
node scripts/bench/memory-corpus.mjs --tier small --out /tmp/c59-corpus-t001
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: new bench script has no tests-map entry → new test file is
the selection (≥1 file floor satisfied).

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] Same seed+tier → byte-identical output (SPEC FR-002).
- [ ] Generated `records.json` loads via `readRecordStore` with `state:'ok'`.
- [ ] No real user data/secrets in generated text.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `readRecordStore` from `src/core/memory/recordStore.js` (test
  only, for validation); record shape from `src/core/memory/records.js`.
- Produces: corpus dir contract `{records.json, manifest.json}` consumed by
  TASK-003 (runner) and TASK-004 (ablation); manifest query shape per SPEC
  §7 — `kind ∈ positive|negative|scope-boundary|stale|injection|multilingual`.

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Determinism requires a fixed epoch base for all generated timestamps —
`generatedAt` is derived (`base + seed`), not wall-clock, so byte-identical
output holds. Corpus reuses the v2 doc shape from C58 (schemaVersion:2 +
generation + tombstones) so `readRecordStore` validates it unchanged.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->
