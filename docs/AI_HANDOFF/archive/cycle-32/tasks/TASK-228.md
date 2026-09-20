# TASK-228 — Telemetry emitters: audit `skillIds` + retriever lane JSONL

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §3, §7
- Spec references: `docs/AI_HANDOFF/SPEC.md` §4 (FR-202), §9
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Emit the two signals phase-2 roll-ups consume: `skillIds` on every
route-audit entry, and per-retrieval lane telemetry JSONL from
`codeintel/retriever.js`.

## Target Files

- `.claude/ukit/index/route-task.mjs` — `buildRouteAuditEntry` gains `skillIds`.
- `templates/.claude/ukit/index/route-task.mjs` — byte-identical copy of the above.
- `src/core/codeintel/retriever.js` — append lane event to `.ukit/storage/cache/retriever-lanes.jsonl` after merge.

## Progress

(planner: executor appends milestone entries per `handoff.milestoneIntervalMin`)

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | unit | audit entry carries skillIds | entry JSON contains `skillIds:['code-review']` when activeSkills set | spawn/import standalone route-task.mjs |
| 2 | edge | empty skills → `skillIds:[]` | field present, empty array | route fixture w/o skills |
| 3 | regression | dedupe/fingerprint unchanged | same inputs → same requestKey/fingerprint as before (no skillIds in dedupe inputs) | compare vs pre-change key |
| 4 | unit | lane JSONL appended | after `retrieve()`, jsonl line has `lanes`, `mergedPaths`, `merge`, hashed `query` (64-hex, not raw) | tmp project + index fixtures |
| 5 | edge | telemetry failure non-fatal | unwritable cache dir → `retrieve()` still returns merged result | chmod 000 or stub fs |
| 6 | edge | early return / no lanes | retrieve returning empty → no jsonl write | missing-index project |

## Test Files

- `tests/handoff/cycle32/route-audit-skillids.test.mjs` — cases 1-3 (node --test).
- `tests/index/retrieverTelemetry.test.js` — cases 4-6 (vitest).

## Verification Commands

```bash
node --test tests/handoff/cycle32/route-audit-skillids.test.mjs
yarn test tests/index/retrieverTelemetry.test.js tests/consistency/cliAndMirrorSafety.test.js
```

## Acceptance Criteria

- [ ] All §Test Cases PASS.
- [ ] `route-task.mjs` copies byte-identical (parity tests green).
- [ ] No raw query text persisted (sha256 only).
- [ ] `retrieve()` observable output unchanged; telemetry fire-and-forget.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: `(none)`.
- Produces: audit entry field `skillIds: string[]` (SPEC §4a); jsonl line
  `{ts, query:<sha256>, mode, lanes:{<lane>:{hits,weightUsed,omitted?}}, mergedPaths:string[], merge}`
  at `.ukit/storage/cache/retriever-lanes.jsonl` (SPEC §4b) — consumed by TASK-229.

---

## Discussion

(chưa có comment)

---

## Executor Report

- EXECUTOR_TOOL: claude-code
- EXECUTOR_MODEL: claude-opus-4-8 (API coding assistant)
- EXECUTOR_SUBAGENT: none (direct execution)

### RED_OUTPUT

`node --test tests/handoff/cycle32/route-audit-skillids.test.mjs` (pre-implementation):

```
not ok 1 - audit entry carries skillIds: [code-review] when the skill is active
  error: 'expected skillIds array, got undefined'
not ok 2 - empty skills → skillIds:[] present on the audit entry
  error: 'expected skillIds field to be present'
not ok 3 - dedupe/fingerprint unchanged — identical runs share requestKey and dedupe to one entry
  error: "Cannot read properties of undefined (reading 'includes')"
# pass 0
# fail 3
```

`npx vitest run tests/index/retrieverTelemetry.test.js` (pre-implementation):

```
FAIL tests/index/retrieverTelemetry.test.js > appends a JSONL lane-telemetry line with hashed query after retrieve()
AssertionError: expected +0 to be 1 // Object.is equality
Test Files  1 failed (1) — Tests  1 failed | 2 passed (3)
```

### Verification Output

`node --test tests/handoff/cycle32/route-audit-skillids.test.mjs`:

```
ok 1 - audit entry carries skillIds: [code-review] when the skill is active
ok 2 - empty skills → skillIds:[] present on the audit entry
ok 3 - dedupe/fingerprint unchanged — identical runs share requestKey and dedupe to one entry
1..3
# tests 3
# pass 3
# fail 0
# duration_ms 326.598041
```

