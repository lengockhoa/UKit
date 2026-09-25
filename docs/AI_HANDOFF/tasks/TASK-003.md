# TASK-003 — Retrieval integration: MemoryHit on search/expand/recall (M05-01/02/03)

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §1, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-005, FR-006; §8; §9; §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Wire `rankHits` + `resolveRecordFreshness` into `retrieval.js`: v2
`search()` returns `MemoryHit[]`, `expand()` gains a `hit` block,
`getContextInjection()` tags stale record lines and busts the prompt cache
on freshness transitions. Index and scan paths produce identical hits;
legacy lane unchanged; medium-tier bench floor re-verified.

## Target Files

- `src/core/memory/retrieval.js` — v2 lane: `searchRecords` and
  `searchRecordsIndexed` both delegate ranking to `rankHits` (index still
  narrows candidates; `rankHits` re-gates + scores — identical output
  either path), then resolve freshness on the ≤limit returned records via
  `resolveRecordFreshness` (post-limit only). `search()` returns
  `MemoryHit[]`. `expand()` returns `{id, hit, fullContent, relatedItems}`
  (existing keys kept; `hit` = MemoryHit of target). `getContextInjection()`
  v2 lane appends ` [stale]` to a record line only when freshness is
  `stale` (unknown adds no token); watermarks =
  `{command: getHeadSha(projectRoot)}` behind try/catch (+ `ledger`
  generation only if a cheap existing accessor exists — else omit).
  `buildContextRequestKey` gains a freshness signature
  (`selectedIds → freshness state`) so a stale transition busts cached
  injections. Legacy lane (`listMemoryItems` path) untouched.
- `tests/core/memoryRetrieval.test.js` — extend: cases 1–8.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | integration (happy) | `search()` on v2 store | returns MemoryHit[] per SPEC §8 (citation, freshness, reasons, compat fields) | fixture repo with evidenced records |
| 2 | edge (index≡scan) | same corpus, `index:true` vs `index:false` | identical hit id sets, scores, freshness | same fixture both paths |
| 3 | edge (stale label) | `getContextInjection` with record whose file evidence deleted | record line carries ` [stale]` | fixture + delete evidence file |
| 4 | edge (unknown quiet) | record with no evidence | no freshness token added to injection line | fixture |
| 5 | edge (cache bust) | injection cached, then evidence file modified | next call recomputes (new request key) — no stale cached block | promptCache on, mutate file |
| 6 | edge (expand) | `expand(id)` on evidenced record | `hit` MemoryHit present; `fullContent`/`relatedItems` unchanged shape | fixture |
| 7 | edge (legacy lane) | store state `missing` → legacy items | legacy result shape unchanged (no MemoryHit fields required) | legacy-only fixture |
| 8 | regression (bench) | medium-tier bench re-run | scopeLeak=0, falseAuthority=0, stale=0, p@5 ≥ 0.9, p95 ≤ 150ms | `/tmp/c61-corpus` |

## Test Files

- `tests/core/memoryRetrieval.test.js` — cases 1–7 (extend existing file).
- Bench re-run (case 8) via Verification Commands — report at
  `/tmp/c61-bench.json` + `.md`.

## Verification Commands

```bash
yarn vitest run tests/core/memoryRetrieval.test.js tests/core/memoryHit.test.js tests/core/memoryFreshness.test.js
node scripts/bench/memory-corpus.mjs --tier medium --out /tmp/c61-corpus
node scripts/bench/memory-bench.mjs --fixture-root /tmp/c61-corpus --variants lexical,inverted --runs 9 --out /tmp/c61-bench.json
git diff --check
```

Lint/typecheck: N/A — package.json defines no lint/typecheck script.
Test selection: tests-map.json maps `src/core/memory/retrieval.js` →
`tests/core/memoryRetrieval.test.js`; new-module tests added for the
consumed contracts.

## Acceptance Criteria

- [ ] Mọi test ở §Test Cases PASS (RED first).
- [ ] `search`/`expand`/`recall` emit MemoryHit contract on v2 lane; legacy
      lane byte-identical (SPEC FR-005).
- [ ] Freshness resolved post-limit only (≤ limit×8 stats per search);
      watermarks caller-supplied; resolver errors never break search.
- [ ] Prompt-cache key includes freshness signature — stale transition
      busts cache (SPEC FR-006).
- [ ] Index path ≡ scan path on identical corpus+policy.
- [ ] Medium-tier bench floor holds (case 8 numbers, not just exit code).
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-001 (`resolveRecordFreshness`, `fileFingerprint`).
- TASK-002 (`buildMemoryHit`, `rankHits`).

## Interfaces

- Consumes: `rankHits(records, {queryTokens, eligibleCtx, policy, scope,
  limit, now}) → MemoryHit[]`; `resolveRecordFreshness(record, {projectRoot,
  watermarks, now}) → Promise<{state, detail}>`; `getHeadSha` from
  `../codeintel/freshness.js` (bounded, never-throw).
- Produces: `search(...) → MemoryHit[]`; `expand(...) → {id, hit,
  fullContent, relatedItems}`; injection lines with ` [stale]` tag —
  consumed by TASK-004 (CLI output + mirror label semantics).

---

## Discussion

