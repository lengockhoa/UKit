# TASK-047 — Mandatory 3-lane fresh-context review (Phase 10)

- Status: `ready`
- Size: `M`
- Owner: `-`
- Reviewer: `-`
- Parent plan: `docs/AI_HANDOFF/PLAN.md` §2 TASK-047 · spec `docs/PROJECT_IMPORTANT_SPEC.md` §17 Phase 10, §18

## Goal

Run the spec-mandated independent fresh-context review over the full C20 diff in THREE lanes — code/bug, security, cache — each applying the §18 bug register verbatim. Release is blocked while any Critical/High finding is open; Medium findings must be fixed or carry an explicit disposition backed by a test. This gate exists because the pre-spec independent review attempt failed with a temporary model-classifier/server error — the fresh-context review is a hard release gate, not optional.

## Target Files

- Review-only task — no production edits. Scope: the complete C20 diff across `src/core/{projectImportant,sensitiveValueScanner,diffPlan,applyPlan,fileOps,status,uninstall}.js`, `src/cli/commands/{doctor,uninstall}.js`, `templates/{PROJECT_IMPORTANT.md,AGENTS.md,.claude/settings.json,.claude/hooks/project-important.sh,.claude/hooks/sensitive-data-guard.sh,.claude/ukit/runtime/project-important.mjs,.claude/ukit/runtime/sensitive-value-scanner.mjs,.omp/hooks/pre/ukit-bridge.js}`, `manifests/platform.full.yaml`, and all new/changed tests.
- Findings that require code changes route back through a fix round on the owning task, not edits here.

## Progress

## Test Cases (REQUIRED — TDD)

| # | Loại | Tên test | Expected | Pre-state / Fixture |
|---|------|----------|----------|---------------------|
| 1 | happy | code/bug lane completes | lane report covers: seed race, UTF-8 boundary, symlink/path traversal, omp duplicate delivery, ownership metadata, backup collision, dry-run mutation, error remediation, manifest dependencies, pack artifact omissions | full C20 diff |
| 2 | happy | security + cache lanes complete | security: secret bypass, no secret body/excerpt/hash in logs, no symlink following, FIFO/device hangs, TOCTOU, forged metadata, backup path safety, fail-open scope limited to advisory injection. cache: stable rendered bytes, no volatile metadata, stable order, once-per-epoch, no per-turn injection, no stale replay, no provider overclaim, no role/history reorder | full C20 diff |
| 3 | edge (severity gate) | zero open Critical/High | any Critical/High finding → task stays open until fixed and re-verified | lane findings |
| 4 | edge (disposition) | Mediums resolved or test-backed | each Medium is fixed OR has explicit written disposition + a test proving the disposition claim | lane findings |
| 5 | edge (reject list) | §18 bug register applied verbatim | each of the 46 prohibited implementations is checked; any hit is a finding | spec §18 checklist |

## Test Files

- N/A — review gate task; verification = lane reports + re-run of the affected suites for any fix-round finding (floor: `yarn test:release-core`).

## Verification Commands

```bash
yarn test
yarn test:release-core
```

Lint/typecheck: N/A — no lint/typecheck script exists in this repo.

## Acceptance Criteria

- [ ] Three lane reports appended to this task file (or linked under `docs/AI_HANDOFF/`), each on a fresh context, each naming reviewer model.
- [ ] No open Critical/High; every Medium fixed or dispositioned with test evidence.
- [ ] Full `yarn test` green after all fix rounds.
- [ ] Reviewer verdict APPROVED hoặc APPROVED-WITH-MINOR.

## Dependencies

- TASK-046

## Interfaces

- Consumes: complete C20 implementation + TASK-046 green evidence.
- Produces: signed-off review gate required by TASK-048 release.

---

## Discussion

(chưa có comment)

---