`yarn test tests/index/retrieverTelemetry.test.js tests/consistency/cliAndMirrorSafety.test.js`:

```
✓ tests/consistency/cliAndMirrorSafety.test.js (4 tests) 2ms
✓ tests/index/retrieverTelemetry.test.js (3 tests) 11ms
Test Files  2 passed (2)
     Tests  7 passed (7)
  Duration  171ms
Done in 0.81s.
```

Parity check: `cmp templates/.claude/ukit/index/route-task.mjs .claude/ukit/index/route-task.mjs` → IDENTICAL.

Status: PASS

Note: `skillIds` added to `buildRouteAuditEntry` (additive, excluded from dedupeKey); retriever telemetry emitted only when `merged.length > 0` via sync fire-and-forget `emitRetrieverLaneTelemetry` (sha256 query, per-lane hits/weightUsed/omitted/paths, 256 KiB cap → newest ~2000 lines). Worktree `.claude/` is gitignored — mirror copied byte-identical per task instructions. `yarn install` was needed once inside the fresh worktree for vitest.

---

## Reviewer Verdict

- VERDICT: APPROVED-WITH-MINOR
- REVIEWER_MODEL: claude-sonnet-4-5
- EXECUTOR_MODEL: claude-opus-4-8 (API coding assistant)
- VERIFICATION_RERUN: PASS
  - `node --test tests/handoff/cycle32/route-audit-skillids.test.mjs` → 3/3 pass
  - `yarn test tests/index/retrieverTelemetry.test.js tests/consistency/cliAndMirrorSafety.test.js` → 7/7 pass
  - `diff -q .claude/ukit/index/route-task.mjs templates/.claude/ukit/index/route-task.mjs` → identical

### FINDINGS

- minor — `src/core/codeintel/retriever.js:282`: per-lane stat adds `paths` (up to 100 entries/lane) not in SPEC §4b schema `{hits, weightUsed, omitted?}`. Additive and tolerated by consumer `src/diagnostics/laneStats.js`, but inflates JSONL size; acceptable.
- minor — `src/core/codeintel/retriever.js:440-449`: telemetry emits before impact-mode `relations` are computed, so `impact-lane` omissions are never recorded. Schema has no impact lane field; per SPEC "after merge" placement — acceptable.
- minor — `src/core/codeintel/retriever.js:277`: `weightUsed` reports RRF weight even when `merge:'concat'` (weights unused). Cosmetic; downstream stats should key on `merge`.

No critical or important findings. `skillIds` correctly excluded from `requestKey`/`fingerprint` inputs (test case 3 confirms); query persisted as sha256-only; telemetry is fire-and-forget with all errors swallowed; emits only when `merged.length > 0`, skipped on early no-index return; byte parity verified.

- NEXT_STATUS_FOR_INDEX: `approved_minor`

---

## Reviewer Verdict (round 2)

- VERDICT: approved_minor
- REVIEWER_MODEL: claude-opus-4-6 (unic-smart)
- EXECUTOR_MODEL: claude-opus-4-8
- VERIFICATION_RERUN: PASS
  - `node --test tests/handoff/cycle32/route-audit-skillids.test.mjs` → 3/3 pass
  - `yarn test tests/index/retrieverTelemetry.test.js tests/consistency/cliAndMirrorSafety.test.js` → 7/7 pass
  - `diff -q templates/.claude/ukit/index/route-task.mjs .claude/ukit/index/route-task.mjs` → identical (PARITY-OK)
- FINDINGS: minor — confirmed round-1: (a) per-lane `paths` array (≤100) is additive beyond SPEC §4b schema `{hits,weightUsed,omitted?}` — tolerated by `laneStats.js`, inflates JSONL size; (b) emit site is post-merge but pre-impact-relations, so `impact-lane` omissions are never recorded — consistent with SPEC "after merge" placement; (c) `weightUsed` reports RRF weight even under `merge:'concat'` — cosmetic, consumers should key on `merge`. No critical/important: `skillIds` matches §4a verbatim and is excluded from dedupeKey/fingerprint (test 3); query persisted as sha256-only; sync fire-and-forget swallows all errors; skipped on empty merge and early no-index return; 256 KiB → ~2000-line cap implemented; `retrieve()` output unchanged; byte parity verified.
- NEXT_STATUS_FOR_INDEX: approved_minor
- NOTE: supersedes round-1 off-tier (code-tier) verdict — review requires unic-smart per model-tier contract; findings independently re-derived and concur.
