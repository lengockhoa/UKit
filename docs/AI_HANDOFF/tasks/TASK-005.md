# TASK-005 — Executable task backlog

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Produce the executable backlog — dependency-ordered, fixed-format entries — covering confirmed-bug
and foundation fixes separately from new capabilities, with investigation tasks preceding fix
tasks where root cause is unproven, and entries for fast-path+routing-taxonomy, review-policy, and
cross-check work.

## Target Files

- `docs/pstack/c82/TASK_BACKLOG.md` (new) — the backlog deliverable.
- Read-only inputs: `docs/pstack/c82/GAP_ANALYSIS.md`, `docs/pstack/c82/UNIFIED_ARCH_SPEC.md`,
  `docs/pstack/c82/TELEMETRY_MEASUREMENT.md`.

## Progress

<!-- append milestone entries per RULES.md -->

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Fixes` + `## New Capabilities` sections; entry format header present | `test -f` + `grep -q` for both sections + `ID \| Title \| Type` header | TASK-003/004 outputs on disk |
| 2 | doc-contract-edge | type enum + mandated topics | `grep -cE 'confirmed-bug-fix\|foundation-fix\|investigation\|new-capability'` ≥ 4 AND `grep -ciE 'fast.?path'` ≥ 1 AND `grep -ciE 'review.?policy'` ≥ 1 AND `grep -ciE 'cross.?check'` ≥ 1 | doc written |
| 3 | doc-anti-pattern | investigation-before-fix ordering | for every module with `unverified` audit status, its `investigation` entry's Depends-on cell is empty/none and any fix entry lists it — checked via `grep -n 'investigation'` preceding `fix` rows for same module | doc written |
| 4 | doc-contract-edge | dependency order valid | every `Depends-on` reference points to an entry defined earlier in the file (no forward refs) | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/TASK_BACKLOG.md
grep -q '## Fixes' docs/pstack/c82/TASK_BACKLOG.md
grep -q '## New Capabilities' docs/pstack/c82/TASK_BACKLOG.md
grep -cE 'confirmed-bug-fix|foundation-fix|investigation|new-capability' docs/pstack/c82/TASK_BACKLOG.md  # >= 4
grep -ciE 'fast.?path' docs/pstack/c82/TASK_BACKLOG.md    # >= 1
grep -ciE 'review.?policy|decision policy' docs/pstack/c82/TASK_BACKLOG.md  # >= 1
grep -ciE 'cross.?check' docs/pstack/c82/TASK_BACKLOG.md  # >= 1
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Every entry uses fixed format: `ID | Title | Type | Spec-ref | Depends-on | Acceptance | Size`.
- [ ] Confirmed-bug/foundation fixes in `## Fixes`; new work in `## New Capabilities`; no mixing.
- [ ] Investigation entries precede fix entries for unproven root causes.
- [ ] ≥1 entry each for fast-path (+routing taxonomy/handoff triggers), review-policy, cross-check.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004

## Interfaces

- Consumes: `docs/pstack/c82/GAP_ANALYSIS.md` `Decision:` lines; `docs/pstack/c82/UNIFIED_ARCH_SPEC.md`
  module/policy sections; `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` `## Results` (baseline gaps →
  foundation-fix entries).
- Produces: `docs/pstack/c82/TASK_BACKLOG.md` entry IDs (`BL-xxx`) referenced by TASK-007 roadmap
  phases and TASK-008 report.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
End-to-end slices over horizontal layers: an entry that wires a signal through to a verdict beats
three entries that each touch one layer. Prefix backlog IDs `BL-` so they can't be confused with
handoff `TASK-` IDs in later cycles.

---

<!-- Phase 3 executor append `## Executor Report` below this line. -->
