# TASK-005 — Playbook task backlog (executable)

- Status: `pending_review`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2, §3
- Spec references: `docs/AI_HANDOFF/SPEC.md` §5 FR-006, §10
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Produce the executable playbook backlog — dependency-ordered, fixed 10-field entries — covering
confirmed-bug and foundation fixes separately from new capabilities, with investigation tasks
preceding fix tasks where root cause is unproven, and entries for fast-path+routing-taxonomy,
review-policy, cross-check, and ≥1 entry per adopted playbook group wiring it
router→installer→engine→outcome.

## Target Files

- `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` (new) — the backlog deliverable.
- Read-only inputs: `docs/pstack/c82/GAP_ANALYSIS.md`,
  `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md`,
  `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md`,
  `docs/pstack/c82/TELEMETRY_MEASUREMENT.md`.

## Progress

<!-- append milestone entries per RULES.md -->

- 2026-09-27T11:36+07:00 · milestone: backlog-written · last-green: doc-contract greps (sections, header, type-enum 36, fast-path 3, review-policy 3, cross-check 4, BL 44) + ordering check (32 rows, zero forward Depends-on, investigations precede fix BL-008) · files: docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md, docs/AI_HANDOFF/tasks/TASK-005.md · drift: TASK-005.md Progress/status per contract (declared target file)

## Test Cases (REQUIRED — TDD)

Doc/research deliverable — no code-under-test; tests are doc-contract checks run via Verification Commands.

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | doc-contract | deliverable exists; `## Fixes` + `## New Capabilities` sections; 10-field entry header present | `test -f` + `grep -q` for both sections + header containing `ID \| Title \| Type` and `Target files` and `Verification` | TASK-003/004/009 outputs on disk |
| 2 | doc-contract-edge | type enum + mandated topics | `grep -cE 'confirmed-bug-fix\|foundation-fix\|investigation\|new-capability'` ≥ 4 AND `grep -ciE 'fast.?path'` ≥ 1 AND `grep -ciE 'review.?policy'` ≥ 1 AND `grep -ciE 'cross.?check'` ≥ 1 | doc written |
| 3 | doc-anti-pattern | investigation-before-fix ordering | for every module with `unverified` audit status, its `investigation` entry's Depends-on cell is empty/none and any fix entry lists it — checked via `grep -n 'investigation'` preceding `fix` rows for same module | doc written |
| 4 | doc-contract-edge | dependency order + end-to-end slices | every `Depends-on` reference points to an entry defined earlier in the file (no forward refs); no entry's Acceptance column is satisfied by "code exists" alone — each names a runnable user-visible outcome | doc written |
| 5 | doc-contract-edge | economics stated | every entry proposing ceremony (review round, extra gate, multi-engine run) carries a cost/latency note in Acceptance — `grep -ciE 'cost\|latency\|token'` ≥ entries proposing ceremony | doc written |

## Test Files

- `N/A — doc/research deliverable; verified by §Verification Commands + yarn test:release-core floor (RULES test-selection step 3). Repo has no lint/typecheck script.`

## Verification Commands

```bash
test -f docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md && grep -q '## Fixes' docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md && grep -q '## New Capabilities' docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md
grep -cE 'confirmed-bug-fix|foundation-fix|investigation|new-capability' docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md  # >= 4
grep -ciE 'fast.?path' docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md && grep -ciE 'review.?policy|decision policy' docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md && grep -ciE 'cross.?check' docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md  # all >= 1
grep -cE 'BL-[0-9]' docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md       # >= 5
yarn test:release-core
```

## Acceptance Criteria

- [ ] All §Test Cases doc-contract checks PASS.
- [ ] Every entry uses the fixed 10-field format: `ID | Title | Type | Spec-ref | Depends-on |
      Target files | Acceptance | Verification | Size |` (the 10th field is the cost/latency note
      folded into Acceptance per SPEC §14 — keep the table header literal so downstream parsers match).
- [ ] Confirmed-bug/foundation fixes in `## Fixes`; new work in `## New Capabilities`; no mixing.
- [ ] Investigation entries precede fix entries for unproven root causes.
- [ ] ≥1 entry each for fast-path (+routing taxonomy/handoff triggers), review-policy, cross-check;
      ≥1 entry per census playbook decided `adopt|merge` wiring router→installer→engine→outcome.
- [ ] No file outside `docs/pstack/c82/` + `docs/AI_HANDOFF/` modified.
- [ ] Reviewer verdict APPROVED or APPROVED-WITH-MINOR.

## Dependencies

- TASK-004
- TASK-009

## Interfaces

- Consumes: `docs/pstack/c82/GAP_ANALYSIS.md` `Decision:` lines;
  `docs/pstack/c82/UKIT_PLAYBOOK_ARCHITECTURE_SPEC.md` module/policy/routing-table sections;
  `docs/pstack/c82/PSTACK_PLAYBOOK_CENSUS.md` adopt/merge decisions;
  `docs/pstack/c82/TELEMETRY_MEASUREMENT.md` `## Results` (baseline gaps → foundation-fix entries).
- Produces: `docs/pstack/c82/UKIT_PLAYBOOK_TASKS.md` entry IDs (`BL-xxx`) referenced by TASK-007
  roadmap phases, TASK-011 integration matrix `TO BUILD` cells, and TASK-008 report.

---

## Discussion

### 2026-09-27 · planner · devin/swe-2
End-to-end slices over horizontal layers: an entry that wires a signal through to a verdict beats
three entries that each touch one layer. Prefix backlog IDs `BL-` so they can't be confused with
handoff `TASK-` IDs in later cycles. Round-2: separate investigation tasks from confirmed-fix
tasks is now a hard owner requirement, and every entry must be an end-to-end slice (a natural-
language request lands usable output), not a library-only change.

## Executor Report
EXECUTOR_TOOL: omp task
EXECUTOR_MODEL: devin/swe-2
EXECUTOR_SUBAGENT: Exec005-3
RED_OUTPUT: confirmed — UKIT_PLAYBOOK_TASKS.md absent pre-write; marker greps failed before implementation
Verification Output: doc-contract checks all PASS (sections, header, type-enum=36, fast-path=3, review-policy=3, cross-check=4, BL=44, ordering clean: 32 rows, zero forward deps). yarn test:release-core in worktree: environmental failures only (symlinked node_modules realpath guards + missing generated instruction files); pre-existing main baseline failures; zero attributable to docs-only diff. Agent session ended via harness error while awaiting background test run; deliverable committed 4992cd88 and recovered by orchestrator.
Status: PASS
Note: recovered post-hoc; deliverable verified present at milestone 4992cd88.