### 2026-09-25 · planner · devin/swe-2
Keep `searchRecordsIndexed` as the candidate-narrowing path but route both
paths through `rankHits` for scoring/gating — parity is then structural,
not just tested. Freshness AFTER `.slice(0, limit)` is the budget guard:
never resolve for the whole pool. `getHeadSha` once per injection call,
not per record. If no cheap ledger-generation accessor exists, omit the
`ledger` watermark — `unknown` is the safe default, do not build new I/O.

---

<!--
Phase 3 executor append `## Executor Report` BÊN DƯỚI dấu phân cách này.
Phase 4 reviewer append `## Reviewer Verdict` BÊN DƯỚI Executor Report.

Executor Report header contract (REQUIRED — FR-013). The report MUST open with:
  - EXECUTOR_TOOL: <tool> / EXECUTOR_MODEL: <model> / EXECUTOR_SUBAGENT: <agent> / RED_OUTPUT: <excerpt>
All four fields are mandatory; missing fields fail the `templates` doc-contract
check (src/core/docContracts.js).
-->

## Executor Report

- EXECUTOR_TOOL: omp / EXECUTOR_MODEL: devin/swe-2 / EXECUTOR_SUBAGENT: feature-implementer (BitterQuokka) / RED_OUTPUT: `4 failed | 26 passed — case 1 (MemoryHit fields), case 3 ([stale] tag), case 5 (cache bust), case 6 (expand.hit) FAIL pre-implementation`
- Status: `pending_review`
- Date: 2026-09-25

### Changes

- `src/core/memory/retrieval.js`:
  - `searchRecords` + `searchRecordsIndexed` both delegate ranking to
    `rankHits` (index narrows candidates via `index.query`, scan pre-filters
    to the identical `scoreRecordTokens > 0` pool → structural parity).
  - `search()` v2 lane returns `MemoryHit[]`; freshness resolved post-limit
    via `attachFreshness` (≤ limit × MAX_EVIDENCE stats; `command` watermark
    lazily filled by `getHeadSha` once per call only when a hit carries
    non-file evidence; caller `watermarks` option honored; ledger omitted —
    no cheap accessor). Legacy lane untouched.
  - `expand()` v2 lane returns `{id, hit, fullContent, relatedItems}`.
  - `getContextInjection()` v2 lane resolves freshness on selected records
    before the request key; `buildContextRequestKey` gains a `freshness`
    signature (`id → state`) so stale transitions bust the prompt cache;
    ` [stale]` appended to record lines only when state is `stale`.
  - Removed dead `scoreRecord`, `recordMatchesRequestedScope`,
    `buildRecordSearchResult` helpers.
- `tests/core/memoryRetrieval.test.js`: new describe
  `memory retrieval v2 MemoryHit + freshness (TASK-003)` — cases 1–7.

### Verification

- `yarn vitest run tests/core/memoryRetrieval.test.js tests/core/memoryHit.test.js tests/core/memoryFreshness.test.js` → 53/53 PASS (was 4 failed RED).
- `node scripts/bench/memory-corpus.mjs --tier medium --out /tmp/c61-corpus` → 2000 records.
- `node scripts/bench/memory-bench.mjs --fixture-root /tmp/c61-corpus --variants lexical,inverted --runs 9 --out /tmp/c61-bench.json` → lexical p@5=1.000 p95=2.68ms; inverted p@5=1.000 p95=0.04ms; scopeLeak=0, falseAuthority=0, staleHit=0; CLI surface 72/72 measured (warm p95=77ms). Floor holds.
- `git diff --check` → clean. Changes left UNCOMMITTED.

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: devin/swe-2
- EXECUTOR_MODEL: devin/swe-2 — same as reviewer; standing Model-Tier Guard
  Override (PLAN.md) recorded and applied.
- VERIFICATION_RERUN: PASS — vitest 53/53 (memoryRetrieval 30, memoryHit 12,
  memoryFreshness 11); corpus regen 2000 records; bench lexical p@5=1.000
  p95=2.72ms, inverted p@5=1.000 p95=0.04ms, scopeLeak=0 falseAuthority=0
  staleHit=0 (floor holds); `git diff --check` clean.
- FINDINGS:
  - Structural parity confirmed: scan pre-filters `scoreRecordTokens > 0`,
    index narrows to the same candidate pool, both delegate gating+scoring
    to `rankHits` — identical output by construction, not just by test.
  - Freshness correctly post-limit (`attachFreshness` on sliced hits);
    `getHeadSha` spawned once per call only when non-file evidence exists;
    resolver errors degrade to `unknown`; legacy lane byte-identical.
  - FR-006 cache-bust correct: freshness signature folded into
    `buildContextRequestKey` before promptCache lookup; ` [stale]` tag
    appended only on `state === 'stale'`.
  - Minor (non-blocking): equal-score/equal-timestamp tie-break direction
    flipped vs. the deleted inline sort (now ascending `localeCompare` in
    rankHits) — deterministic and consistent across both paths; noted for
    the record. Stray blank line added in legacy lane (cosmetic).
- NEXT_STATUS_FOR_INDEX: `done`

## Model-Tier Guard Override

OVERRIDE_APPROVED_BY: human
DATE: 2026-09-24
REASON: Single-model host devin/swe-2 - reviewer/executor tier separation structurally unavailable; standing human-approved override per PLAN.md (C52-C59 precedent). Reviewer independently re-ran Verification Commands.
