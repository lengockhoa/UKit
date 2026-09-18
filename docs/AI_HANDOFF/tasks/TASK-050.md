# TASK-050 — Lane-B audit: runtime modules + index helpers + omp bridge + cache growth

- Status: `ready`
- Size: `L`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 wave 1
- Spec references: `docs/AI_HANDOFF/SPEC.md` §1 seeds, §5 FR-001/FR-002/FR-005/FR-006, §6 lane B
- Supersedes: `(none)`
- Superseded by: `(none)`

## Goal

Audit installed runtime modules, index helper scripts, the omp bridge, and `.ukit/storage/cache/**` growth behavior for hang/idle/silent-block defects. Read-only against shipped source.

## Target Files

- `docs/AI_HANDOFF/audit/lane-b-runtime.md` — the ONLY file this task writes.
- Audit surface (read-only): `.claude/ukit/runtime/*.mjs` (stop-coordinator, task-watchdog, execution-ledger, async-lock, hook-process, hook-chain-runner, hook-payload-store, output-compression, token-utils, transcript-tail, compact-threshold, context-capacity, project-important, reinject-context, safe-patch-core, sensitive-value-scanner, text-profile, hook-telemetry — `hook-input.mjs` inside this glob is SHARED-READ with lane A), `.claude/ukit/index/*.mjs` (route-task, provision-worktree, safe-patch, post-edit-verify, pre-edit-backup, refresh-index, build-index, query-index, resolve-context, verify-context, triage, stale-spec-check, task-budget-validator, reset-auto-permissions, extract-image, anchor-search, impact-context, route-catalog, unic-gateway), `templates/.claude/ukit/**`, `templates/.omp/hooks/pre/ukit-bridge.js` + `.omp/hooks/**` (`templates/.omp/config.yml` / `.omp/config.yml` are lane D's — shared-read only when context demands), `.ukit/storage/cache/**` growth behavior (tee, exec-ledger, payload store, locks — e.g. `query-index-cache.json.lock`). Audit reads may overlap across lanes; only writes must be disjoint.

## Progress

## Test Cases (REQUIRED — evidence procedures, not TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | every SPEC §1 lane-B seed resolved | tee growth, provision-worktree timeouts, route-task exec paths, lock-file lifecycle each `confirmed` or `cleared` with proof | seed list in SPEC §1 |
| 2 | edge (enumeration) | every spawnSync/execSync/execFileSync call site classified | each carries explicit timeout + tree-kill, or is recorded `confirmed` | grep-verified call-site list |
| 3 | edge (growth) | every cache writer has a bound or a bug row | writer→pruner mapping complete; unbounded writers confirmed with evidence | `.ukit/storage/cache/` live inspection |
| 4 | regression (scope) | C19 posture respected | stop-coordinator/async-lock/hook-process re-flagged only with NEW evidence | C19 task files |

## Test Files

- `docs/AI_HANDOFF/audit/lane-b-runtime.md` — SPEC §7 row shape minus fix fields.

## Verification Commands

```bash
git status --porcelain    # only the audit file appears
node --check <file.mjs>   # syntax sanity while auditing (no mutation)
```

## Acceptance Criteria

- [ ] Every runtime/index/bridge module enumerated; spawn call sites each classified bounded-or-confirmed.
- [ ] Cache writer→pruner map complete; unbounded writers carry growth evidence (live dir sizes ok).
- [ ] Every lane-B seed has a verdict; new findings recorded with same evidence bar.
- [ ] No shipped source modified.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- (none)

## Interfaces

- Consumes: SPEC §1 seeds, §6 lane map.
- Produces: `docs/AI_HANDOFF/audit/lane-b-runtime.md` — consumed by TASK-053 merge.

---

## Discussion

(chưa có comment)
